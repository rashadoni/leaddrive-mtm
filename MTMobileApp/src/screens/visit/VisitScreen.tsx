import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { upperInitial } from "../../lib/upper"
import {
  ActivityIndicator,
  FlatList,
  Linking,
  PermissionsAndroid,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import Geolocation from "@react-native-community/geolocation"
import { useIsFocused, useNavigation } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { lastKnownPosition } from "../../services/location"
import { readVisitPosition, useWarmVisitPosition } from "../../services/visit-position"
import { visitPhotoWatermark } from "../../services/visit-photo-watermark"
import { api } from "../../services/api"
import { enqueueMediaUpload, photoIdentity } from "../../services/media-outbox"
import {
  queueVisitCheckIn,
  queueVisitCheckOut,
  readOptimisticVisit,
  reconcileOptimisticVisit,
  type OptimisticVisit,
} from "../../services/visit-outbox"
import { CACHED_VIEW_NOTICE_KEYS, cachedViewNotice } from "../../lib/cached-view-notice"
import { useSyncStatusStore } from "../../store/sync-status"
import { useAuthStore } from "../../store/auth"
import { useWorkdayStore, workdayKey } from "../../store/workday"
import { runMobileSync } from "../../services/sync-engine"
import { allOutboxOperations, retryOutboxConflict } from "../../services/outbox"
import { checkInOutcomeFromOperation, formatCheckInDistance, type CheckInOutcome } from "./check-in-outcome"
import { toggledCustomer } from "./customer-selection"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { useAutoRefresh } from "../../hooks/useAutoRefresh"
import NotesModal from "../../components/NotesModal"
import PhotoCaptureModal from "../../components/PhotoCaptureModal"
import SignaturePadModal from "../../components/SignaturePadModal"
import { useActiveVisitProgress } from "../../hooks/useActiveVisitProgress"
import { useStorePlanograms } from "../../hooks/useStorePlanograms"
import { useVisitMerch } from "../../hooks/useVisitMerch"
import { useVisitOrder } from "../../hooks/useVisitOrder"
import type { SignatureCapture } from "../../services/visit-signature-path"
import StatusBarBand from "../../components/StatusBarBand"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import { ask, notify, type FeedbackTone } from "../../services/app-feedback"
import { askLocationDisclosure } from "../../services/location-disclosure"
import { askJointManagerForCheckIn, prefetchJointManagersForCheckIn } from "../../services/joint-visit-check-in"
import HintCard from "../../components/HintCard"
import NotificationBell from "../../components/NotificationBell"
import { fieldTheme, themed, useFieldColorScheme } from "../../theme/fieldTheme"
import { useBootstrapStore } from "../../store/bootstrap"
import { staleVisitDayDate, visitOpenSinceEarlierDay } from "../../services/stale-visit"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { agentMay, agentMayCheckInOutsideZone } from "../../lib/agent-permissions"
import { useLocationFixStore, waitingLocationFixFor } from "../../store/location-fixes"
import { locationFixCoversCheckIn } from "../base/organization-location-fix-model"
import { checkInRadiusMeters } from "../../lib/check-in-radius"
import { LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"
import {
  filterVisitCustomers,
  visitDurationLabel,
  visitEndsSameDay,
  visitScreenLanguage,
  visitScreenLayout,
} from "./visit-screen-model"
import {
  describeCustomerDistance,
  formatDistanceMeters,
  hasUsableCoordinates,
  resolveCheckInPrecondition,
  type CustomerCoordinateState,
  type PositionFailure,
} from "./visit-checkin-model"

interface Visit {
  id: string
  status: string
  checkInAt: string
  checkOutAt?: string
  duration?: number
  customer: { id: string; name: string; address?: string }
  notes?: string
  pendingCheckOut?: boolean
}

interface Customer {
  id: string
  name: string
  address?: string
  category?: string
  latitude?: number
  longitude?: number
  geofenceRadius?: number | null
  distanceMeters?: number
  coordinateState?: CustomerCoordinateState
}

type LoadState = "loading" | "ready" | "offline" | "error"

/** Why the last "Start unplanned visit" attempt did not open a visit. Stays on screen until the next attempt. */
type CheckInIssue =
  | { kind: "workday-paused" }
  | { kind: "no-coordinates" }
  | { kind: "implausible-distance"; distanceMeters: number }
  | { kind: "no-position"; reason: PositionFailure }
  | { kind: "too-far"; distanceMeters: number; name: string; maxMeters: number }
  | { kind: "server" }

const VISIT_COPY = {
  ru: {
    eyebrow: "Работа в поле",
    title: "Внеплановые визиты",
    subtitle: "Плановые визиты начинайте из Маршрута. Здесь — внеплановый визит и история.",
    helpFlow: "Как провести визит:\n1. Плановый — откройте «Маршрут» и выберите точку.\n2. Внеплановый — найдите клиента ниже.\n3. Начните визит, добавьте нужные фото и нажмите «Завершить».",
    back: "Назад",
    manualEyebrow: "Внеплановый визит",
    manualTitle: "Выберите клиента",
    manualBody: "Используйте этот шаг, только если клиента нет в сегодняшнем маршруте.",
    search: "Имя клиента",
    searchPlaceholder: "Например, Центральная клиника",
    clearSearch: "Очистить поиск",
    nearest: "Доступные клиенты",
    searchResults: "Результаты поиска",
    resultsCount: "Показано: {{count}}",
    selected: "Выбран",
    choose: "Выбрать клиента",
    start: "Начать внеплановый визит",
    starting: "Проверяем GPS…",
    chooseFirst: "Сначала выберите клиента из списка.",
    noClientsTitle: "Нет доступных клиентов",
    noClientsBody: "Обновите экран. Если список всё равно пуст, попросите менеджера проверить назначения.",
    noSearchTitle: "Клиент не найден",
    noSearchBody: "Проверьте написание или очистите поиск.",
    activeEyebrow: "Визит идёт сейчас",
    activeBody: "Сначала добавьте нужное фото, затем завершите визит и оставьте результат.",
    staleEyebrow: "Не закрыт визит от {{date}}",
    staleBody: "Этот визит забыли закрыть. Закройте его — фото в него уже не добавить, сегодняшние визиты идут отдельно.",
    elapsed: "Идёт {{count}} мин",
    photos: "Фото: {{count}}",
    addPhoto: "Добавить фото",
    openWorkspace: "Задачи и презентации",
    visitWarning: "До 30 минут осталось не более 5 минут.",
    visitOvertime: "Прошло 30 минут. Завершите визит, если работа закончена.",
    finish: "Завершить визит",
    finishing: "Сохраняем…",
    waitingSync: "Завершение сохранено на устройстве и ждёт синхронизации.",
    historyEyebrow: "Последние записи",
    historyTitle: "История визитов",
    historyCount: "{{count}} записей",
    loadingTitle: "Загружаем визиты и клиентов",
    loadingBody: "Сверяем последние данные с сервером.",
    offlineTitle: "Сейчас нет связи",
    offlineBody: "Показываем уже загруженные данные. Новые действия сохранятся на устройстве и синхронизируются позже.",
    errorTitle: "Не удалось загрузить визиты",
    errorBody: "Проверьте интернет и попробуйте снова.",
    retry: "Попробовать снова",
    refresh: "Обновить",
    emptyHistoryTitle: "Истории пока нет",
    emptyHistoryBody: "Плановый визит начните в «Маршруте». Для внепланового визита выберите клиента в соответствующем блоке.",
    activeStatus: "Активен",
    completeStatus: "Завершён",
    pendingStatus: "Ждёт синхронизации",
    noAddress: "Адрес не указан",
    coordinatesMissing: "Координаты не заданы",
    coordinatesSuspicious: "Координаты требуют проверки",
    issuePausedTitle: "Идёт перерыв",
    issuePausedBody: "Во время перерыва отметки не принимаются. Продолжите рабочий день на вкладке «Сегодня», а потом отметьтесь.",
    issueNoCoordinatesTitle: "У точки нет координат",
    issueNoCoordinatesBody: "Чек-ин здесь невозможен. Попросите руководителя добавить координаты в карточку клиента.",
    issueSuspiciousTitle: "Координаты точки выглядят ошибочными",
    issueSuspiciousBody: "По данным карточки до клиента {{distance}}. Сообщите руководителю, чтобы он проверил координаты.",
    issuePositionTitle: "Не удалось определить ваше местоположение",
    issuePermissionBody: "Разрешите приложению доступ к геолокации и попробуйте снова.",
    issueGpsBody: "Выйдите на открытое место, дождитесь сигнала GPS и попробуйте снова.",
    issueTooFarTitle: "Вы слишком далеко от клиента",
    issueTooFarBody: "До {{name}} {{distance}}, а чек-ин возможен в пределах {{max}} м.",
    issueServerTitle: "Визит не сохранился",
    issueServerBody: "Проверьте связь и нажмите «Начать внеплановый визит» ещё раз.",
    noTime: "Время не указано",
    duration: "{{count}} мин",
    cancel: "Отмена",
  },
  az: {
    eyebrow: "Sahə işi",
    title: "Plansız ziyarətlər",
    subtitle: "Planlı ziyarətləri Marşrutdan başladın. Burada plansız ziyarət və tarixçə var.",
    helpFlow: "Ziyarəti necə aparmalı:\n1. Planlıdırsa «Marşrut»u açıb nöqtəni seçin.\n2. Plansızdırsa müştərini aşağıda tapın.\n3. Ziyarətə başlayın, lazım olan fotoları əlavə edib «Bitir» düyməsinə toxunun.",
    back: "Geri",
    manualEyebrow: "Plansız ziyarət",
    manualTitle: "Müştəri seçin",
    manualBody: "Bu addımı yalnız müştəri bugünkü marşrutda olmadıqda istifadə edin.",
    search: "Müştərinin adı",
    searchPlaceholder: "Məsələn, Mərkəzi Klinika",
    clearSearch: "Axtarışı təmizlə",
    nearest: "Əlçatan müştərilər",
    searchResults: "Axtarış nəticələri",
    resultsCount: "Göstərilir: {{count}}",
    selected: "Seçilib",
    choose: "Müştəri seç",
    start: "Plansız ziyarətə başla",
    starting: "GPS yoxlanılır…",
    chooseFirst: "Əvvəlcə siyahıdan müştəri seçin.",
    noClientsTitle: "Əlçatan müştəri yoxdur",
    noClientsBody: "Ekranı yeniləyin. Siyahı yenə boşdursa, təyinatları menecerlə yoxlayın.",
    noSearchTitle: "Müştəri tapılmadı",
    noSearchBody: "Yazılışı yoxlayın və ya axtarışı təmizləyin.",
    activeEyebrow: "Ziyarət indi davam edir",
    activeBody: "Lazım olan fotonu əlavə edin, sonra ziyarəti bitirib nəticəni yazın.",
    staleEyebrow: "{{date}} tarixli ziyarət bağlanmayıb",
    staleBody: "Bu ziyarəti bağlamağı unutmusunuz. Onu bağlayın — ona artıq foto əlavə olunmur, bugünkü ziyarətlər ayrıca aparılır.",
    elapsed: "{{count}} dəq davam edir",
    photos: "Foto: {{count}}",
    addPhoto: "Foto əlavə et",
    openWorkspace: "Tapşırıqlar və təqdimatlar",
    visitWarning: "30 dəqiqəyə 5 dəqiqədən az qalıb.",
    visitOvertime: "30 dəqiqə keçib. İş bitibsə, ziyarəti tamamlayın.",
    finish: "Ziyarəti bitir",
    finishing: "Yadda saxlanılır…",
    waitingSync: "Bitirmə cihazda saxlanılıb və sinxronizasiyanı gözləyir.",
    historyEyebrow: "Son qeydlər",
    historyTitle: "Ziyarət tarixçəsi",
    historyCount: "{{count}} qeyd",
    loadingTitle: "Ziyarətlər və müştərilər yüklənir",
    loadingBody: "Son məlumatlar serverlə yoxlanılır.",
    offlineTitle: "Hazırda bağlantı yoxdur",
    offlineBody: "Əvvəl yüklənmiş məlumatlar göstərilir. Yeni əməliyyatlar cihazda saxlanıb sonra sinxronlaşacaq.",
    errorTitle: "Ziyarətləri yükləmək alınmadı",
    errorBody: "İnterneti yoxlayın və yenidən cəhd edin.",
    retry: "Yenidən cəhd et",
    refresh: "Yenilə",
    emptyHistoryTitle: "Tarixçə hələ boşdur",
    emptyHistoryBody: "Planlı ziyarəti «Marşrut»dan başladın. Plansız ziyarət bölməsində müştəri seçin.",
    activeStatus: "Aktiv",
    completeStatus: "Tamamlanıb",
    pendingStatus: "Sinxronizasiya gözlənilir",
    noAddress: "Ünvan göstərilməyib",
    coordinatesMissing: "Koordinatlar göstərilməyib",
    coordinatesSuspicious: "Koordinatlar yoxlanmalıdır",
    issuePausedTitle: "Fasilə davam edir",
    issuePausedBody: "Fasilə zamanı qeydiyyat qəbul edilmir. «Bu gün» bölməsində iş gününü davam etdirin, sonra qeydiyyatdan keçin.",
    issueNoCoordinatesTitle: "Nöqtənin koordinatları yoxdur",
    issueNoCoordinatesBody: "Burada giriş qeyd etmək mümkün deyil. Rəhbərdən müştəri kartına koordinat əlavə etməsini xahiş edin.",
    issueSuspiciousTitle: "Nöqtənin koordinatları səhv görünür",
    issueSuspiciousBody: "Karta görə müştəriyə qədər {{distance}}. Rəhbərə bildirin ki, koordinatları yoxlasın.",
    issuePositionTitle: "Mövqeyinizi müəyyən etmək mümkün olmadı",
    issuePermissionBody: "Tətbiqə məkan icazəsi verin və yenidən cəhd edin.",
    issueGpsBody: "Açıq yerə çıxın, GPS siqnalını gözləyin və yenidən cəhd edin.",
    issueTooFarTitle: "Müştəridən çox uzaqdasınız",
    issueTooFarBody: "{{name}}-ə qədər {{distance}}, giriş isə {{max}} m daxilində mümkündür.",
    issueServerTitle: "Ziyarət saxlanmadı",
    issueServerBody: "Əlaqəni yoxlayın və «Plansız ziyarətə başla» düyməsini yenidən basın.",
    noTime: "Vaxt göstərilməyib",
    duration: "{{count}} dəq",
    cancel: "Ləğv et",
  },
  en: {
    eyebrow: "Field work",
    title: "Unplanned visits",
    subtitle: "Start planned visits from Route. This screen is for an unplanned visit and history.",
    helpFlow: "How to complete a visit:\n1. For a planned visit, open Route and choose the stop.\n2. For an unplanned visit, find the client below.\n3. Start the visit, add required photos, then tap Finish.",
    back: "Back",
    manualEyebrow: "Unplanned visit",
    manualTitle: "Choose a client",
    manualBody: "Use this step only when the client is not on today's route.",
    search: "Client name",
    searchPlaceholder: "For example, Central Clinic",
    clearSearch: "Clear search",
    nearest: "Available clients",
    searchResults: "Search results",
    resultsCount: "Showing {{count}}",
    selected: "Selected",
    choose: "Choose client",
    start: "Start unplanned visit",
    starting: "Checking GPS…",
    chooseFirst: "Choose a client from the list first.",
    noClientsTitle: "No clients are available",
    noClientsBody: "Refresh this screen. If it stays empty, ask your manager to check assignments.",
    noSearchTitle: "Client not found",
    noSearchBody: "Check the spelling or clear the search.",
    activeEyebrow: "Visit in progress",
    activeBody: "Add any required photo, then finish the visit and record the result.",
    staleEyebrow: "Visit from {{date}} was never closed",
    staleBody: "This visit was left open. Close it — no photo can be added to it any more; today's visits are separate.",
    elapsed: "In progress for {{count}} min",
    photos: "Photos: {{count}}",
    addPhoto: "Add photo",
    openWorkspace: "Tasks & presentations",
    visitWarning: "The 30-minute mark is less than 5 minutes away.",
    visitOvertime: "30 minutes have passed. Finish the visit if the work is done.",
    finish: "Finish visit",
    finishing: "Saving…",
    waitingSync: "Completion is saved on this device and is waiting to sync.",
    historyEyebrow: "Recent records",
    historyTitle: "Visit history",
    historyCount: "{{count}} records",
    loadingTitle: "Loading visits and clients",
    loadingBody: "Checking the latest server data.",
    offlineTitle: "You're offline",
    offlineBody: "Showing previously loaded data. New actions will stay on this device and sync later.",
    errorTitle: "We couldn't load visits",
    errorBody: "Check your connection and try again.",
    retry: "Try again",
    refresh: "Refresh",
    emptyHistoryTitle: "No visit history yet",
    emptyHistoryBody: "Start a planned visit in Route. Choose a client in the Unplanned visit section when needed.",
    activeStatus: "Active",
    completeStatus: "Completed",
    pendingStatus: "Waiting to sync",
    noAddress: "No address provided",
    coordinatesMissing: "No coordinates",
    coordinatesSuspicious: "Coordinates need checking",
    issuePausedTitle: "You are on a break",
    issuePausedBody: "Check-ins are not accepted during a break. Resume the workday on the Today tab, then check in.",
    issueNoCoordinatesTitle: "This client has no coordinates",
    issueNoCoordinatesBody: "Check-in is not possible here. Ask your manager to add coordinates to the client card.",
    issueSuspiciousTitle: "The client's coordinates look wrong",
    issueSuspiciousBody: "The card puts the client {{distance}} away. Tell your manager so they can check the coordinates.",
    issuePositionTitle: "We could not find your position",
    issuePermissionBody: "Allow location access for the app and try again.",
    issueGpsBody: "Move to an open area, wait for a GPS fix and try again.",
    issueTooFarTitle: "You are too far from the client",
    issueTooFarBody: "{{name}} is {{distance}} away; check-in works within {{max}} m.",
    issueServerTitle: "The visit was not saved",
    issueServerBody: "Check your connection and press “Start unplanned visit” again.",
    noTime: "Time not provided",
    duration: "{{count}} min",
    cancel: "Cancel",
  },
} as const

const MAX_CACHED_LOCATION_AGE_MS = 120_000

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

function distanceTone(meters: number, radius: number): { color: string; background: string } {
  if (meters < radius) {
    return { color: fieldTheme.color.success, background: fieldTheme.color.successSoft }
  }
  if (meters < 500) {
    return { color: fieldTheme.color.amber, background: fieldTheme.color.amberSoft }
  }
  return { color: fieldTheme.color.danger, background: fieldTheme.color.dangerSoft }
}

function categoryTone(category?: string): { color: string; background: string } {
  switch (category) {
    case "VIP":
      return { color: fieldTheme.color.violet, background: fieldTheme.color.violetSoft }
    case "A":
      return { color: fieldTheme.color.primaryStrong, background: fieldTheme.color.primarySoft }
    case "B":
      return { color: fieldTheme.color.blue, background: fieldTheme.color.blueSoft }
    case "C":
      return { color: fieldTheme.color.amber, background: fieldTheme.color.amberSoft }
    default:
      return { color: fieldTheme.color.inkMuted, background: fieldTheme.color.surfaceStrong }
  }
}

function visitDate(value: string | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatVisitStart(value: string | undefined, language: string): string {
  const date = visitDate(value)
  return date?.toLocaleString(language, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }) ?? ""
}

function formatVisitClock(value: string | undefined, language: string): string {
  const date = visitDate(value)
  return date?.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) ?? ""
}

export default function VisitScreen() {
  const colorScheme = useFieldColorScheme()
  const { t, i18n } = useTranslation()
  const navigation = useNavigation<any>()
  // The same row in the organization card opens "Итог визита"; the screen that
  // exists for this history did nothing with it (audit B21).
  const openVisitSummary = useCallback((visit: Visit) => {
    if (typeof visit.id !== "string" || !visit.id) return
    navigation.navigate("VisitWorkspace", { visitId: visit.id, name: visit.customer?.name ?? undefined })
  }, [navigation])
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const headerTop = useHeaderTop()
  const tablet = visitScreenLayout(width) === "tablet"
  const touchTarget = tablet ? LAYOUT_TOUCH_TARGETS.expandedTablet : LAYOUT_TOUCH_TARGETS.compact
  const copy = VISIT_COPY[visitScreenLanguage(i18n.language)]
  const timezone = useBootstrapStore((state) => state.data?.timezone)
  const [visits, setVisits] = useState<Visit[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loadState, setLoadState] = useState<LoadState>("loading")
  const [refreshing, setRefreshing] = useState(false)
  const [activeVisit, setActiveVisit] = useState<Visit | null>(null)
  // «Foto: N» reads what the visit really has (server + media outbox + uploads
  // here), not a counter that a restart reset to 0 — Galaxy S23, 2026-09-14.
  const { signature, photos } = useActiveVisitProgress(activeVisit)
  const shelves = useStorePlanograms(activeVisit)
  const merch = useVisitMerch(activeVisit)
  const visitOrder = useVisitOrder(activeVisit)
  const [mutating, setMutating] = useState(false)
  const [notesVisible, setNotesVisible] = useState(false)
  const [cameraVisible, setCameraVisible] = useState(false)
  const [elapsedMin, setElapsedMin] = useState(0)
  const [agentCoords, setAgentCoords] = useState<{ latitude: number; longitude: number } | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null)
  const [checkInIssue, setCheckInIssue] = useState<CheckInIssue | null>(null)
  // T4: route execution already refused to run during a break; the ad-hoc
  // check-in on this screen did not, so the one path that bypassed the route
  // also bypassed the pause. The server would take the visit but refuse the
  // GPS around it, leaving a visit nobody can prove.
  const workdayAgent = useAuthStore((state) => state.agent)
  const activeWorkday = useWorkdayStore((state) => state.activeWorkday)
  const currentWorkdayKey = workdayKey(workdayAgent?.organizationId, workdayAgent?.id)
  const workdayPaused = activeWorkday?.key === currentWorkdayKey
    && activeWorkday.syncState === "CONFIRMED"
    && activeWorkday.paused === true
  // Notices and choices go through the app's shared layer (`notify`, `ask`),
  // drawn by the one AppFeedbackHost at the root (2026-09-14). The screen's
  // own bottom sheet (ConfirmSheet) read no safe-area insets and painted
  // white and slate outside fieldTheme; the shared sheet measures its own
  // window (camera cutout, navigation bar on the side) and wears the brand.

  useEffect(() => {
    Geolocation.getCurrentPosition(
      (position) => setAgentCoords({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }),
      () => {},
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    )
  }, [])

  const fetchData = useCallback(async () => {
    try {
      const [visitsResponse, customersResponse] = await Promise.all([
        api.getVisits({ limit: 20 }),
        api.getCustomers(),
      ])
      const visitsLoaded = visitsResponse.success === true
      const customersLoaded = customersResponse.success === true
      if (!visitsLoaded && !customersLoaded) {
        throw new Error("VISITS_LOAD_FAILED")
      }

      if (visitsLoaded) {
        const list: Visit[] = visitsResponse.data?.visits || []
        const serverActive = list.find((visit) => visit.status === "CHECKED_IN") || null
        const reconciled = await reconcileOptimisticVisit(
          serverActive
            ? { ...serverActive, status: "CHECKED_IN", pendingCheckOut: false } as OptimisticVisit
            : null,
        )
        setVisits(reconciled && !list.some((visit) => visit.id === reconciled.id)
          ? [reconciled, ...list]
          : list)
        setActiveVisit(reconciled)
      }
      if (customersLoaded) {
        setCustomers(customersResponse.data?.customers || [])
      }
      setLoadState(visitsLoaded && customersLoaded ? "ready" : "offline")
    } catch (error: any) {
      if (error.message !== "SESSION_EXPIRED") {
        console.warn("Failed to fetch visits:", error.message)
      }
      let optimistic: OptimisticVisit | null = null
      try {
        optimistic = await readOptimisticVisit()
        if (optimistic) {
          setActiveVisit(optimistic)
          setVisits((current) => current.some((visit) => visit.id === optimistic?.id)
            ? current
            : [optimistic as OptimisticVisit, ...current])
        }
      } catch {}
      setLoadState((current) => optimistic || current !== "loading" ? "offline" : "error")
    } finally {
      setRefreshing(false)
    }
  }, [])

  useAutoRefresh(fetchData)

  useEffect(() => {
    if (!activeVisit) {
      setElapsedMin(0)
      return
    }
    const calculate = () => {
      const difference = Date.now() - new Date(activeVisit.checkInAt).getTime()
      setElapsedMin(Math.max(0, Math.floor(difference / 60000)))
    }
    calculate()
    const interval = setInterval(calculate, 30000)
    return () => clearInterval(interval)
  }, [activeVisit])

  const customersWithDistance = useMemo<Customer[]>(() => {
    return [...customers]
      .map((customer) => {
        // Missing or 0,0 coordinates never produce a distance (field audit: "6745.7 km").
        const described = describeCustomerDistance(customer, agentCoords)
        return {
          ...customer,
          coordinateState: described.state,
          distanceMeters: described.distanceMeters ?? undefined,
        }
      })
      .sort((first, second) => {
        const firstKnown = hasUsableCoordinates(first)
        const secondKnown = hasUsableCoordinates(second)
        if (firstKnown !== secondKnown) return firstKnown ? -1 : 1
        if (first.distanceMeters == null && second.distanceMeters == null) return 0
        if (first.distanceMeters == null) return 1
        if (second.distanceMeters == null) return -1
        return first.distanceMeters - second.distanceMeters
      })
  }, [agentCoords, customers])

  const visibleCustomers = useMemo(
    () => filterVisitCustomers(customersWithDistance, searchQuery, tablet ? 20 : 12),
    [customersWithDistance, searchQuery, tablet],
  )
  const selectedCustomer = useMemo(
    () => customersWithDistance.find((customer) => customer.id === selectedCustomerId) ?? null,
    [customersWithDistance, selectedCustomerId],
  )
  // A fix kept warm while a visit can be started or is open (owner,
  // 2026-11-13: «начать визит и закончить — секунд 6»).
  const screenFocused = useIsFocused()
  useWarmVisitPosition(screenFocused && (Boolean(activeVisit) || Boolean(selectedCustomer)))

  useEffect(() => {
    if (selectedCustomerId && !customersWithDistance.some((customer) => customer.id === selectedCustomerId)) {
      setSelectedCustomerId(null)
    }
  }, [customersWithDistance, selectedCustomerId])

  useEffect(() => {
    setCheckInIssue(null)
  }, [selectedCustomerId])

  const requestLocationPermission = async (): Promise<boolean> => {
    if (Platform.OS !== "android") return true
    try {
      const fine = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION)
      if (fine) return true
      // Google Play: the app's own words before Android's sheet. «Не сейчас»
      // opens no sheet; the check-in then says location is needed.
      if (!(await askLocationDisclosure((key) => t(key)))) return false
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, {
        title: t("permission.locationRequiredTitle"),
        message: t("permission.locationRequiredBody"),
        buttonPositive: t("permission.allow"),
        buttonNegative: t("permission.deny"),
      })
      if (result === PermissionsAndroid.RESULTS.GRANTED) return true
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        // Not awaited, as before: the check-in reports the refused permission
        // at once, and Settings opens only if the agent picks it.
        void ask({
          title: t("permission.locationDeniedTitle"),
          message: t("permission.locationDeniedBody"),
          tone: "warning",
          buttons: [
            { text: copy.cancel, value: false, style: "cancel" },
            { text: t("permission.openSettings"), value: true },
          ],
          dismissValue: false,
        }).then((openSettings) => {
          if (openSettings) Linking.openSettings()
        })
      }
      return false
    } catch {
      return false
    }
  }

  const getCoords = async (): Promise<{ latitude: number; longitude: number } | null> => {
    const hasPermission = await requestLocationPermission()
    if (!hasPermission) return null
    try {
      return await readVisitPosition(15000)
    } catch {
      notify({ tone: "error", title: t("common.error"), message: t("visit.gpsSignalLost") })
      return null
    }
  }

  /** Like getCoords, but says why no position came back so the screen can explain it. */
  const locateForCheckIn = async (): Promise<{
    coords: { latitude: number; longitude: number } | null
    failure: PositionFailure | null
  }> => {
    const hasPermission = await requestLocationPermission()
    if (!hasPermission) return { coords: null, failure: "permission" }
    try {
      const coords = await readVisitPosition(15000)
      return { coords, failure: null }
    } catch {
      return { coords: null, failure: "gps" }
    }
  }

  // One «Start», one prompt, one check-in. ask() queues a second prompt where
  // ConfirmSheet replaced the first, and `mutating` stays false while the
  // prompt is open: a double tap queued two prompts and, answered twice, two
  // check-ins for one customer. Held until that check-in has run.
  const checkInStarting = useRef(false)

  const handleCheckIn = async (customer: Customer) => {
    if (mutating || activeVisit || checkInStarting.current) return
    checkInStarting.current = true
    try {
      const start = await ask({
        title: t("visit.checkInPromptTitle", { name: customer.name }),
        message: customer.address || t("visit.noAddress"),
        buttons: [
          { text: copy.cancel, value: false, style: "cancel" },
          { text: t("visit.checkInButton"), value: true },
        ],
        dismissValue: false,
      })
      if (start) await performCheckIn(customer)
    } finally {
      checkInStarting.current = false
    }
  }

  /**
   * A server or client answer the agent has to read: it stays until a button
   * is pressed. With `onConfirm` it offers that action beside «Cancel», and
   * the action runs only when it is the button pressed; closing the sheet
   * with the back button or a tap outside it is «Cancel».
   */
  const showOutcomeSheet = (
    title: string,
    message: string,
    options: { tone?: FeedbackTone; confirmText?: string; onConfirm?: () => void } = {},
  ) => {
    const { onConfirm } = options
    const confirmText = options.confirmText ?? t("common.ok")
    const tone = options.tone ?? "warning"
    if (!onConfirm) {
      void ask({ title, message, tone, buttons: [{ text: confirmText, value: true }], dismissValue: true })
      return
    }
    void ask({
      title,
      message,
      tone,
      buttons: [
        { text: copy.cancel, value: false, style: "cancel" },
        { text: confirmText, value: true },
      ],
      dismissValue: false,
    }).then((confirmed) => {
      if (confirmed) onConfirm()
    })
  }

  // Owner decision 2 (audit 2026-09-05): a stop without coordinates cannot be
  // visited. The agent reports it; the manager fixes the organization card.
  const reportMissingCoordinates = (customer: Customer) => {
    Share.share({
      message: t("visit.reportToManagerMessage", {
        name: customer.name,
        address: customer.address || t("visit.noAddress"),
      }),
    }).catch(() => {})
  }

  /** «Клиент здесь»: the agent shows on a map where the customer really is; a manager accepts it. */
  const openLocationFix = (customer: Customer) => {
    navigation.navigate("OrganizationLocationFix", {
      id: customer.id,
      name: customer.name,
      ...(hasUsableCoordinates(customer) ? { latitude: customer.latitude, longitude: customer.longitude } : {}),
    })
  }
  const mayFixLocation = () => agentMay(useBootstrapStore.getState().data?.policies, "customerLocationRequest")

  const showNoCoordinates = (customer: Customer) => {
    // Standing at the door, the agent can say where the customer is himself —
    // quicker than a message to a manager, and with the place attached.
    if (mayFixLocation()) {
      showOutcomeSheet(t("visit.noCoordinatesTitle"), t("visit.noCoordinatesFixBody", { name: customer.name }), {
        confirmText: t("visit.customerIsHere"),
        onConfirm: () => openLocationFix(customer),
      })
      return
    }
    showOutcomeSheet(t("visit.noCoordinatesTitle"), t("visit.noCoordinatesBody", { name: customer.name }), {
      confirmText: t("visit.reportToManager"),
      onConfirm: () => reportMissingCoordinates(customer),
    })
  }

  // Every outcome is said out loud (audit M-01): the old flow showed a
  // spinner, queued the visit and fell silent on the server's answer.
  const explainCheckInOutcome = (customer: Customer, outcome: CheckInOutcome, retry: () => void) => {
    switch (outcome.kind) {
      case "accepted":
        notify({ tone: "success", title: t("visit.checkInAcceptedTitle"), message: t("visit.checkInAcceptedBody", { name: customer.name }) })
        return
      case "queued":
        notify({ tone: "success", title: t("visit.checkInQueuedTitle"), message: t("visit.checkInQueuedBody", { name: customer.name }) })
        return
      case "offline":
        showOutcomeSheet(t("visit.checkInOfflineTitle"), t("visit.checkInOfflineBody", { name: customer.name }), {
          confirmText: t("common.retry"),
          onConfirm: retry,
        })
        return
      case "too_far":
        // The server did not let him in from the place he reported: his request waits no longer.
        useLocationFixStore.getState().forget(customer.id)
        showOutcomeSheet(t("visit.tooFarTitle"), t("visit.checkInRejectedTooFar", {
          name: customer.name,
          distance: formatCheckInDistance(outcome.distanceMeters),
          max: outcome.maxMeters ?? checkInRadiusMeters(customer.geofenceRadius, useBootstrapStore.getState().data?.policies),
        }))
        return
      case "no_coordinates":
        useLocationFixStore.getState().forget(customer.id)
        showNoCoordinates(customer)
        return
      case "active_visit":
        showOutcomeSheet(t("visit.checkInRejectedTitle"), t("visit.checkInRejectedActiveVisit"), { tone: "error" })
        return
      case "route_mismatch":
        showOutcomeSheet(t("visit.checkInRejectedTitle"), t("visit.checkInRejectedRouteMismatch"), { tone: "error" })
        return
      case "customer_missing":
        showOutcomeSheet(t("visit.checkInRejectedTitle"), t("visit.checkInRejectedCustomerMissing", { name: customer.name }), { tone: "error" })
        return
      case "server_error":
        showOutcomeSheet(t("visit.checkInRejectedTitle"), t("visit.checkInRejectedServer", { message: outcome.message ?? "" }), {
          tone: "error",
          confirmText: t("common.retry"),
          onConfirm: retry,
        })
        return
    }
  }

  const settleCheckIn = async (customer: Customer, operationId: string) => {
    let syncSucceeded = false
    let conflicted = 0
    try {
      const result = await runMobileSync()
      syncSucceeded = result.success
      conflicted = result.conflicted
    } catch {
      syncSucceeded = false
    }
    const operation = (await allOutboxOperations()).find((item) => item.operationId === operationId)
    const outcome = checkInOutcomeFromOperation(operation, syncSucceeded)
    await fetchData()
    // "Повторить" after a server rejection has to requeue the operation first.
    // A rejected row sits in `conflict`, and flushOutbox only sends `pending`,
    // so re-running the sync sent nothing and the same dialog came back — the
    // agent pressed the button and the visit stayed unsent (audit B1, T1).
    // retryOutboxConflict mints a NEW operationId (the server pins the old one
    // for ever), so the wait must follow that id, not the dead one. The push
    // itself is settleCheckIn's first act: it calls runMobileSync before
    // reading the outcome, so the requeued row goes out on this tap and not
    // on some later background sync.
    const retry = () => {
      void (async () => {
        const nextOperationId = await retryOutboxConflict(operationId).catch(() => null)
        if (!nextOperationId) {
          // Nothing was requeued. Either the row is gone — the server accepted
          // it in the meantime, and settling reports exactly that — or it is
          // still sitting in conflict and the retry genuinely did not take.
          // The second case must not settle silently: that would tell the
          // agent the visit is dealt with while it is still unsent.
          const stillRejected = (await allOutboxOperations().catch(() => []))
            .some((item) => item.operationId === operationId && item.status === "conflict")
          if (stillRejected) {
            showOutcomeSheet(t("visit.checkInRejectedTitle"), t("visit.checkInRetryFailed"), {
              tone: "error",
              confirmText: t("common.retry"),
              onConfirm: retry,
            })
            return
          }
        }
        await settleCheckIn(customer, nextOperationId ?? operationId)
      })().catch(() => {})
    }
    explainCheckInOutcome(customer, outcome, retry)
    if (outcome.kind === "accepted" && conflicted > 0) {
      notify({ tone: "warning", title: t("visit.syncConflictTitle"), message: t("visit.syncConflictBody") })
    }
  }

  const performCheckIn = async (customer: Customer) => {
    if (mutating) return
    setMutating(true)
    setCheckInIssue(null)
    // Who is in the field with him is asked while the position is read, not after it.
    prefetchJointManagersForCheckIn()
    try {
      // Before anything about coordinates: on a break nothing else matters,
      // and naming the real reason keeps the agent from hunting a GPS problem
      // that is not there.
      if (workdayPaused) {
        setCheckInIssue({ kind: "workday-paused" })
        notify({ tone: "warning", title: copy.issuePausedTitle, message: copy.issuePausedBody })
        return
      }
      // «Клиент здесь», while the request waits: the place this agent reported
      // for this customer. From there the server lets him in (and marks the
      // visit for a manager); the app must not stop him first.
      const waitingFix = waitingLocationFixFor(customer.id)
      // Owner decision: no coordinates on the client card means no check-in, with an explanation.
      if (!hasUsableCoordinates(customer) && !waitingFix) {
        setCheckInIssue({ kind: "no-coordinates" })
        // The same sheet the server's NO_COORDINATES answer opens. It carries
        // the "tell the manager" action, which a toast cannot: the owner's
        // decision was that a point without coordinates is refused AND the
        // agent is offered a way to report it. This is the branch that fires
        // first, so without it the action was unreachable in practice.
        showNoCoordinates(customer)
        return
      }
      const located = await locateForCheckIn()
      let coords = located.coords
      const cachedPositionIsFresh = lastKnownPosition
        ? Date.now() - lastKnownPosition.timestamp <= MAX_CACHED_LOCATION_AGE_MS
        : false
      if (!coords && lastKnownPosition && cachedPositionIsFresh) {
        coords = {
          latitude: lastKnownPosition.latitude,
          longitude: lastKnownPosition.longitude,
        }
        notify({
          tone: "warning",
          title: t("visit.usingLastPosition"),
          message: t("visit.lastPositionAccuracy", {
            accuracy: lastKnownPosition.accuracy?.toFixed(0) || "?",
          }),
        })
      }
      if (!coords) {
        setCheckInIssue({ kind: "no-position", reason: located.failure ?? "gps" })
        notify({ tone: "error", title: t("visit.gpsUnavailable"), message: t("visit.gpsCantDetermine") })
        return
      }

      // Standing at the place he reported, he is measured against it; anywhere else, against the pin as always.
      const leaning = locationFixCoversCheckIn(waitingFix, coords, checkInRadiusMeters(customer.geofenceRadius, useBootstrapStore.getState().data?.policies))
      if (!leaning && !hasUsableCoordinates(customer)) {
        setCheckInIssue({ kind: "no-coordinates" })
        showNoCoordinates(customer)
        return
      }
      const precondition = resolveCheckInPrecondition({
        customer: leaning && waitingFix ? { ...customer, latitude: waitingFix.latitude, longitude: waitingFix.longitude } : customer,
        position: coords,
        positionFailure: located.failure,
        workdayPaused,
      })
      if (precondition.kind === "implausible-distance") {
        setCheckInIssue(precondition)
        notify({ tone: "error", title: copy.issueSuspiciousTitle, message: checkInIssueText(precondition, copy).body })
        return
      }

      let forceCheckIn = false
      if (precondition.kind === "ready") {
        const distance = precondition.distanceMeters
        // The customer's override wins, matching direct and offline server check-in.
        const radius = checkInRadiusMeters(customer.geofenceRadius, useBootstrapStore.getState().data?.policies)
        if (distance > radius) {
          // The organization may let its agents check in while not at the
          // client (recorded as outside the zone, reviewed by a manager). Then
          // the agent is asked, not refused — and no `force` is sent.
          const outsideAllowed = !api.canForceCheckIn && agentMayCheckInOutsideZone(useBootstrapStore.getState().data?.policies)
          if (!api.canForceCheckIn && !outsideAllowed) {
            setCheckInIssue({ kind: "too-far", distanceMeters: distance, name: customer.name, maxMeters: radius })
            notify({
              tone: "error",
              title: t("visit.tooFarTitle"),
              message: t("visit.tooFarAskSupervisor", {
                distance: formatDistance(distance),
                name: customer.name,
                max: radius,
              }),
            })
            return
          }
          // «Cancel», the back button and a tap outside the sheet all answer
          // false; only «Check in anyway» forces the visit (red, as before).
          const proceed = await ask({
            title: t("visit.tooFarTitle"),
            message: t(outsideAllowed ? "visit.outsideZoneAllowedBody" : "visit.tooFarBody", {
              distance: formatDistance(distance),
              name: customer.name,
              max: radius,
            }),
            tone: "warning",
            buttons: [
              { text: copy.cancel, value: false, style: "cancel" },
              { text: t("visit.checkInAnyway"), value: true, style: "destructive" },
            ],
            dismissValue: false,
          })
          if (!proceed) {
            setCheckInIssue({ kind: "too-far", distanceMeters: distance, name: customer.name, maxMeters: radius })
            return
          }
          forceCheckIn = api.canForceCheckIn
        }
      }

      // Joint visit (owner, 2026-10-20): the same question as on the route.
      const joint = await askJointManagerForCheckIn(t, { customerId: customer.id })
      if (!joint.proceed) return

      const { visit, operation } = await queueVisitCheckIn({
        customer: { id: customer.id, name: customer.name, address: customer.address },
        latitude: coords.latitude,
        longitude: coords.longitude,
        force: forceCheckIn,
        jointManagerId: joint.jointManagerId,
      })
      setActiveVisit(visit)
      setVisits((current) => [visit, ...current.filter((entry) => entry.id !== visit.id)])
      setSelectedCustomerId(null)
      await settleCheckIn(customer, operation.operationId)
    } catch (error: any) {
      if (error.message !== "SESSION_EXPIRED") {
        console.warn("[VisitScreen] check-in error:", error?.message ?? error)
        setCheckInIssue({ kind: "server" })
        notify({ tone: "error", title: t("common.error"), message: t("visit.checkInFailed") })
      }
    } finally {
      setMutating(false)
    }
  }

  const openMerch = () => { if (activeVisit) navigation.navigate("VisitMerch", { visitId: activeVisit.id, customerId: activeVisit.customer.id, customerName: activeVisit.customer.name }) }

  const handleCheckOut = () => {
    if (!activeVisit || mutating) return
    if (signature.blocksCheckOut) {
      // Asked first, as on the route tab. A notice raised here went under the
      // pad, which opened in the same tick as a window of its own.
      void ask({
        title: t("signature.requiredTitle"),
        message: t("signature.requiredBody"),
        tone: "warning",
        buttons: [
          { text: copy.cancel, value: false, style: "cancel" },
          { text: t("signature.signNow"), value: true },
        ],
        dismissValue: false,
      }).then((signNow) => {
        if (signNow) signature.openPad()
      })
      return
    }
    if (merch.required.length) {
      notify({ tone: "warning", title: t("merch.requiredTitle"), message: merch.required.map((part) => t(`merch.${part}`)).join(", ") })
      openMerch()
      return
    }
    setNotesVisible(true)
  }

  const handleSignatureSave = async (capture: SignatureCapture, signerName?: string) => {
    try {
      await signature.save(capture, signerName)
      notify({ tone: "success", title: t("signature.savedTitle"), message: t("signature.savedBody") })
    } catch (error: any) {
      console.warn("[VisitScreen] signature error:", error?.message ?? error)
      // The pad stays open after a failed save and covers a notice, so this
      // is a sheet above it, as on the route tab; not awaited, so the pad's
      // Save button is released at once.
      void ask({
        title: t("common.error"),
        message: t("signature.saveFailed"),
        tone: "error",
        buttons: [{ text: t("common.ok"), value: true }],
        dismissValue: true,
      })
    }
  }

  const performCheckOut = async (notes?: string) => {
    if (!activeVisit || mutating) return
    setMutating(true)
    try {
      const coords = await getCoords()
      const currentVisit: OptimisticVisit = {
        id: activeVisit.id,
        status: "CHECKED_IN",
        checkInAt: activeVisit.checkInAt,
        customer: activeVisit.customer,
        pendingCheckOut: activeVisit.pendingCheckOut === true,
      }
      const { visit } = await queueVisitCheckOut(currentVisit, {
        latitude: coords?.latitude,
        longitude: coords?.longitude,
        notes: notes || undefined,
      })
      setActiveVisit(visit)
      notify({ tone: "success", title: t("visit.checkOutQueuedTitle"), message: t("visit.checkOutQueuedBody") })
      runMobileSync().then(async (result) => {
        await fetchData()
        if (result.conflicted > 0) {
          notify({ tone: "warning", title: t("visit.syncConflictTitle"), message: t("visit.syncConflictBody") })
        }
      }).catch(() => {})
    } catch (error: any) {
      if (error.message !== "SESSION_EXPIRED") {
        console.warn("[VisitScreen] check-out error:", error?.message ?? error)
        if (error?.code === "PHOTO_REQUIRED") {
          notify({ tone: "warning", title: t("visit.photoRequiredTitle"), message: t("visit.photoRequiredBody") })
        } else {
          notify({ tone: "error", title: t("common.error"), message: t("visit.checkOutFailed") })
        }
      }
    } finally {
      setMutating(false)
    }
  }

  const handlePhotoTaken = async (path: string) => {
    if (!activeVisit) return
    const shot = photoIdentity()
    let uploadCoords: { latitude: number; longitude: number } | undefined
    try {
      try {
        uploadCoords = await readVisitPosition(10000)
      } catch {
        uploadCoords = undefined
      }
      await api.uploadPhoto({
        filePath: path,
        visitId: activeVisit.id,
        category: "VISIT",
        ...shot,
        latitude: uploadCoords?.latitude,
        longitude: uploadCoords?.longitude,
      })
      photos.recordUpload(activeVisit.id)
      notify({ tone: "success", title: t("visit.photoSavedTitle"), message: t("visit.photoSavedBody") })
    } catch (error: any) {
      console.warn("[VisitScreen] photo upload error:", error?.message ?? error)
      if (error?.message !== "SESSION_EXPIRED") {
        if (error?.code === "MAX_PHOTOS_REACHED") {
          notify({ tone: "warning", title: t("visit.photoLimitTitle"), message: t("visit.photoLimitBody") })
        } else {
          const queuedPhoto = await enqueueMediaUpload({
            filePath: path,
            visitId: activeVisit.id,
            category: "VISIT",
            ...shot,
            latitude: uploadCoords?.latitude,
            longitude: uploadCoords?.longitude,
          })
          photos.recordQueued(activeVisit.id, queuedPhoto.id)
          notify({ tone: "success", title: t("visit.photoQueuedTitle"), message: t("visit.photoQueuedBody") })
        }
      }
    }
  }

  const refresh = () => {
    setRefreshing(true)
    fetchData()
  }

  const retry = () => {
    setLoadState((current) => current === "error" ? "loading" : current)
    fetchData()
  }


  // A visit left open on an earlier day is closed, not worked in (owner,
  // 2026-10-17; see stale-visit.ts).
  const staleSinceDay = visitOpenSinceEarlierDay(activeVisit?.checkInAt, new Date(), timezone)
  const commonPanelProps = {
    copy,
    activeVisit,
    staleSinceLabel: staleSinceDay
      ? formatLocalizedDate(staleVisitDayDate(staleSinceDay), i18n.language, { day: "numeric", month: "long" })
      : null,
    elapsedMin,
    photoCount: photos.count,
    mutating,
    customers: visibleCustomers,
    totalCustomers: customersWithDistance.length,
    selectedCustomer,
    searchQuery,
    loadState,
    tablet,
    touchTarget,
    onSearch: setSearchQuery,
    onClearSearch: () => setSearchQuery(""),
    onSelectCustomer: (customer: Customer) => setSelectedCustomerId((current) => toggledCustomer(current, customer.id)),
    onCheckIn: () => selectedCustomer && handleCheckIn(selectedCustomer),
    onPhoto: () => setCameraVisible(true),
    merch: activeVisit && merch.total ? { label: `${t("merch.title")} · ${merch.done} / ${merch.total}`, onPress: openMerch } : null,
    planogram: activeVisit && shelves.total ? {
      label: `${t("planogram.title")} · ${t("planogram.doneOf", { done: shelves.done, total: shelves.total })}`,
      onPress: () => navigation.navigate("VisitPlanograms", { visitId: activeVisit.id, customerId: activeVisit.customer.id, customerName: activeVisit.customer.name }),
    } : null,
    order: visitOrder ? { label: `${t("orders.one")} · ${visitOrder.detail}`, onPress: () => navigation.navigate("Order", { ...visitOrder.params, photoCount: photos.count }) } : null,
    onOpenWorkspace: () => activeVisit && openVisitSummary(activeVisit),
    onCheckOut: handleCheckOut,
    signature,
    onSignature: signature.openPad,
    onRetry: retry,
    checkInIssue,
    // «Клиент здесь»: offered under a refusal for the distance or a missing pin — null where the organization switched it off.
    fixLocationLabel: selectedCustomer && mayFixLocation() ? t("visit.customerIsHere") : null,
    onFixLocation: () => { if (selectedCustomer) openLocationFix(selectedCustomer) },
  }

  const history = (
    <HistoryPanel
      copy={copy}
      visits={visits}
      loadState={loadState}
      language={i18n.language}
      tablet={tablet}
      bottomPadding={Math.max(insets.bottom, fieldTheme.space.lg)}
      onRetry={retry}
      onOpenVisit={openVisitSummary}
    />
  )

  // A tab of its own since 2026-10-20. A tab other than the first can «go
  // back» (to the first one), but a tab has no back arrow; pushed over the
  // tabs it keeps one.
  const showBack = navigation.getState?.()?.type !== "tab" && navigation.canGoBack()
  const header = (
    <View style={[styles.header, { paddingTop: headerTop }]}>
      <View style={styles.headerInner}>
        <View style={styles.headerRow}>
          {showBack && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.back}
              onPress={() => navigation.goBack()}
              style={({ pressed }) => [
                styles.backButton,
                { width: touchTarget, height: touchTarget },
                pressed && styles.pressed,
              ]}
            >
              <Icon name="arrow-back" size={23} color={fieldTheme.color.ink} />
            </Pressable>
          )}
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>{copy.eyebrow}</Text>
            <Text style={styles.headerTitle}>{copy.title}</Text>
            <Text style={styles.headerSubtitle}>{copy.subtitle}</Text>
          </View>
          {/* A main tab now: the bell in its corner, as on every other one. */}
          <NotificationBell />
        </View>
      </View>
    </View>
  )

  return (
    <View style={styles.container}>
      {tablet ? (
        // One page on a tablet: the two columns used to scroll separately
        // under a fixed header, and in landscape (Redmi Pad SE, 2026-09-14)
        // both were boxes with their own scroll.
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, fieldTheme.space.xl) }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={fieldTheme.color.primary}
              colors={[fieldTheme.color.primary]}
            />
          }
        >
          {header}
          <View style={styles.tabletBody}>
            <View style={[styles.tabletActionPane, styles.actionContent]}>
              <VisitActionPanel {...commonPanelProps} />
            </View>
            <View style={styles.tabletHistoryPane}>{history}</View>
          </View>
        </ScrollView>
      ) : (
        <>
          {header}
          <FlatList
            // Rows are drawn again when the phone switches day and night.
            extraData={colorScheme}
            data={visits}
            keyExtractor={(visit) => visit.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.phoneContent, { paddingBottom: Math.max(insets.bottom, fieldTheme.space.xl) }]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={fieldTheme.color.primary}
                colors={[fieldTheme.color.primary]}
              />
            }
            ListHeaderComponent={
              <>
                <VisitActionPanel {...commonPanelProps} />
                <HistoryHeading copy={copy} count={visits.length} />
              </>
            }
            ListEmptyComponent={
              loadState === "loading"
                ? null
                : loadState === "error"
                  ? null
                  : <EmptyHistory copy={copy} />
            }
            renderItem={({ item }) => <VisitRow visit={item} copy={copy} language={i18n.language} onPress={openVisitSummary} />}
          />
        </>
      )}
      <LightScreenStatusBar />
      <StatusBarBand tone="light" />

      <NotesModal
        visible={notesVisible}
        title={t("visit.checkOutButton")}
        message={t("visit.checkOutNotes")}
        onCancel={() => setNotesVisible(false)}
        onSubmit={(text) => {
          setNotesVisible(false)
          performCheckOut(text)
        }}
      />
      <SignaturePadModal
        visible={signature.padVisible}
        customerName={activeVisit?.customer?.name}
        onCancel={signature.closePad}
        onSave={handleSignatureSave}
      />
      <PhotoCaptureModal
        visible={cameraVisible}
        onClose={() => setCameraVisible(false)}
        onPhotoTaken={handlePhotoTaken}
        watermark={visitPhotoWatermark(activeVisit, getCoords)}
      />
    </View>
  )
}

type Copy = { [Key in keyof typeof VISIT_COPY.ru]: string }

function checkInIssueText(issue: CheckInIssue, copy: Copy): { title: string; body: string } {
  switch (issue.kind) {
    case "workday-paused":
      return { title: copy.issuePausedTitle, body: copy.issuePausedBody }
    case "no-coordinates":
      return { title: copy.issueNoCoordinatesTitle, body: copy.issueNoCoordinatesBody }
    case "implausible-distance":
      return {
        title: copy.issueSuspiciousTitle,
        body: copy.issueSuspiciousBody.replace("{{distance}}", formatDistanceMeters(issue.distanceMeters)),
      }
    case "no-position":
      return {
        title: copy.issuePositionTitle,
        body: issue.reason === "permission" ? copy.issuePermissionBody : copy.issueGpsBody,
      }
    case "too-far":
      return {
        title: copy.issueTooFarTitle,
        body: copy.issueTooFarBody
          .replace("{{name}}", issue.name)
          .replace("{{distance}}", formatDistanceMeters(issue.distanceMeters))
          .replace("{{max}}", String(issue.maxMeters)),
      }
    case "server":
      return { title: copy.issueServerTitle, body: copy.issueServerBody }
  }
}

function VisitActionPanel({
  copy,
  activeVisit,
  staleSinceLabel,
  elapsedMin,
  photoCount,
  mutating,
  customers,
  totalCustomers,
  selectedCustomer,
  searchQuery,
  loadState,
  tablet,
  touchTarget,
  onSearch,
  onClearSearch,
  onSelectCustomer,
  onCheckIn,
  onPhoto,
  merch,
  planogram,
  order,
  onOpenWorkspace,
  onCheckOut,
  onRetry,
  checkInIssue,
  fixLocationLabel,
  onFixLocation,
  signature,
  onSignature,
}: {
  copy: Copy
  checkInIssue: CheckInIssue | null
  /** The words of «Клиент здесь», or null when it is not offered. */
  fixLocationLabel: string | null
  onFixLocation: () => void
  activeVisit: Visit | null
  /** The day an open visit was started, when that day is over — see stale-visit.ts. */
  staleSinceLabel: string | null
  elapsedMin: number
  photoCount: number
  mutating: boolean
  customers: Customer[]
  totalCustomers: number
  selectedCustomer: Customer | null
  searchQuery: string
  loadState: LoadState
  tablet: boolean
  touchTarget: number
  onSearch: (value: string) => void
  onClearSearch: () => void
  onSelectCustomer: (customer: Customer) => void
  onCheckIn: () => void
  onPhoto: () => void
  /** The shelves of this store, when the office has published any for it. */
  merch: { label: string; onPress: () => void } | null
  planogram: { label: string; onPress: () => void } | null
  order: { label: string; onPress: () => void } | null
  onOpenWorkspace: () => void
  onCheckOut: () => void
  onRetry: () => void
  signature: { visible: boolean; required: boolean; signed: boolean }
  onSignature: () => void
}) {
  // The panel knows only that loading ended in the "offline" state, which is
  // set on any failed request. What to call it depends on the radio, and the
  // sync store is the one place that knows (audit B4/T7).
  const { t: translate } = useTranslation()
  const cachedOnline = useSyncStatusStore((state) => state.online)
  const cachedNotice = cachedViewNotice({ online: cachedOnline, requestFailed: true })
  const cachedTitle = translate(CACHED_VIEW_NOTICE_KEYS[cachedNotice === "none" ? "stale" : cachedNotice])
  if (activeVisit) {
    return (
      <View style={styles.actionStack}>
        <HintCard id="visits.flow.v2" text={copy.helpFlow} style={styles.visitHint} />
        {loadState === "offline" && <StateNotice kind="offline" copy={copy} cachedTitle={cachedTitle} onRetry={onRetry} />}
        <View style={[styles.activeCard, tablet && styles.cardTablet]}>
          <View style={styles.sectionIconRow}>
            <View style={styles.sectionIcon}>
              <Icon name={staleSinceLabel ? "alert-circle" : "location"} size={23} color={staleSinceLabel ? fieldTheme.color.danger : fieldTheme.color.success} />
            </View>
            <View style={styles.sectionTitleCopy}>
              <Text style={[styles.sectionEyebrow, { color: staleSinceLabel ? fieldTheme.color.danger : fieldTheme.color.success }]} testID={staleSinceLabel ? "visits-stale-visit" : undefined}>
                {staleSinceLabel ? copy.staleEyebrow.replace("{{date}}", staleSinceLabel) : copy.activeEyebrow}
              </Text>
              <Text style={styles.sectionTitle}>{activeVisit.customer?.name || "—"}</Text>
            </View>
          </View>
          <Text style={styles.sectionBody}>{staleSinceLabel ? copy.staleBody : copy.activeBody}</Text>

          <View style={styles.activeMeta}>
            <MetaPill icon="time-outline" text={copy.elapsed.replace("{{count}}", String(elapsedMin))} />
            <MetaPill icon="camera-outline" text={copy.photos.replace("{{count}}", String(photoCount))} />
            {signature.visible && signature.signed ? <MetaPill icon="checkmark-done-outline" text={translate("signature.taken")} /> : null}
          </View>

          {!staleSinceLabel && elapsedMin >= 25 ? (
            <View style={[styles.visitTimeNotice, elapsedMin >= 30 && styles.visitTimeNoticeOvertime]} accessibilityLiveRegion="polite">
              <Icon name={elapsedMin >= 30 ? "alert-circle" : "time-outline"} size={19} color={elapsedMin >= 30 ? fieldTheme.color.danger : fieldTheme.color.amber} />
              <Text style={[styles.visitTimeNoticeText, elapsedMin >= 30 && styles.visitTimeNoticeTextOvertime]}>
                {elapsedMin >= 30 ? copy.visitOvertime : copy.visitWarning}
              </Text>
            </View>
          ) : null}

          {activeVisit.customer?.address && (
            <View style={styles.addressRow}>
              <Icon name="pin-outline" size={18} color={fieldTheme.color.inkMuted} />
              <Text style={styles.addressText}>{activeVisit.customer.address}</Text>
            </View>
          )}

          {activeVisit.pendingCheckOut && (
            <View style={styles.pendingNotice} accessibilityLiveRegion="polite">
              <Icon name="cloud-upload-outline" size={20} color={fieldTheme.color.amber} />
              <Text style={styles.pendingText}>{copy.waitingSync}</Text>
            </View>
          )}

          <View style={styles.secondaryActionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.openWorkspace}
              onPress={onOpenWorkspace}
              style={({ pressed }) => [
                styles.secondaryButton,
                { minHeight: touchTarget },
                pressed && styles.pressed,
              ]}
            >
              <Icon name="easel-outline" size={21} color={fieldTheme.color.primary} />
              <Text style={styles.secondaryButtonText} numberOfLines={1}>{copy.openWorkspace}</Text>
            </Pressable>
            {merch && !staleSinceLabel && !activeVisit.pendingCheckOut ? (
              <Pressable
                testID="visit-merch-button"
                accessibilityRole="button"
                accessibilityLabel={merch.label}
                onPress={merch.onPress}
                style={({ pressed }) => [styles.secondaryButton, { minHeight: touchTarget }, pressed && styles.pressed]}
              >
                <Icon name="storefront-outline" size={21} color={fieldTheme.color.primary} />
                <Text style={styles.secondaryButtonText} numberOfLines={1}>{merch.label}</Text>
              </Pressable>
            ) : null}
            {planogram && !staleSinceLabel && !activeVisit.pendingCheckOut ? (
              <Pressable
                testID="visit-planogram-button"
                accessibilityRole="button"
                accessibilityLabel={planogram.label}
                onPress={planogram.onPress}
                style={({ pressed }) => [styles.secondaryButton, { minHeight: touchTarget }, pressed && styles.pressed]}
              >
                <Icon name="grid-outline" size={21} color={fieldTheme.color.primary} />
                <Text style={styles.secondaryButtonText} numberOfLines={1}>{planogram.label}</Text>
              </Pressable>
            ) : null}
            {order && !staleSinceLabel && !activeVisit.pendingCheckOut ? (
              <Pressable
                testID="visit-order-button"
                accessibilityRole="button"
                accessibilityLabel={order.label}
                onPress={order.onPress}
                style={({ pressed }) => [styles.secondaryButton, { minHeight: touchTarget }, pressed && styles.pressed]}
              >
                <Icon name="cart-outline" size={21} color={fieldTheme.color.primary} />
                <Text style={styles.secondaryButtonText} numberOfLines={1}>{order.label}</Text>
              </Pressable>
            ) : null}
            {staleSinceLabel ? null : <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.addPhoto}
              disabled={mutating}
              onPress={onPhoto}
              style={({ pressed }) => [
                styles.secondaryButton,
                { minHeight: touchTarget },
                mutating && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="camera-outline" size={21} color={fieldTheme.color.primary} />
              <Text style={styles.secondaryButtonText} numberOfLines={1}>{copy.addPhoto}</Text>
            </Pressable>}
            {!staleSinceLabel && signature.visible && !signature.signed && !activeVisit.pendingCheckOut ? (
              <Pressable
                testID="visit-signature-button"
                accessibilityRole="button"
                accessibilityLabel={signature.required ? translate("signature.buttonRequired") : translate("signature.title")}
                disabled={mutating}
                onPress={onSignature}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { minHeight: touchTarget },
                  mutating && styles.disabled,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="create-outline" size={21} color={fieldTheme.color.primary} />
                <Text style={styles.secondaryButtonText} numberOfLines={1}>{signature.required ? translate("signature.buttonRequired") : translate("signature.title")}</Text>
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.finish}
            accessibilityState={{ disabled: mutating || activeVisit.pendingCheckOut }}
            disabled={mutating || activeVisit.pendingCheckOut}
            onPress={onCheckOut}
            style={({ pressed }) => [
              styles.primaryButton,
              styles.finishButton,
              { minHeight: touchTarget },
              (mutating || activeVisit.pendingCheckOut) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {mutating
              ? <ActivityIndicator size="small" color={fieldTheme.color.onColor} />
              : <Icon name="checkmark-circle-outline" size={22} color={fieldTheme.color.onColor} />}
            <Text style={styles.primaryButtonText}>{mutating ? copy.finishing : copy.finish}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <View style={styles.actionStack}>
      <HintCard id="visits.flow.v2" text={copy.helpFlow} style={styles.visitHint} />

      {loadState === "offline" && <StateNotice kind="offline" copy={copy} cachedTitle={cachedTitle} onRetry={onRetry} />}

      <View style={[styles.manualCard, tablet && styles.cardTablet]}>
        <View style={styles.sectionIconRow}>
          <View style={styles.sectionIcon}>
            <Icon name="person-add-outline" size={23} color={fieldTheme.color.primary} />
          </View>
          <View style={styles.sectionTitleCopy}>
            <Text style={styles.sectionEyebrow}>{copy.manualEyebrow}</Text>
            <Text style={styles.sectionTitle}>{copy.manualTitle}</Text>
          </View>
        </View>
        <Text style={styles.sectionBody}>{copy.manualBody}</Text>

        <Text style={styles.fieldLabel}>{copy.search}</Text>
        <View style={[styles.searchBox, { minHeight: touchTarget }]}>
          <Icon name="search-outline" size={21} color={fieldTheme.color.inkMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={onSearch}
            placeholder={copy.searchPlaceholder}
            placeholderTextColor={fieldTheme.color.inkMuted}
            returnKeyType="search"
            style={styles.searchInput}
          />
          {searchQuery.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.clearSearch}
              onPress={onClearSearch}
              style={[styles.clearButton, { width: touchTarget, height: touchTarget }]}
            >
              <Icon name="close-circle" size={22} color={fieldTheme.color.inkMuted} />
            </Pressable>
          )}
        </View>

        <View style={styles.customerListHeader}>
          <Text style={styles.customerListTitle}>{searchQuery.trim() ? copy.searchResults : copy.nearest}</Text>
          <Text style={styles.customerListCount}>{copy.resultsCount.replace("{{count}}", String(customers.length))}</Text>
        </View>

        {loadState === "loading" ? (
          <LoadingState copy={copy} compact />
        ) : loadState === "error" && totalCustomers === 0 ? (
          <StateNotice kind="error" copy={copy} onRetry={onRetry} />
        ) : customers.length === 0 ? (
          <View style={styles.customerEmpty}>
            <Icon
              name={searchQuery.trim() ? "search-outline" : "people-outline"}
              size={30}
              color={fieldTheme.color.primary}
            />
            <Text style={styles.customerEmptyTitle}>{searchQuery.trim() ? copy.noSearchTitle : copy.noClientsTitle}</Text>
            <Text style={styles.customerEmptyBody}>{searchQuery.trim() ? copy.noSearchBody : copy.noClientsBody}</Text>
          </View>
        ) : (
          <View style={styles.customerList}>
            {customers.map((customer) => (
              <CustomerRow
                key={customer.id}
                customer={customer}
                selected={customer.id === selectedCustomer?.id}
                copy={copy}
                touchTarget={touchTarget}
                onPress={() => onSelectCustomer(customer)}
              />
            ))}
          </View>
        )}

        {selectedCustomer ? (
          <View style={styles.selectionSummary} accessibilityLiveRegion="polite">
            <Icon name="checkmark-circle" size={22} color={fieldTheme.color.success} />
            <View style={styles.selectionCopy}>
              <Text style={styles.selectionLabel}>{copy.selected}</Text>
              <Text style={styles.selectionName}>{selectedCustomer.name}</Text>
            </View>
          </View>
        ) : (
          <View style={styles.prerequisite}>
            <Icon name="information-circle-outline" size={19} color={fieldTheme.color.inkMuted} />
            <Text style={styles.prerequisiteText}>{copy.chooseFirst}</Text>
          </View>
        )}

        {checkInIssue && (
          <View style={styles.issueBox} accessibilityRole="alert" accessibilityLiveRegion="polite">
            <Icon name="alert-circle" size={20} color={fieldTheme.color.danger} />
            <View style={styles.issueCopy}>
              <Text style={styles.issueTitle}>{checkInIssueText(checkInIssue, copy).title}</Text>
              <Text style={styles.issueBody}>{checkInIssueText(checkInIssue, copy).body}</Text>
              {/* Too far from the pin, or no pin at all: it may be the pin that is wrong. */}
              {(checkInIssue.kind === "too-far" || checkInIssue.kind === "no-coordinates") && fixLocationLabel ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={onFixLocation}
                  testID="visit-customer-is-here"
                  style={({ pressed }) => [styles.issueAction, pressed && styles.pressed]}
                >
                  <Icon name="pin" size={17} color={fieldTheme.color.onColor} />
                  <Text style={styles.issueActionText}>{fixLocationLabel}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.start}
          accessibilityState={{ disabled: !selectedCustomer || mutating }}
          disabled={!selectedCustomer || mutating}
          onPress={onCheckIn}
          style={({ pressed }) => [
            styles.primaryButton,
            { minHeight: touchTarget },
            (!selectedCustomer || mutating) && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          {mutating
            ? <ActivityIndicator size="small" color={fieldTheme.color.onColor} />
            : <Icon name="log-in-outline" size={22} color={fieldTheme.color.onColor} />}
          <Text style={styles.primaryButtonText}>{mutating ? copy.starting : copy.start}</Text>
        </Pressable>
      </View>
    </View>
  )
}

function CustomerRow({ customer, selected, copy, touchTarget, onPress }: {
  customer: Customer
  selected: boolean
  copy: Copy
  touchTarget: number
  onPress: () => void
}) {
  const { t } = useTranslation()
  const category = categoryTone(customer.category)
  const distance = customer.distanceMeters == null ? null : distanceTone(customer.distanceMeters, checkInRadiusMeters(customer.geofenceRadius, useBootstrapStore.getState().data?.policies))
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${copy.choose}: ${customer.name}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.customerRow,
        { minHeight: touchTarget + 18 },
        selected && styles.customerRowSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.customerAvatar}>
        <Text style={[styles.customerInitial, { color: category.color }]}>
          {upperInitial(customer.name)}
        </Text>
      </View>
      <View style={styles.customerCopy}>
        <Text style={styles.customerName} numberOfLines={1}>{customer.name}</Text>
        <Text style={styles.customerAddress} numberOfLines={1}>{customer.address || copy.noAddress}</Text>
        {/*
          The coordinate state lives under the address, not beside the name. In
          the right-hand column "Koordinatlar göstərilməyib" took the row's
          width and the name was cut to "ADV-DE…" — the one thing the agent
          picks by (measured on the phone 2026-09-13).
        */}
        {customer.coordinateState === "missing" && (
          <View style={[styles.smallPill, styles.customerStatePill]}>
            <Text style={[styles.customerStateText, { color: fieldTheme.color.inkMuted }]}>{copy.coordinatesMissing}</Text>
          </View>
        )}
        {customer.coordinateState === "suspicious" && (
          <View style={[styles.smallPill, styles.customerStatePill]}>
            <Text style={[styles.customerStateText, { color: fieldTheme.color.amber }]}>{copy.coordinatesSuspicious}</Text>
          </View>
        )}
      </View>
      <View style={styles.customerMeta}>
        {customer.category && (
          <View style={styles.smallPill}>
            <Text style={[styles.smallPillText, { color: category.color }]}>{customer.category}</Text>
          </View>
        )}
        {distance && customer.distanceMeters != null && (
          <View style={styles.smallPill}>
            <Text style={[styles.smallPillText, { color: distance.color }]}>
              {formatDistance(customer.distanceMeters)}
            </Text>
          </View>
        )}
      </View>
      <Icon
        name={selected ? "checkmark-circle" : "ellipse-outline"}
        size={24}
        color={selected ? fieldTheme.color.success : fieldTheme.color.border}
      />
    </Pressable>
  )
}

function HistoryPanel({
  copy,
  visits,
  loadState,
  language,
  tablet,
  bottomPadding,
  onRetry,
  onOpenVisit,
}: {
  copy: Copy
  visits: Visit[]
  loadState: LoadState
  language: string
  tablet: boolean
  bottomPadding: number
  onRetry: () => void
  onOpenVisit: (visit: Visit) => void
}) {
  return (
    <View style={[styles.historyContent, { paddingBottom: bottomPadding }]}>
      <HistoryHeading copy={copy} count={visits.length} />
      {visits.length === 0
        ? loadState === "loading"
          ? <LoadingState copy={copy} />
          : loadState === "error"
            ? <StateNotice kind="error" copy={copy} onRetry={onRetry} />
            : <EmptyHistory copy={copy} tablet={tablet} />
        : visits.map((item) => <VisitRow visit={item} key={item.id} copy={copy} language={language} onPress={onOpenVisit} />)}
    </View>
  )
}

function HistoryHeading({ copy, count }: { copy: Copy; count: number }) {
  return (
    <View style={styles.historyHeading}>
      <View>
        <Text style={styles.sectionEyebrow}>{copy.historyEyebrow}</Text>
        <Text style={styles.historyTitle}>{copy.historyTitle}</Text>
      </View>
      <View style={styles.historyCountPill}>
        <Text style={styles.historyCount}>{copy.historyCount.replace("{{count}}", String(count))}</Text>
      </View>
    </View>
  )
}

function VisitRow({ visit, copy, language, onPress }: {
  visit: Visit
  copy: Copy
  language: string
  onPress?: (visit: Visit) => void
}) {
  const active = visit.status === "CHECKED_IN"
  const pending = visit.pendingCheckOut === true
  const startTime = formatVisitStart(visit.checkInAt, language)
  // Closed on another day: the end carries its date (mockup, 2026-10-31).
  const endTime = visitEndsSameDay(visit.checkInAt, visit.checkOutAt)
    ? formatVisitClock(visit.checkOutAt, language)
    : formatVisitStart(visit.checkOutAt, language)
  const tone = pending
    ? { color: fieldTheme.color.amber, background: fieldTheme.color.amberSoft, icon: "cloud-upload-outline" }
    : active
      ? { color: fieldTheme.color.success, background: fieldTheme.color.successSoft, icon: "radio-outline" }
      : { color: fieldTheme.color.primary, background: fieldTheme.color.primarySoft, icon: "checkmark-outline" }
  const status = pending ? copy.pendingStatus : active ? copy.activeStatus : copy.completeStatus
  const openable = Boolean(onPress) && typeof visit.id === "string" && visit.id.length > 0
  const Row: any = openable ? Pressable : View
  return (
    <Row
      accessibilityRole={openable ? "button" : undefined}
      accessibilityLabel={openable ? `${visit.customer?.name || "—"}, ${status}` : undefined}
      onPress={openable ? () => onPress?.(visit) : undefined}
      style={openable
        ? ({ pressed }: { pressed: boolean }) => [styles.visitRow, active && styles.visitRowActive, pressed && styles.pressed]
        : [styles.visitRow, active && styles.visitRowActive]}
    >
      <View style={styles.visitStatusIcon}>
        <Icon name={tone.icon} size={21} color={tone.color} />
      </View>
      <View style={styles.visitCopy}>
        <Text style={styles.visitName} numberOfLines={1}>{visit.customer?.name || "—"}</Text>
        <Text style={styles.visitAddress} numberOfLines={1}>{visit.customer?.address || copy.noAddress}</Text>
        <View style={styles.visitMetaRow}>
          <Text style={styles.visitTime}>{startTime || copy.noTime}{endTime ? ` – ${endTime}` : ""}</Text>
          {visit.duration != null && (
            <Text style={styles.visitDuration} numberOfLines={1}>{visitDurationLabel(visit.duration, visitScreenLanguage(language))}</Text>
          )}
        </View>
      </View>
      <View style={styles.statusPill}>
        <Text style={[styles.statusText, { color: tone.color }]}>{status}</Text>
      </View>
      {openable ? <Icon name="chevron-forward" size={18} color={fieldTheme.color.inkMuted} /> : null}
    </Row>
  )
}

function StateNotice({ kind, copy, cachedTitle, onRetry }: {
  kind: "offline" | "error"
  copy: Copy
  /** Why the saved data is on screen; absent for the plain error state. */
  cachedTitle?: string
  onRetry: () => void
}) {
  const offline = kind === "offline"
  const color = offline ? fieldTheme.color.amber : fieldTheme.color.danger
  return (
    <View style={[styles.stateNotice, { borderLeftColor: color }]} accessibilityLiveRegion="polite">
      <Icon name={offline ? "cloud-offline-outline" : "alert-circle-outline"} size={23} color={color} />
      <View style={styles.stateNoticeCopy}>
        <Text style={[styles.stateNoticeTitle, { color }]}>{offline ? cachedTitle ?? copy.offlineTitle : copy.errorTitle}</Text>
        <Text style={styles.stateNoticeBody}>{offline ? copy.offlineBody : copy.errorBody}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}>
        <Icon name="refresh" size={18} color={color} />
        <Text style={[styles.retryText, { color }]}>{offline ? copy.refresh : copy.retry}</Text>
      </Pressable>
    </View>
  )
}

function LoadingState({ copy, compact = false }: { copy: Copy; compact?: boolean }) {
  return (
    <View style={[styles.loadingState, compact && styles.loadingStateCompact]} accessibilityLiveRegion="polite">
      <ActivityIndicator size={compact ? "small" : "large"} color={fieldTheme.color.primary} />
      <View style={styles.loadingCopy}>
        <Text style={styles.loadingTitle}>{copy.loadingTitle}</Text>
        {!compact && <Text style={styles.loadingBody}>{copy.loadingBody}</Text>}
      </View>
    </View>
  )
}

function EmptyHistory({ copy, tablet = false }: { copy: Copy; tablet?: boolean }) {
  return (
    <View style={[styles.emptyHistory, tablet && styles.emptyHistoryTablet]} accessibilityLiveRegion="polite">
      <View style={styles.emptyIconWrap}>
        <Icon name="time-outline" size={32} color={fieldTheme.color.primary} />
      </View>
      <Text style={styles.emptyTitle}>{copy.emptyHistoryTitle}</Text>
      <Text style={styles.emptyBody}>{copy.emptyHistoryBody}</Text>
    </View>
  )
}

function MetaPill({ icon, text }: { icon: string; text: string }) {
  return (
    <View style={styles.metaPill}>
      <Icon name={icon} size={16} color={fieldTheme.color.inkMuted} />
      <Text style={styles.metaPillText}>{text}</Text>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  // White like the tabs' headers (owner-approved colours, 2026-10-18): green
  // stays the accent, the screen's one fill is its main button.
  header: {
    backgroundColor: fieldTheme.color.surface,
    borderBottomWidth: 1,
    borderBottomColor: fieldTheme.color.border,
    paddingHorizontal: fieldTheme.space.lg,
    paddingBottom: fieldTheme.space.lg,
  },
  headerInner: { width: "100%", maxWidth: 1180, alignSelf: "center" },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md },
  backButton: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: fieldTheme.radius.sm,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
  },
  headerCopy: { flex: 1 },
  eyebrow: {
    color: fieldTheme.color.primary,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    letterSpacing: 0.7,
  },
  headerTitle: {
    color: fieldTheme.color.ink,
    fontSize: 29,
    lineHeight: 35,
    fontWeight: "700",
    marginTop: 2,
  },
  headerSubtitle: {
    color: fieldTheme.color.inkMuted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: fieldTheme.space.xs,
    maxWidth: 760,
  },
  phoneContent: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: fieldTheme.space.lg,
  },
  tabletBody: {
    width: "100%",
    maxWidth: 1180,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.lg,
    paddingHorizontal: fieldTheme.space.lg,
  },
  tabletActionPane: { flex: 0.92 },
  tabletHistoryPane: { flex: 1.08 },
  actionContent: { paddingVertical: fieldTheme.space.lg },
  actionStack: { gap: fieldTheme.space.md },
  visitHint: { marginHorizontal: 0, marginTop: 0, alignItems: "flex-start" },
  // White cards lifted off the tinted ground (owner-approved mockup, 2026-10-18).
  manualCard: {
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
    padding: fieldTheme.space.lg,
  },
  activeCard: {
    ...fieldTheme.card,
    borderWidth: 1,
    borderColor: fieldTheme.color.primary,
    borderRadius: fieldTheme.radius.lg,
    padding: fieldTheme.space.lg,
  },
  cardTablet: { padding: fieldTheme.space.xl },
  sectionIconRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  sectionIcon: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
  },
  sectionTitleCopy: { flex: 1 },
  sectionEyebrow: {
    color: fieldTheme.color.primary,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  sectionTitle: { color: fieldTheme.color.ink, fontSize: 20, lineHeight: 25, fontWeight: "700", marginTop: 2 },
  sectionBody: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, marginTop: fieldTheme.space.md },
  fieldLabel: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "500", marginTop: fieldTheme.space.lg, marginBottom: fieldTheme.space.sm },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    borderRadius: fieldTheme.radius.sm,
    backgroundColor: fieldTheme.color.canvas,
    paddingHorizontal: fieldTheme.space.md,
  },
  searchInput: { flex: 1, color: fieldTheme.color.ink, fontSize: 15, paddingVertical: 0 },
  clearButton: { alignItems: "center", justifyContent: "center" },
  customerListHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: fieldTheme.space.sm,
    marginTop: fieldTheme.space.lg,
    marginBottom: fieldTheme.space.sm,
  },
  customerListTitle: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "700" },
  customerListCount: { color: fieldTheme.color.inkMuted, fontSize: 11, fontWeight: "700" },
  customerList: { gap: fieldTheme.space.sm },
  customerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    paddingHorizontal: fieldTheme.space.sm,
    paddingVertical: fieldTheme.space.sm,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.canvas,
  },
  customerRowSelected: { borderColor: fieldTheme.color.success, borderLeftWidth: 4 },
  customerAvatar: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14, borderWidth: 1, borderColor: fieldTheme.color.border },
  customerInitial: { fontSize: 17, fontWeight: "700" },
  customerCopy: { flex: 1, minWidth: 0 },
  customerName: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  customerAddress: { color: fieldTheme.color.inkMuted, fontSize: 11, lineHeight: 16, marginTop: 2 },
  customerMeta: { alignItems: "flex-end", gap: 3 },
  smallPill: { minHeight: 22, justifyContent: "center" },
  smallPillText: { fontSize: 10, fontWeight: "700" },
  customerStatePill: { alignSelf: "flex-start", marginTop: 4 },
  customerStateText: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  customerEmpty: { alignItems: "center", paddingHorizontal: fieldTheme.space.lg, paddingVertical: fieldTheme.space.xl },
  customerEmptyTitle: { color: fieldTheme.color.ink, fontSize: 15, fontWeight: "700", textAlign: "center", marginTop: fieldTheme.space.sm },
  customerEmptyBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18, textAlign: "center", marginTop: fieldTheme.space.xs },
  selectionSummary: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    marginTop: fieldTheme.space.lg,
    paddingHorizontal: fieldTheme.space.md,
    borderRadius: fieldTheme.radius.sm,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    borderLeftWidth: 4,
    borderLeftColor: fieldTheme.color.success,
    backgroundColor: fieldTheme.color.surface,
  },
  selectionCopy: { flex: 1 },
  selectionLabel: { color: fieldTheme.color.success, fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  selectionName: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "700", marginTop: 1 },
  prerequisite: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.lg },
  prerequisiteText: { flex: 1, color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },
  issueBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.sm,
    padding: fieldTheme.space.md,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    borderLeftWidth: 4,
    borderLeftColor: fieldTheme.color.danger,
    backgroundColor: fieldTheme.color.surface,
  },
  issueCopy: { flex: 1, gap: 2 },
  issueAction: { alignSelf: "flex-start", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, marginTop: 8, paddingHorizontal: 14, borderRadius: 12, backgroundColor: fieldTheme.color.primary },
  issueActionText: { color: fieldTheme.color.onColor, fontSize: 13, fontWeight: "700" },
  issueTitle: { color: fieldTheme.color.danger, fontSize: 14, fontWeight: "700", lineHeight: 19 },
  issueBody: { color: fieldTheme.color.ink, fontSize: 13, lineHeight: 18 },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
    backgroundColor: fieldTheme.color.primary,
    borderRadius: fieldTheme.radius.md,
    marginTop: fieldTheme.space.md,
    paddingHorizontal: fieldTheme.space.lg,
  },
  finishButton: { backgroundColor: fieldTheme.color.coralFill },
  primaryButtonText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "700" },
  activeMeta: { flexDirection: "row", flexWrap: "wrap", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.lg },
  visitTimeNotice: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, borderRadius: fieldTheme.radius.sm, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.amber, backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.md, marginTop: fieldTheme.space.md },
  visitTimeNoticeOvertime: { borderLeftColor: fieldTheme.color.danger },
  visitTimeNoticeText: { flex: 1, color: fieldTheme.color.amber, fontSize: 12, lineHeight: 17, fontWeight: "500" },
  visitTimeNoticeTextOvertime: { color: fieldTheme.color.danger },
  metaPill: { minHeight: 34, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: fieldTheme.radius.pill, borderWidth: 1, borderColor: fieldTheme.color.border, paddingHorizontal: fieldTheme.space.md },
  metaPillText: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "500" },
  addressRow: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.md },
  addressText: { flex: 1, color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18 },
  pendingNotice: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, borderRadius: fieldTheme.radius.sm, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.amber, backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.md, marginTop: fieldTheme.space.md },
  pendingText: { flex: 1, color: fieldTheme.color.amber, fontSize: 12, lineHeight: 17, fontWeight: "700" },
  // Three actions side by side left about 110 dp each, and «Задачи и
  // презентации» broke mid-word into «презентац / ии». One under another:
  // full width, icon first, label on one line.
  secondaryActionRow: { gap: fieldTheme.space.sm, marginTop: fieldTheme.space.lg },
  secondaryButton: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, borderWidth: 1, borderColor: fieldTheme.color.primary, borderRadius: fieldTheme.radius.md, paddingHorizontal: fieldTheme.space.lg },
  secondaryButtonText: { flex: 1, color: fieldTheme.color.primary, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  historyContent: { paddingVertical: fieldTheme.space.lg },
  historyHeading: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: fieldTheme.space.sm, marginBottom: fieldTheme.space.md },
  historyTitle: { color: fieldTheme.color.ink, fontSize: 21, lineHeight: 27, fontWeight: "700", marginTop: 2 },
  historyCountPill: { minHeight: 32, justifyContent: "center", borderRadius: fieldTheme.radius.pill, borderWidth: 1, borderColor: fieldTheme.color.border, paddingHorizontal: fieldTheme.space.md },
  historyCount: { color: fieldTheme.color.inkMuted, fontSize: 11, fontWeight: "500" },
  visitRow: { minHeight: 88, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, ...fieldTheme.card, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.md, marginBottom: fieldTheme.space.sm },
  visitRowActive: { borderWidth: 1, borderColor: fieldTheme.color.primary },
  visitStatusIcon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  visitCopy: { flex: 1, minWidth: 0 },
  visitName: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  visitAddress: { color: fieldTheme.color.inkMuted, fontSize: 11, lineHeight: 16, marginTop: 2 },
  // Wraps as a whole: a long «date – date» pushes the length to the next line, never splits it.
  visitMetaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: fieldTheme.space.sm, rowGap: 2, marginTop: fieldTheme.space.xs },
  visitTime: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "700" },
  visitDuration: { color: fieldTheme.color.primary, fontSize: 12, fontWeight: "700" },
  statusPill: { minHeight: 30, maxWidth: 120, justifyContent: "center" },
  statusText: { fontSize: 10, lineHeight: 13, fontWeight: "700", textAlign: "center" },
  stateNotice: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: fieldTheme.space.sm, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, backgroundColor: fieldTheme.color.surface, padding: fieldTheme.space.md, marginBottom: fieldTheme.space.md },
  stateNoticeCopy: { flex: 1, minWidth: 190 },
  stateNoticeTitle: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  stateNoticeBody: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  retryButton: { minHeight: LAYOUT_TOUCH_TARGETS.compact, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.xs, paddingHorizontal: fieldTheme.space.sm },
  retryText: { fontSize: 12, fontWeight: "700" },
  loadingState: { minHeight: 220, alignItems: "center", justifyContent: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.xl },
  loadingStateCompact: { minHeight: 110, flexDirection: "row", padding: fieldTheme.space.md },
  loadingCopy: { alignItems: "center" },
  loadingTitle: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "700", textAlign: "center" },
  loadingBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18, textAlign: "center", marginTop: fieldTheme.space.xs },
  emptyHistory: { minHeight: 260, alignItems: "center", justifyContent: "center", padding: fieldTheme.space.xl },
  emptyHistoryTablet: { minHeight: 360 },
  emptyIconWrap: { width: 66, height: 66, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  emptyTitle: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 22, fontWeight: "700", textAlign: "center", marginTop: fieldTheme.space.lg },
  emptyBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, textAlign: "center", maxWidth: 430, marginTop: fieldTheme.space.sm },
  disabled: { opacity: 0.42 },
  pressed: { opacity: 0.72 },
}))
