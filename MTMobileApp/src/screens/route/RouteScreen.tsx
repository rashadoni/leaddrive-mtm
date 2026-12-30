import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Animated,
  AppState,
  FlatList,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import Geolocation from "@react-native-community/geolocation"
import { useIsFocused, useNavigation } from "@react-navigation/native"
import { SafeAreaProvider } from "react-native-safe-area-context"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useTranslation } from "react-i18next"
import {
  openBatterySleepSettings,
  batterySleepExempt,
  ensureReminderChannel,
  requestNotificationPermission,
} from "../../services/field-notifications"
import {
  lastBatteryPromptAt,
  rememberBatteryPrompt,
  shouldAskBatterySleepExemption,
} from "../../services/battery-sleep-prompt"
import { cancelVisitOverrunReminders, scheduleVisitOverrunReminders } from "../../services/visit-overrun-reminder"
import i18next from "i18next"
import Icon from "react-native-vector-icons/Ionicons"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import { api } from "../../services/api"
import { ask, notify } from "../../services/app-feedback"
import { cachedJointPlans, jointManagersByStop, refreshJointManagers, type AgentJointPlan } from "../../services/joint-visit"
import { askJointManagerForCheckIn, prefetchJointManagersForCheckIn } from "../../services/joint-visit-check-in"
import PreviousNoteStrip from "../../components/PreviousNoteStrip"
import { clinicFollowUp, clinicGroups, nextDoctorInClinic } from "./clinic-chain"
import { paneFollow } from "./tablet-pane-follow"
import { previousNoteBeforeVisit } from "../../services/previous-visit-note"
import { ensureFieldLocation } from "../../services/field-location-permission"
import { lastKnownPosition } from "../../services/location"
import { readVisitPosition, useWarmVisitPosition } from "../../services/visit-position"
import { visitPhotoWatermark } from "../../services/visit-photo-watermark"
import { readOfflineRoute } from "../../services/offline-reads"
import { enqueueMediaUpload, photoIdentity } from "../../services/media-outbox"
import {
  queueVisitCheckIn,
  queueVisitCheckOut,
  readOptimisticVisit,
  reconcileOptimisticVisit,
  type OptimisticVisit,
} from "../../services/visit-outbox"
import { runMobileSync } from "../../services/sync-engine"
import { conflictOutboxOperations } from "../../services/outbox"
import { useAuthStore } from "../../store/auth"
import { useBootstrapStore } from "../../store/bootstrap"
import { agentMay, agentMayCheckInOutsideZone } from "../../lib/agent-permissions"
import { waitingLocationFixFor } from "../../store/location-fixes"
import { locationFixCoversCheckIn } from "../base/organization-location-fix-model"
import { checkInRadiusMeters, FALLBACK_CHECK_IN_RADIUS_METERS } from "../../lib/check-in-radius"
import { doctorOtherClinicHere, parseDoctorOtherClinics } from "../../services/doctor-other-clinic"
import { useWorkdayStore, workdayKey } from "../../store/workday"
import { useSyncStatusStore } from "../../store/sync-status"
import { refreshRouteFieldSession } from "../../services/field-session"
import { submitRouteCommand } from "../../services/route-command-journal"
import { publishedRouteEditAvailability } from "../../services/published-route-edit"
import { useTabBarPadding, useHeaderTop } from "../../hooks/useTabBarHeight"
import { useAutoRefresh } from "../../hooks/useAutoRefresh"
import { AppNoticeLayer } from "../../components/AppFeedbackHost"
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
import RouteSectionHeader from "./RouteSectionHeader"
import HowToButton from "../../components/how-to/HowToButton"
import { DayLineStation } from "../../components/DayLine"
import { dayStopState } from "../../components/day-line"
import { fieldTheme, themed, useFieldColorScheme } from "../../theme/fieldTheme"
import GuideSpot from "../../components/guide/GuideSpot"
import { LAYOUT_TOUCH_TARGETS, isTwoPaneTabWidth } from "../../theme/layoutBreakpoints"
import {
  awaitingRouteStops,
  checkInNoticeName,
  markStopFinishedLocally,
  withLocallyFinishedStops,
  withoutRefusedVisits,
  type LocallyFinishedStops,
  nearestPendingStopId,
  routeDockAction,
  routeStopWho,
  routeActionPanelState,
  routeAwaitsApproval,
  type AwaitingRouteStop,
  routeScreenPresentation,
  routeStopState,
  type RouteBannerMode,
  type RouteDataOrigin,
  type RouteLoadIssue,
} from "./route-screen-state"
import { hasUsableCoordinates, IMPLAUSIBLE_DISTANCE_METERS } from "../visit/visit-checkin-model"
import { toVisitWorkspace, visitActionShown, type VisitWorkspace } from "../../services/visit-workspace"
import { staleVisitDayDate, visitOpenSinceEarlierDay } from "../../services/stale-visit"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { directionsUrl } from "../../lib/directions"

interface RoutePoint {
  id: string
  orderIndex: number
  status: string
  plannedTime?: string
  visitedAt?: string
  distanceMeters?: number | null
  /** The server's check-in zone for this stop (customer radius, else the organization's). */
  geofenceRadiusMeters?: number | null
  customer: { id: string; name: string; address?: string; latitude?: number; longitude?: number }
  /** The doctor this stop is about, when the route was planned by doctors. */
  contact?: { id?: string; displayName?: string | null; specialtyName?: string | null } | null
  /** The note from the last visit to this doctor or place (server, 2026-11-13); absent on older servers. */
  previousNote?: unknown
  /** The doctor's other clinics where the server accepts this stop's visit, with their pins (2026-11-13). */
  otherClinics?: unknown
}

interface Route {
  id: string
  name?: string
  date: string
  status: string
  version?: number | null
  agentId?: string | null
  totalPoints: number
  visitedPoints: number
  points: RoutePoint[]
}

type RouteLanguage = "ru" | "az" | "en"

const ROUTE_COPY = {
  ru: {
    title: "Маршрут на сегодня",
    subtitle: "Идите по точкам по порядку — приложение подскажет следующий шаг.",
    plannedRoute: "Плановый маршрут",
    plannedRouteBody: "Точки, запланированные на сегодня.",
    nextStop: "Следующая точка",
    selectedStop: "Выбранная точка",
    activeVisit: "Сейчас идёт визит",
    staleVisitTitle: "Не закрыт визит от {{date}}",
    staleVisitBody: "Этот визит забыли закрыть. Закройте его — фото и презентации в него уже не добавить, сегодняшние визиты идут отдельно.",
    closeStaleVisit: "Закрыть визит",
    reminderChannel: "Напоминания о визитах",
    reminderChannelHint: "Напоминание, если визит идёт дольше обычного.",
    routeComplete: "Маршрут выполнен",
    routeCompleteBody: "Все плановые точки на сегодня посещены.",
    progress: "{{done}} из {{total}} точек готово",
    remaining: "Осталось: {{count}}",
    openMaps: "Построить путь",
    doctorHereTitle: "{{doctor}} сегодня здесь?",
    doctorHereBody: "Вы в клинике «{{clinic}}», а визит запланирован в «{{stop}}». Если врач сегодня принимает здесь, визит запишется в эту клинику.",
    doctorHereYes: "Да, визит здесь",
    doctorHereNo: "Нет, в запланированной",
    alreadyHere: "Я уже на месте",
    arrivedCheckIn: "Я приехал — начать визит",
    takePhoto: "Сделать фото",
    takeAnotherPhoto: "Добавить ещё фото",
    takeSignature: "Подпись клиента",
    takeSignatureRequired: "Подпись клиента — обязательно",
    signatureTaken: "Подпись получена",
    finishVisit: "Завершить визит",
    finishingVisit: "Завершение…",
    waitingForSync: "Ожидает отправки",
    photos: "Фото: {{count}}",
    visitTimer: "Визит идёт {{minutes}} мин",
    visitMinutesShort: "{{minutes}} мин",
    visitActions: "Что сделать во время визита",
    presentations: "Презентация",
    visitTasks: "Задачи визита",
    done: "Готово",
    requiredRemaining: "Обязательных действий осталось: {{count}}",
    visitWarning: "До 30 минут осталось не более 5 минут.",
    visitOvertime: "Прошло 30 минут. Завершите визит, если работа закончена.",
    recommended: "Рекомендуем идти по порядку. Следующая: {{name}}.",
    visited: "Посещено",
    skipped: "Пропущено",
    clinicGroup: "{{clinic}} · врачей: {{count}} · один приезд",
    clinicNextDoctor: "{{clinic}}: следующий врач",
    clinicStartDoctor: "Начать визит к врачу",
    clinicNotMet: "Не застал — следующий врач",
    clinicDoctorsLeft: "Ещё врачей здесь: {{count}}",
    planned: "В плане",
    visiting: "Идёт визит",
    nearest: "Ближайшая",
    pathProgress: "{{done}} из {{total}}",
    dockOpenVisit: "Открыть визит",
    dockNextStop: "Следующий клиент",
    stopNumber: "Точка {{number}}",
    distanceAway: "До точки {{distance}}",
    noAddress: "Адрес не указан. Можно начать визит, когда вы на месте.",
    chooseStop: "Выберите точку слева, чтобы увидеть следующий шаг.",
    planOwnRouteTitle: "Хотите составить свой маршрут?",
    planOwnRouteBody: "Выберите день, добавьте своих клиентов и сохраните план. Редактировать его можете только вы.",
    planOwnRoute: "Составить мой маршрут",
    awaitingApprovalTitle: "Маршрут ждёт утверждения",
    awaitingApprovalBody: "Маршрут на сегодня сохранён, но ещё не утверждён. Он появится здесь, как только менеджер его утвердит.",
    changeDraftRoute: "Изменить маршрут",
    refresh: "Обновить маршрут",
    loading: "Получаем маршрут и ваши визиты…",
    offlineTitle: "Нет связи — работаем офлайн",
    offlineBody: "Показываем сохранённый маршрут. Действия отправятся, когда интернет вернётся.",
    retainedTitle: "Связь потеряна",
    retainedBody: "Показываем маршрут, открытый ранее. Новые действия отправятся, когда интернет вернётся.",
    offlineUnavailableTitle: "Маршрут не загрузился",
    offlineUnavailableBody: "Нет связи, а сохранённого маршрута на сегодня нет. Проверьте интернет и попробуйте снова.",
    slowTitle: "Сервер отвечает медленно",
    slowBody: "Маршрут не исчез. Попробуйте обновить ещё раз.",
    slowUnavailableBody: "Не удалось загрузить маршрут, и сохранённой копии на сегодня нет. Попробуйте снова.",
    retry: "Попробовать снова",
    hint: "Потяните список вниз для обновления. Зелёная карточка всегда показывает одно главное действие.",
    dismissHint: "Скрыть подсказку",
    close: "Закрыть",
    step1: "Точка",
    step2: "Путь",
    step3: "Приезд",
    step4: "Визит",
    step5: "Готово",
    currentStep: "Шаг {{step}} из 5: {{label}}",
    workdayRequiredTitle: "Сначала начните рабочий день",
    workdayRequiredBody: "Маршрут остаётся в плане, пока начало рабочего дня не подтверждено сервером. После этого можно будет запустить маршрут.",
    startWorkday: "Начать рабочий день",
    workdayStarting: "Начинаем рабочий день…",
    workdaySyncing: "Синхронизируем рабочий день…",
    workdayStartFailed: "Не удалось начать рабочий день. Проверьте подключение и повторите.",
    batterySleepTitle: "Телефон может засыпать",
    batterySleepBody: "Тогда маршрут запишется с пропусками. Откройте настройки батареи, найдите в списке LeadDrive Route Field (может понадобиться выбрать «Все приложения») и отключите для него оптимизацию батареи.",
    batterySleepAction: "Открыть настройки",
    batterySleepLater: "Не сейчас",
    workdayPausedTitle: "Рабочий день приостановлен",
    workdayPausedBody: "Маршрут и рабочий GPS заблокированы. Возобновите рабочий день в HRM, прежде чем начинать маршрут.",
    routeStartRequiredTitle: "Маршрут ждёт запуска",
    routeStartRequiredBody: "Рабочий день уже начат. Нажмите «Начать маршрут», прежде чем строить путь или начинать визит.",
    routeFinishedTitle: "Маршрут завершён",
    routeFinishedBody: "Посещено точек: {{visited}} из {{total}}. Завершите рабочий день на экране «Сегодня», когда закончите.",
    startRoute: "Начать маршрут",
    routeStarting: "Запускаем маршрут…",
    routeStartQueuedTitle: "Начало маршрута сохранено",
    routeStartQueuedBody: "Нет связи. Запрос на запуск будет отправлен автоматически, когда интернет вернётся.",
    routeStartFailed: "Не удалось начать маршрут. Обновите план и повторите.",
    routeStartDeferredTitle: "Маршрут ещё не начат",
    routeStartDeferredBody: "Сервер не принял запрос на запуск. Приложение повторит его автоматически; если не получится, сообщите руководителю.",
  },
  az: {
    title: "Bugünkü marşrut",
    subtitle: "Nöqtələri ardıcıllıqla keçin — tətbiq növbəti addımı göstərəcək.",
    plannedRoute: "Planlı marşrut",
    plannedRouteBody: "Bu gün üçün planlaşdırılmış nöqtələr.",
    nextStop: "Növbəti nöqtə",
    selectedStop: "Seçilmiş nöqtə",
    activeVisit: "Ziyarət davam edir",
    staleVisitTitle: "{{date}} tarixli ziyarət bağlanmayıb",
    staleVisitBody: "Bu ziyarəti bağlamağı unutmusunuz. Onu bağlayın — ona artıq foto və təqdimat əlavə olunmur, bugünkü ziyarətlər ayrıca aparılır.",
    closeStaleVisit: "Ziyarəti bağla",
    reminderChannel: "Ziyarət xatırlatmaları",
    reminderChannelHint: "Ziyarət adi haldan uzun sürərsə xatırladır.",
    routeComplete: "Marşrut tamamlandı",
    routeCompleteBody: "Bu günün bütün planlı nöqtələri ziyarət edilib.",
    progress: "{{total}} nöqtədən {{done}} hazırdır",
    remaining: "Qalıb: {{count}}",
    openMaps: "Yolu aç",
    doctorHereTitle: "{{doctor}} bu gün buradadır?",
    doctorHereBody: "Siz «{{clinic}}» klinikasındasınız, vizit isə «{{stop}}» üçün planlaşdırılıb. Həkim bu gün burada qəbul edirsə, vizit bu klinikada yazılacaq.",
    doctorHereYes: "Bəli, vizit burada",
    doctorHereNo: "Xeyr, planlaşdırılan yerdə",
    alreadyHere: "Artıq buradayam",
    arrivedCheckIn: "Gəldim — ziyarətə başla",
    takePhoto: "Foto çək",
    takeAnotherPhoto: "Daha bir foto əlavə et",
    takeSignature: "Müştəri imzası",
    takeSignatureRequired: "Müştəri imzası — mütləqdir",
    signatureTaken: "İmza alındı",
    finishVisit: "Ziyarəti bitir",
    finishingVisit: "Ziyarət bitirilir…",
    waitingForSync: "Göndərilmə gözlənilir",
    photos: "Foto: {{count}}",
    visitTimer: "Ziyarət {{minutes}} dəqiqədir davam edir",
    visitMinutesShort: "{{minutes}} dəq",
    visitActions: "Ziyarət zamanı nə etmək lazımdır",
    presentations: "Təqdimat",
    visitTasks: "Ziyarət tapşırıqları",
    done: "Hazırdır",
    requiredRemaining: "Mütləq hərəkət qalıb: {{count}}",
    visitWarning: "30 dəqiqəyə 5 dəqiqədən az qalıb.",
    visitOvertime: "30 dəqiqə keçib. İş bitibsə, ziyarəti tamamlayın.",
    recommended: "Ardıcıllıqla getmək məsləhətdir. Növbəti: {{name}}.",
    visited: "Ziyarət edilib",
    skipped: "Buraxılıb",
    clinicGroup: "{{clinic}} · həkim: {{count}} · bir gəliş",
    clinicNextDoctor: "{{clinic}}: növbəti həkim",
    clinicStartDoctor: "Həkimlə ziyarətə başla",
    clinicNotMet: "Tapmadım — növbəti həkim",
    clinicDoctorsLeft: "Burada daha həkim: {{count}}",
    planned: "Plandadır",
    visiting: "Ziyarət davam edir",
    nearest: "Ən yaxın",
    pathProgress: "{{done}} / {{total}}",
    dockOpenVisit: "Ziyarəti aç",
    dockNextStop: "Növbəti müştəri",
    stopNumber: "Nöqtə {{number}}",
    distanceAway: "Nöqtəyə {{distance}}",
    noAddress: "Ünvan göstərilməyib. Məkanda olduqda ziyarətə başlaya bilərsiniz.",
    chooseStop: "Növbəti addımı görmək üçün soldan nöqtə seçin.",
    planOwnRouteTitle: "Öz marşrutunuzu qurmaq istəyirsiniz?",
    planOwnRouteBody: "Günü seçin, öz müştərilərinizi əlavə edin və planı yadda saxlayın. Onu yalnız siz redaktə edə bilərsiniz.",
    planOwnRoute: "Mənim marşrutumu qur",
    awaitingApprovalTitle: "Marşrut təsdiq gözləyir",
    awaitingApprovalBody: "Bugünkü marşrut yadda saxlanılıb, amma hələ təsdiqlənməyib. Menecer təsdiqləyən kimi burada görünəcək.",
    changeDraftRoute: "Marşrutu dəyiş",
    refresh: "Marşrutu yenilə",
    loading: "Marşrut və ziyarətlər yüklənir…",
    offlineTitle: "Bağlantı yoxdur — oflayn işləyirik",
    offlineBody: "Yadda saxlanmış marşrut göstərilir. Əməliyyatlar internet qayıdanda göndəriləcək.",
    retainedTitle: "Bağlantı kəsildi",
    retainedBody: "Əvvəl açılmış marşrut göstərilir. Yeni əməliyyatlar bağlantı bərpa olunanda göndəriləcək.",
    offlineUnavailableTitle: "Marşrut yüklənmədi",
    offlineUnavailableBody: "Bağlantı yoxdur və bu gün üçün yadda saxlanmış marşrut tapılmadı. İnterneti yoxlayın və yenidən cəhd edin.",
    slowTitle: "Server gec cavab verir",
    slowBody: "Marşrut itməyib. Yenidən yeniləməyə çalışın.",
    slowUnavailableBody: "Marşrutu yükləmək mümkün olmadı və bu gün üçün yadda saxlanmış nüsxə yoxdur. Yenidən cəhd edin.",
    retry: "Yenidən cəhd et",
    hint: "Yeniləmək üçün siyahını aşağı çəkin. Yaşıl kart həmişə bir əsas əməliyyat göstərir.",
    dismissHint: "Məsləhəti gizlət",
    close: "Bağla",
    step1: "Nöqtə",
    step2: "Yol",
    step3: "Gəliş",
    step4: "Ziyarət",
    step5: "Hazır",
    currentStep: "5 addımdan {{step}}: {{label}}",
    workdayRequiredTitle: "Əvvəl iş gününü başladın",
    workdayRequiredBody: "İş gününün başlanması server tərəfindən təsdiqlənənədək marşrut plan olaraq qalır. Bundan sonra marşrutu başlada bilərsiniz.",
    startWorkday: "İş gününə başla",
    workdayStarting: "İş günü başladılır…",
    workdaySyncing: "İş günü sinxronlaşdırılır…",
    workdayStartFailed: "İş gününü başlatmaq alınmadı. Bağlantını yoxlayıb yenidən cəhd edin.",
    batterySleepTitle: "Telefon yuxuya gedə bilər",
    batterySleepBody: "Onda marşrut boşluqlarla yazılacaq. Batareya tənzimləmələrini açın, siyahıda LeadDrive Route Field tətbiqini tapın («Bütün tətbiqlər» seçmək lazım ola bilər) və onun üçün batareya optimallaşdırmasını söndürün.",
    batterySleepAction: "Tənzimləmələri aç",
    batterySleepLater: "İndi yox",
    workdayPausedTitle: "İş günü dayandırılıb",
    workdayPausedBody: "Marşrut və iş GPS-i bloklanıb. Marşruta başlamazdan əvvəl HRM-də iş gününü davam etdirin.",
    routeStartRequiredTitle: "Marşrutun başlanması gözlənilir",
    routeStartRequiredBody: "İş günü artıq başlayıb. Yolu açmazdan və ya ziyarətə başlamazdan əvvəl «Marşruta başla» düyməsinə toxunun.",
    routeFinishedTitle: "Marşrut tamamlandı",
    routeFinishedBody: "Ziyarət edilən nöqtələr: {{visited}} / {{total}}. İşi bitirəndə «Bu gün» ekranında iş gününü bitirin.",
    startRoute: "Marşruta başla",
    routeStarting: "Marşrut başladılır…",
    routeStartQueuedTitle: "Marşrutun başlanması yadda saxlanıldı",
    routeStartQueuedBody: "Bağlantı yoxdur. Başlama sorğusu internet qayıdanda avtomatik göndəriləcək.",
    routeStartFailed: "Marşrutu başlatmaq alınmadı. Planı yeniləyib yenidən cəhd edin.",
    routeStartDeferredTitle: "Marşrut hələ başlamayıb",
    routeStartDeferredBody: "Server başlama sorğusunu qəbul etmədi. Tətbiq onu avtomatik təkrar göndərəcək; alınmasa, rəhbərinizə bildirin.",
  },
  en: {
    title: "Today's route",
    subtitle: "Follow the stops in order — the app will show the next step.",
    plannedRoute: "Planned route",
    plannedRouteBody: "Stops planned for today.",
    nextStop: "Next stop",
    selectedStop: "Selected stop",
    activeVisit: "Visit in progress",
    staleVisitTitle: "Visit from {{date}} was never closed",
    staleVisitBody: "This visit was left open. Close it — no photo or presentation can be added to it any more; today's visits are separate.",
    closeStaleVisit: "Close the visit",
    reminderChannel: "Visit reminders",
    reminderChannelHint: "A reminder when a visit runs longer than usual.",
    routeComplete: "Route complete",
    routeCompleteBody: "Every planned stop for today has been visited.",
    progress: "{{done}} of {{total}} stops complete",
    remaining: "Left: {{count}}",
    openMaps: "Get directions",
    doctorHereTitle: "Is {{doctor}} here today?",
    doctorHereBody: "You are at «{{clinic}}», and the visit is planned at «{{stop}}». If the doctor sees patients here today, the visit is recorded at this clinic.",
    doctorHereYes: "Yes, the visit is here",
    doctorHereNo: "No, at the planned one",
    alreadyHere: "I'm already here",
    arrivedCheckIn: "I've arrived — start visit",
    takePhoto: "Take a photo",
    takeAnotherPhoto: "Add another photo",
    takeSignature: "Customer signature",
    takeSignatureRequired: "Customer signature — required",
    signatureTaken: "Signature taken",
    finishVisit: "Finish visit",
    finishingVisit: "Finishing…",
    waitingForSync: "Waiting to send",
    photos: "Photos: {{count}}",
    visitTimer: "Visit active for {{minutes}} min",
    visitMinutesShort: "{{minutes}} min",
    visitActions: "What to do during this visit",
    presentations: "Presentation",
    visitTasks: "Visit tasks",
    done: "Done",
    requiredRemaining: "Required actions left: {{count}}",
    visitWarning: "The 30-minute mark is less than 5 minutes away.",
    visitOvertime: "30 minutes have passed. Finish the visit if the work is done.",
    recommended: "Following the planned order is recommended. Next: {{name}}.",
    visited: "Visited",
    skipped: "Skipped",
    clinicGroup: "{{clinic}} · doctors: {{count}} · one arrival",
    clinicNextDoctor: "{{clinic}}: next doctor",
    clinicStartDoctor: "Start the visit to the doctor",
    clinicNotMet: "Not found — next doctor",
    clinicDoctorsLeft: "More doctors here: {{count}}",
    planned: "Planned",
    visiting: "Visit in progress",
    nearest: "Nearest",
    pathProgress: "{{done}} of {{total}}",
    dockOpenVisit: "Open visit",
    dockNextStop: "Next client",
    stopNumber: "Stop {{number}}",
    distanceAway: "{{distance}} away",
    noAddress: "No address is saved. You can start the visit when you are there.",
    chooseStop: "Choose a stop on the left to see the next action.",
    planOwnRouteTitle: "Want to create your own route?",
    planOwnRouteBody: "Choose a day, add your customers and save the plan. Only you can edit it.",
    planOwnRoute: "Create my route",
    awaitingApprovalTitle: "Route is waiting for approval",
    awaitingApprovalBody: "Today's route is saved but not approved yet. It will appear here as soon as your manager approves it.",
    changeDraftRoute: "Change route",
    refresh: "Refresh route",
    loading: "Loading your route and visits…",
    offlineTitle: "No connection — working offline",
    offlineBody: "Showing the saved route. Actions will send when the connection returns.",
    retainedTitle: "Connection lost",
    retainedBody: "Showing the route opened earlier. New actions will send when the connection returns.",
    offlineUnavailableTitle: "Route could not load",
    offlineUnavailableBody: "There is no connection and no saved route for today. Check your connection and try again.",
    slowTitle: "The server is responding slowly",
    slowBody: "Your route has not disappeared. Try refreshing again.",
    slowUnavailableBody: "The route could not load and there is no saved copy for today. Try again.",
    retry: "Try again",
    hint: "Pull the list down to refresh. The green panel always shows one main action.",
    dismissHint: "Hide hint",
    close: "Close",
    step1: "Stop",
    step2: "Travel",
    step3: "Arrive",
    step4: "Visit",
    step5: "Done",
    currentStep: "Step {{step}} of 5: {{label}}",
    workdayRequiredTitle: "Start the workday first",
    workdayRequiredBody: "The route remains a plan until the server confirms your workday start. Then you can start the route.",
    startWorkday: "Start workday",
    workdayStarting: "Starting workday…",
    workdaySyncing: "Syncing workday…",
    workdayStartFailed: "We could not start the workday. Check your connection and try again.",
    batterySleepTitle: "The phone may fall asleep",
    batterySleepBody: "The route would then be recorded with gaps. Open the battery settings, find LeadDrive Route Field in the list (you may need to pick «All apps») and turn battery optimization off for it.",
    batterySleepAction: "Open settings",
    batterySleepLater: "Not now",
    workdayPausedTitle: "Workday is paused",
    workdayPausedBody: "Route work and GPS are blocked. Resume the workday in HRM before starting the route.",
    routeStartRequiredTitle: "Route is waiting to start",
    routeStartRequiredBody: "The workday has started. Tap Start route before getting directions or beginning a visit.",
    routeFinishedTitle: "Route finished",
    routeFinishedBody: "Stops visited: {{visited}} of {{total}}. End the workday on the Today screen when you are done.",
    startRoute: "Start route",
    routeStarting: "Starting route…",
    routeStartQueuedTitle: "Route start saved",
    routeStartQueuedBody: "There is no connection. The start request will be sent automatically when it returns.",
    routeStartFailed: "We could not start the route. Refresh the plan and try again.",
    routeStartDeferredTitle: "The route has not started yet",
    routeStartDeferredBody: "The server did not accept the start request. The app will retry it automatically; if it keeps failing, tell your manager.",
  },
} as const

const GEOFENCE_DEFAULT = FALLBACK_CHECK_IN_RADIUS_METERS

/** The zone the server will accept for this stop; see lib/check-in-radius.ts. */
function pointCheckInRadius(point: { geofenceRadiusMeters?: number | null }): number {
  return checkInRadiusMeters(point.geofenceRadiusMeters, useBootstrapStore.getState().data?.policies)
}
/** How long the route read waits for a GPS fix before showing the stops without distances. */
const ROUTE_STOPS_BEFORE_GPS_MS = 1500

function routeLanguage(language: string): RouteLanguage {
  if (language.toLowerCase().startsWith("az")) return "az"
  if (language.toLowerCase().startsWith("en")) return "en"
  return "ru"
}

export function routeLayout(width: number): "phone" | "tablet" {
  // The room right of the rail, not the window: see tabContentWidth.
  return isTwoPaneTabWidth(width) ? "tablet" : "phone"
}

function distanceColor(meters: number, radius: number = GEOFENCE_DEFAULT): string {
  if (meters < radius) return fieldTheme.color.success
  if (meters < 500) return fieldTheme.color.amber
  return fieldTheme.color.danger
}

/**
 * A distance that cannot be a real trip means the stored coordinates are wrong
 * (or the 0°,0° placeholder). It is hidden instead of shown as "6745.7 km".
 */
function plausibleDistance(meters: number | null | undefined): number | null {
  if (meters == null || !Number.isFinite(meters) || meters > IMPLAUSIBLE_DISTANCE_METERS) return null
  return meters
}

function sanitizeRouteDistances<T extends { points?: Array<{ distanceMeters?: number | null }> }>(route: T): T {
  if (!Array.isArray(route.points)) return route
  return {
    ...route,
    points: route.points.map((point) => ({ ...point, distanceMeters: plausibleDistance(point.distanceMeters) })),
  }
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

function localRouteDateKey(now: Date = new Date()): string {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-")
}

function routeDateKey(value: unknown): string | null {
  if (typeof value !== "string") return null
  return value.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
}

function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radius = 6_371_000
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180
  const deltaLat = toRadians(lat2 - lat1)
  const deltaLon = toRadians(lon2 - lon1)
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(deltaLon / 2) ** 2
  return 2 * radius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function renderTemplate(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.replace(`{{${key}}}`, String(value)),
    template,
  )
}

function pointStatus(point: RoutePoint, copy: (typeof ROUTE_COPY)[RouteLanguage], visitingPointId?: string | null) {
  const state = routeStopState(point, visitingPointId)
  if (state === "visiting") return { label: copy.visiting, icon: "radio-button-on" as const, color: fieldTheme.color.amber }
  if (state === "visited") return { label: copy.visited, icon: "checkmark-circle" as const, color: fieldTheme.color.success }
  if (state === "skipped") return { label: copy.skipped, icon: "remove-circle" as const, color: fieldTheme.color.danger }
  return { label: copy.planned, icon: "ellipse-outline" as const, color: fieldTheme.color.inkMuted }
}

function ActionButton({
  label,
  icon,
  onPress,
  disabled = false,
  tone = "primary",
}: {
  label: string
  icon: string
  onPress: () => void
  disabled?: boolean
  tone?: "primary" | "secondary" | "danger"
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        tone === "secondary" && styles.actionButtonSecondary,
        tone === "danger" && styles.actionButtonDanger,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      <Icon
        name={icon}
        size={21}
        color={tone === "secondary" ? fieldTheme.color.primaryStrong : fieldTheme.color.onColor}
      />
      <Text style={[styles.actionButtonText, tone === "secondary" && styles.actionButtonTextSecondary]}>
        {label}
      </Text>
    </Pressable>
  )
}

function VisitActionButton({
  label,
  detail,
  icon,
  done = false,
  onPress,
  disabled = false,
  tone = fieldTheme.color.primaryStrong,
}: {
  label: string
  detail?: string
  icon: string
  /** The icon's colour: what the action is about, as elsewhere in the app. */
  tone?: string
  done?: boolean
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, detail].filter(Boolean).join(". ")}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.visitAction, done && styles.visitActionDone, disabled && styles.buttonDisabled, pressed && !disabled && styles.buttonPressed]}
    >
      <View style={[styles.visitActionIcon, done && styles.visitActionIconDone]}>
        <Icon name={done ? "checkmark" : icon} size={22} color={done ? fieldTheme.color.success : tone} />
      </View>
      <View style={styles.visitActionCopy}>
        <Text style={[styles.visitActionLabel, done && styles.visitActionLabelDone]}>{label}</Text>
        {detail ? <Text style={styles.visitActionDetail}>{detail}</Text> : null}
      </View>
      <Icon name="chevron-forward" size={20} color={fieldTheme.color.inkMuted} />
    </Pressable>
  )
}

function RouteExecutionGate({
  mode,
  busy,
  copy,
  onPress,
  disabled = false,
  flushTop = false,
}: {
  mode: "workday" | "route" | "paused"
  busy: boolean
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  onPress: () => void
  disabled?: boolean
  flushTop?: boolean
}) {
  const workday = mode === "workday"
  const paused = mode === "paused"
  const title = paused
    ? copy.workdayPausedTitle
    : workday
      ? copy.workdayRequiredTitle
      : copy.routeStartRequiredTitle
  const body = paused
    ? copy.workdayPausedBody
    : workday
      ? copy.workdayRequiredBody
      : copy.routeStartRequiredBody
  return (
    <View style={[styles.actionPanel, flushTop && styles.paneStateCard]} accessibilityLiveRegion="polite">
      {/* One title. It used to stand twice, once small and once large, one
          line under the other (owner's phone, 7 October 2026). */}
      <View style={styles.actionEyebrowRow}>
        <Icon name={workday || paused ? "briefcase-outline" : "play-circle-outline"} size={22} color={fieldTheme.color.amber} />
        <Text style={[styles.actionTitle, styles.gateTitle, flushTop && styles.paneStateTitle]}>{title}</Text>
      </View>
      <Text style={styles.actionAddress}>{body}</Text>
      {!paused ? (
        <View style={flushTop && styles.paneStateFooter}>
          <ActionButton
            label={busy
              ? (workday ? copy.workdaySyncing : copy.routeStarting)
              : (workday ? copy.startWorkday : copy.startRoute)}
            icon={busy ? "hourglass-outline" : "play-circle"}
            onPress={onPress}
            disabled={busy || disabled}
          />
        </View>
      ) : null}
    </View>
  )
}

function RouteFinishedPanel({ visited, total, copy, flushTop = false }: {
  visited: number
  total: number
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  flushTop?: boolean
}) {
  return (
    <View style={[styles.actionPanel, flushTop && styles.flushTop]} accessibilityLiveRegion="polite" testID="route-action-panel-finished">
      <View style={styles.actionEyebrowRow}>
        <Icon name="checkmark-circle" size={19} color={fieldTheme.color.success} />
        <Text style={styles.actionEyebrow}>{copy.routeFinishedTitle}</Text>
      </View>
      <Text style={styles.actionTitle}>{copy.routeFinishedTitle}</Text>
      <Text style={styles.actionAddress}>
        {copy.routeFinishedBody.replace("{{visited}}", String(visited)).replace("{{total}}", String(total))}
      </Text>
    </View>
  )
}

// Stands where the panel will be while routeActionPanelState cannot yet tell
// which one it is: the loading words the list already uses, no order and no
// button (Galaxy S23, 2026-09-14 — the gate asked to start a started route).
function RouteActionPanelLoading({ copy, flushTop = false }: { copy: (typeof ROUTE_COPY)[RouteLanguage]; flushTop?: boolean }) {
  return (
    <View style={[styles.actionPanelEmpty, styles.actionPanelLoading, flushTop && styles.paneStateCard]} testID="route-action-panel-loading">
      <ActivityIndicator color={fieldTheme.color.primary} />
      <Text style={styles.actionEmptyText}>{copy.loading}</Text>
    </View>
  )
}

function JourneySteps({
  activeStep,
  copy,
  compact,
}: {
  activeStep: number
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  compact: boolean
}) {
  const labels = [copy.step1, copy.step2, copy.step3, copy.step4, copy.step5]
  return (
    <View style={styles.stepsWrap} accessibilityLabel={renderTemplate(copy.currentStep, { step: activeStep, label: labels[activeStep - 1] })}>
      <View style={styles.stepsRow}>
        {labels.map((label, index) => {
          const step = index + 1
          const done = step < activeStep
          const current = step === activeStep
          return (
            <React.Fragment key={label}>
              <View style={styles.stepItem}>
                <View style={[styles.stepCircle, done && styles.stepCircleDone, current && styles.stepCircleCurrent]}>
                  {done ? (
                    <Icon name="checkmark" size={14} color={fieldTheme.color.success} />
                  ) : (
                    <Text style={[styles.stepNumber, current && styles.stepNumberCurrent]}>{step}</Text>
                  )}
                </View>
                {!compact && <Text style={[styles.stepLabel, current && styles.stepLabelCurrent]}>{label}</Text>}
              </View>
              {index < labels.length - 1 && <View style={[styles.stepLine, done && styles.stepLineDone]} />}
            </React.Fragment>
          )
        })}
      </View>
      {compact && (
        <Text style={styles.currentStepText}>
          {renderTemplate(copy.currentStep, { step: activeStep, label: labels[activeStep - 1] })}
        </Text>
      )}
    </View>
  )
}

/**
 * Owner 2026-09-23: the exemption cannot be granted for the agent, so the
 * screen says plainly what is at stake and keeps the way to it in reach —
 * instead of a dialog that was dismissed once and gone for a week. Since
 * 2026-10-18 the way is the phone's battery settings, not a system dialog
 * (Google Play).
 */
function BatterySleepNotice({
  visible,
  copy,
  onFix,
}: {
  visible: boolean
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  onFix: () => void
}) {
  if (!visible) return null
  return (
    <View style={[styles.connectionBanner, styles.connectionBannerSlow]} accessibilityLiveRegion="polite">
      <Icon name="battery-charging-outline" size={22} color={fieldTheme.color.amber} />
      <View style={styles.connectionCopy}>
        <Text style={styles.connectionTitle}>{copy.batterySleepTitle}</Text>
        <Text style={styles.connectionBody}>{copy.batterySleepBody}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={onFix} style={styles.actionButton}>
        <Text style={styles.actionButtonText}>{copy.batterySleepAction}</Text>
      </Pressable>
    </View>
  )
}

function ConnectionBanner({
  mode,
  copy,
}: {
  mode: RouteBannerMode
  copy: (typeof ROUTE_COPY)[RouteLanguage]
}) {
  if (!mode) return null
  const slowOnly = mode === "slow-retained"
  const cached = mode === "cached"
  return (
    <View
      style={[styles.connectionBanner, slowOnly && styles.connectionBannerSlow]}
      accessibilityLiveRegion="polite"
    >
      <Icon
        name={slowOnly ? "speedometer-outline" : "cloud-offline-outline"}
        size={22}
        color={slowOnly ? fieldTheme.color.amber : fieldTheme.color.coral}
      />
      <View style={styles.connectionCopy}>
        <Text style={styles.connectionTitle}>
          {slowOnly ? copy.slowTitle : cached ? copy.offlineTitle : copy.retainedTitle}
        </Text>
        <Text style={styles.connectionBody}>
          {slowOnly ? copy.slowBody : cached ? copy.offlineBody : copy.retainedBody}
        </Text>
      </View>
    </View>
  )
}

function RouteSummary({
  route,
  done,
  total,
  remaining,
  language,
  copy,
}: {
  route: Route
  done: number
  total: number
  remaining: number
  language: string
  copy: (typeof ROUTE_COPY)[RouteLanguage]
}) {
  const completion = total > 0 ? Math.round((done / total) * 100) : 0
  return (
    <View style={styles.summary}>
      <View style={styles.summaryHeading}>
        <View style={styles.summaryIcon}>
          <Icon name="git-branch-outline" size={22} color={fieldTheme.color.primaryStrong} />
        </View>
        <View style={styles.summaryCopy}>
          <Text style={styles.summaryEyebrow}>{copy.plannedRoute}</Text>
          <Text style={styles.summaryTitle} numberOfLines={1}>{route.name || copy.title}</Text>
          <Text style={styles.summaryDate}>
            {new Date(route.date).toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" })}
          </Text>
          <Text style={styles.summaryBody}>{copy.plannedRouteBody}</Text>
        </View>
        <View style={styles.remainingPill}>
          <Text style={styles.remainingText}>{renderTemplate(copy.remaining, { count: remaining })}</Text>
        </View>
      </View>
      <View style={styles.progressHeader}>
        <Text style={styles.progressText}>{renderTemplate(copy.progress, { done, total })}</Text>
        <Text style={styles.progressPercent}>{completion}%</Text>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${completion}%` }]} />
      </View>
    </View>
  )
}

/**
 * What stands above the clients on a phone: the route, its date, how far it
 * has got. Three lines instead of a stepper and two cards.
 *
 * 7 October 2026, owner's phone: the clients of the route were on the screen,
 * but under five numbered steps, a summary card and a «start the workday»
 * card — a full screen of scrolling before the first name. Asked three times
 * for «the path by clients», he was looking at a page that did not show one.
 */
function RoutePathHead({
  route,
  done,
  total,
  language,
  copy,
  plansOwn,
}: {
  route: Route
  done: number
  total: number
  language: string
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  /** «Marşrut qur» is his: only then the film about it. */
  plansOwn: boolean
}) {
  // The bar above already says «Bugünkü marşrut»; said again here it was the
  // same words twice on one screen (owner's phone, build 396). A route with a
  // name of its own keeps it; otherwise the line is the day.
  const ownName = route.name && route.name !== copy.title ? route.name : null
  const day = new Date(route.date)
  return (
    <View style={styles.pathHead}>
      <View style={styles.pathHeadRow}>
        <Text style={styles.pathHeadTitle} numberOfLines={1}>
          {ownName ?? day.toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" })}
        </Text>
        {ownName ? (
          <Text style={styles.pathHeadDate}>
            {day.toLocaleDateString(language, { day: "numeric", month: "long" })}
          </Text>
        ) : null}
        {plansOwn ? <HowToButton film="plan" /> : null}
      </View>
      {/* The bar that stood here is the day line itself now: the stops below
          fill in green as they are visited. The count stays in words. */}
      <Text style={styles.pathHeadCount} accessibilityLabel={renderTemplate(copy.progress, { done, total })}>
        {renderTemplate(copy.pathProgress, { done, total })}
      </Text>
    </View>
  )
}

/**
 * The one thing to do next, kept at the bottom of a phone screen so the list
 * of clients can have the top. The full panel — navigation, check-in, photos,
 * signature — is the sheet this opens, as a tap on a client always did.
 */
function RouteDock({
  caption,
  action,
  secondary,
}: {
  caption: string | null
  action: { label: string; icon: string; onPress: () => void; disabled?: boolean } | null
  secondary: React.ReactNode
}) {
  return (
    <View style={styles.dock} testID="route-dock">
      {caption ? <Text style={styles.dockCaption} numberOfLines={1}>{caption}</Text> : null}
      {action || secondary ? (
        <View style={styles.dockRow}>
          {action ? (
            <View style={styles.dockPrimary}>
              <ActionButton label={action.label} icon={action.icon} onPress={action.onPress} disabled={action.disabled} />
            </View>
          ) : null}
          {secondary}
        </View>
      ) : null}
    </View>
  )
}

function StopRow({
  point,
  index,
  selected,
  recommended,
  onPress,
  language,
  copy,
  first = false,
  last = false,
  roadAbove = false,
  roadBelow = false,
  visiting = false,
  nearest = false,
  visitFacts,
  flushTop = false,
  jointWith = null,
  clinicHeader = null,
}: {
  point: RoutePoint
  index: number
  /** Above the first doctor of a clinic visited in one arrival (Zeytun 2026-11-13). */
  clinicHeader?: string | null
  /** The manager(s) planning to visit this stop with the agent (2026-10-30). */
  jointWith?: string | null
  selected: boolean
  recommended: boolean
  /** The agent's open visit is at this stop. */
  visiting?: boolean
  /** Of the stops still ahead, this one is the closest to the agent. */
  nearest?: boolean
  /** The open visit's minutes and photos, shown on its stop. */
  visitFacts?: { minutes: number; photos: number }
  flushTop?: boolean
  onPress: () => void
  language: string
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  /** The road: a filled segment means the stop on that side is behind the agent. */
  first?: boolean
  last?: boolean
  roadAbove?: boolean
  roadBelow?: boolean
}) {
  const status = pointStatus(point, copy, visiting ? point.id : null)
  const who = routeStopWho(point)
  const done = point.status === "VISITED" && !visiting
  const row = (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${renderTemplate(copy.stopNumber, { number: index + 1 })}. ${who.name}. ${status.label}`}
      style={({ pressed }) => [styles.stopRow, pressed && styles.stopRowPressed]}
    >
      {/*
        The stops are a road, not a list: the line above a stop is filled once
        the agent is past it, so the route colours in from top to bottom as
        the day goes. Since 2026-10-18 (owner-approved mockup) it is the day
        line: a stop behind the agent is a filled green stop, the one he is at
        is ringed amber, the next one green, the rest hollow.
      */}
      <View style={[styles.stopRail, styles.stopRailWidth]}>
        <View style={[styles.stopRailLine, first && styles.stopRailLineHidden, roadAbove && styles.stopRailLineDone]} />
        <DayLineStation state={dayStopState(point.status, visiting, recommended)} />
        <View style={[styles.stopRailLine, last && styles.stopRailLineHidden, roadBelow && styles.stopRailLineDone]} />
      </View>
      {/* A stop still ahead is a white card on the line; a stop behind the
          agent is a quiet line of text, so the eye goes to what is left. */}
      <View style={[styles.stopCard, done && styles.stopCardDone, Boolean(jointWith) && !done && styles.stopCardJoint, selected && styles.stopRowSelected, visiting && styles.stopRowVisiting, flushTop && styles.flushTop]}>
        <View style={styles.stopCopy}>
          <View style={styles.stopTitleRow}>
            <Text style={[styles.stopName, done && styles.stopNameDone, visiting && styles.stopNameVisiting]} numberOfLines={2}>
              {who.name}
            </Text>
            {point.distanceMeters != null && point.status !== "VISITED" ? (
              <Text style={[styles.stopDistance, { color: distanceColor(point.distanceMeters, pointCheckInRadius(point)) }]}>
                {formatDistance(point.distanceMeters)}
              </Text>
            ) : null}
          </View>
          {who.place ? <Text style={styles.stopAddress} numberOfLines={2}>{who.place}</Text> : null}
          {/* What was written here last time (Zeytun 2026-11-13), folded to a
              line; a stop behind the agent needs no reminder. */}
          {done ? null : <PreviousNoteStrip note={point.previousNote} testID={`route-previous-note-${point.id}`} />}
          {jointWith ? (
            <View style={styles.jointMark} testID={`route-joint-mark-${point.id}`}>
              <Icon name="people" size={15} color={fieldTheme.color.violet} />
              <Text style={styles.jointMarkText} numberOfLines={1}>{i18next.t("jointVisit.routeMark", { name: jointWith })}</Text>
            </View>
          ) : null}
          {/* Where this client stands today, in words and in colour: visited
              (with the time), visit in progress, or still planned. */}
          <View style={styles.stopMeta}>
            <View style={styles.stopStatus}>
              <Icon name={status.icon} size={14} color={status.color} />
              <Text style={[styles.stopStatusText, { color: status.color }]}>
                {point.visitedAt
                  ? `${status.label} · ${new Date(point.visitedAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}`
                  : status.label}
              </Text>
            </View>
            {nearest && point.status !== "VISITED" ? (
              <View style={styles.nearestBadge}>
                <Text style={styles.nearestBadgeText}>{copy.nearest}</Text>
              </View>
            ) : null}
            {point.distanceMeters == null && !hasUsableCoordinates(point.customer) && point.status !== "VISITED" ? (
              <View style={styles.metaItem}>
                <Icon name="help-circle-outline" size={15} color={fieldTheme.color.inkMuted} />
                <Text style={styles.metaText}>{i18next.t("route.noCoordinates")}</Text>
              </View>
            ) : null}
          </View>
          {visiting && visitFacts ? (
            <View style={styles.stopVisitFacts}>
              <View style={styles.metaItem}>
                <Icon name="time-outline" size={16} color={fieldTheme.color.blue} />
                <Text style={styles.stopVisitFactText}>{renderTemplate(copy.visitMinutesShort, { minutes: visitFacts.minutes })}</Text>
              </View>
              <View style={styles.metaItem}>
                <Icon name="camera-outline" size={16} color={fieldTheme.color.violet} />
                <Text style={styles.stopVisitFactText}>{renderTemplate(copy.photos, { count: visitFacts.photos })}</Text>
              </View>
            </View>
          ) : null}
        </View>
        {done ? null : <Icon name="chevron-forward" size={20} color={selected || visiting ? fieldTheme.color.primary : fieldTheme.color.inkMuted} />}
      </View>
      {/* The first-run guide shows how a visit goes on the first client of the day. */}
      {first ? <GuideSpot id="route.first" /> : null}
    </Pressable>
  )
  if (!clinicHeader) return row
  return (
    <View>
      <View style={styles.clinicHeader} testID={`route-clinic-group-${point.id}`}>
        <Icon name="business-outline" size={15} color={fieldTheme.color.primaryStrong} />
        <Text style={styles.clinicHeaderText} numberOfLines={1}>{clinicHeader}</Text>
      </View>
      {row}
    </View>
  )
}

/** «Planı dəyiş» next to the stop list of today's own published route. */
function ChangePlanButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      testID="route-change-plan"
      style={({ pressed }) => [styles.changePlanButton, pressed && styles.pressed]}
    >
      <Icon name="create-outline" size={17} color={fieldTheme.color.primaryStrong} />
      <Text style={styles.changePlanText}>{label}</Text>
    </Pressable>
  )
}

function PointActionPanel({
  point,
  nextPoint,
  activeVisit,
  staleSinceLabel,
  navigationStarted,
  photoCount,
  elapsedMin,
  mutating,
  copy,
  onNavigate,
  onCheckIn,
  onPhoto,
  workspace,
  planogram = null,
  merch = null,
  order = null,
  onOpenPresentations,
  onOpenTasks,
  onCheckOut,
  signature,
  onSignature,
  flushTop = false,
  jointWith = null,
  clinicNext = null,
  onNotMet,
}: {
  point: RoutePoint | null
  nextPoint: RoutePoint | null
  /** The agent is in this clinic already: the next doctor needs no drive. */
  clinicNext?: { clinicName: string; doctorsLeft: number } | null
  onNotMet?: (point: RoutePoint) => void
  activeVisit: OptimisticVisit | null
  /** The day an open visit was started, when that day is over — see stale-visit.ts. */
  staleSinceLabel: string | null
  navigationStarted: boolean
  photoCount: number
  elapsedMin: number
  mutating: boolean
  copy: (typeof ROUTE_COPY)[RouteLanguage]
  onNavigate: (point: RoutePoint) => void
  onCheckIn: (point: RoutePoint) => void
  onPhoto: () => void
  workspace: VisitWorkspace | null
  /** The shelves of this store, when the office has published any for it. */
  planogram?: { label: string; detail: string; done: boolean; onPress: () => void } | null
  merch?: { label: string; detail: string; done: boolean; onPress: () => void } | null
  order?: { label: string; detail: string; done: boolean; onPress: () => void } | null
  onOpenPresentations: () => void
  onOpenTasks: () => void
  onCheckOut: () => void
  signature: { visible: boolean; required: boolean; signed: boolean }
  onSignature: () => void
  flushTop?: boolean
  /** The managers going to this stop with him, when it is a planned joint visit. */
  jointWith?: string | null
}) {
  if (activeVisit && staleSinceLabel) {
    // Not «visit in progress»: a visit left open on another day. Today's
    // photo went into such a visit on the owner's phone (2026-10-17); the
    // owner chose to show it with its date and let it only be closed.
    const who = routeStopWho(point && point.id === activeVisit.routePointId ? point : { customer: activeVisit.customer })
    return (
      <View style={[styles.actionPanel, styles.staleVisitPanel, flushTop && styles.flushTop]} testID="route-stale-visit" accessibilityLiveRegion="polite">
        <View style={styles.actionEyebrowRow}>
          <Icon name="alert-circle" size={18} color={fieldTheme.color.danger} />
          <Text style={[styles.actionEyebrow, styles.staleVisitEyebrow]}>{renderTemplate(copy.staleVisitTitle, { date: staleSinceLabel })}</Text>
        </View>
        <Text style={styles.actionTitle}>{who.name}</Text>
        {who.place ? <Text style={styles.actionAddress}>{who.place}</Text> : null}
        <Text style={styles.staleVisitBody}>{copy.staleVisitBody}</Text>
        {activeVisit.pendingCheckOut ? (
          <ActionButton label={copy.waitingForSync} icon="cloud-upload-outline" onPress={() => {}} disabled />
        ) : (
          <ActionButton
            label={mutating ? copy.finishingVisit : copy.closeStaleVisit}
            icon={mutating ? "hourglass-outline" : "checkmark-circle"}
            onPress={onCheckOut}
            disabled={mutating}
          />
        )}
      </View>
    )
  }

  if (activeVisit) {
    const pending = activeVisit.pendingCheckOut
    const required = workspace?.requirements.filter((requirement) => (
      requirement.mode === "REQUIRED"
      && requirement.actionKey !== "CHECKLIST"
      && requirement.actionKey !== "NEXT_ACTION"
    )) ?? []
    const requiredRemaining = required.filter((requirement) => !requirement.done && !requirement.waived)
    const presentationDone = Boolean(workspace?.presentationSessions.length) || required.find((requirement) => requirement.actionKey === "PRESENTATION")?.done === true
    const taskCount = workspace?.tasks.length ?? 0
    const taskDone = workspace?.tasks.filter((task) => task.status === "COMPLETED").length ?? 0
    const taskRequirements = required.filter((requirement) => !["PRESENTATION", "PHOTO", "SIGNATURE"].includes(requirement.actionKey))
    const taskRequirementsDone = taskRequirements.filter((requirement) => requirement.done || requirement.waived).length
    const taskStepTotal = taskCount + taskRequirements.length
    const taskStepDone = taskDone + taskRequirementsDone
    // The organization decides per action: required, optional or hidden
    // (site → Settings → visit action policies). Optional is still on screen;
    // only «hidden» takes an action away — and never one already done.
    const showPresentation = visitActionShown(workspace, "PRESENTATION") || presentationDone
    const showPhoto = visitActionShown(workspace, "PHOTO") || photoCount > 0
    const showSignature = signature.visible || signature.signed
    // The visit is to a doctor when its stop names one; the clinic is where.
    const who = routeStopWho(point && point.id === activeVisit.routePointId ? point : { customer: activeVisit.customer })
    return (
      <View style={[styles.actionPanel, flushTop && styles.flushTop]}>
        <View style={styles.actionEyebrowRow}>
          <View style={styles.liveDot} />
          <Text style={[styles.actionEyebrow, styles.actionEyebrowText]}>{copy.activeVisit}</Text>
          <HowToButton film="visit" />
        </View>
        <Text style={styles.actionTitle}>{who.name}</Text>
        {who.place ? <Text style={styles.actionAddress}>{who.place}</Text> : null}
        {point && point.id === activeVisit.routePointId ? (
          <PreviousNoteStrip note={point.previousNote} testID="route-visit-previous-note" />
        ) : null}
        <View style={styles.visitFacts}>
          <View style={styles.factPill}>
            <Icon name="time-outline" size={17} color={fieldTheme.color.primaryStrong} />
            <Text style={styles.factText}>{renderTemplate(copy.visitTimer, { minutes: elapsedMin })}</Text>
          </View>
          <View style={styles.factPill}>
            <Icon name="camera-outline" size={17} color={fieldTheme.color.primaryStrong} />
            <Text style={styles.factText}>{renderTemplate(copy.photos, { count: photoCount })}</Text>
          </View>
          {signature.visible && signature.signed ? (
            <View style={styles.factPill} testID="route-signature-taken">
              <Icon name="checkmark-done-outline" size={17} color={fieldTheme.color.primaryStrong} />
              <Text style={styles.factText}>{copy.signatureTaken}</Text>
            </View>
          ) : null}
        </View>
        {elapsedMin >= 25 ? (
          <View style={[styles.visitTimeNotice, elapsedMin >= 30 && styles.visitTimeNoticeOvertime]} accessibilityLiveRegion="polite">
            <Icon name={elapsedMin >= 30 ? "alert-circle" : "time-outline"} size={18} color={elapsedMin >= 30 ? fieldTheme.color.danger : fieldTheme.color.amber} />
            <Text style={[styles.visitTimeNoticeText, elapsedMin >= 30 && styles.visitTimeNoticeTextOvertime]}>
              {elapsedMin >= 30 ? copy.visitOvertime : copy.visitWarning}
            </Text>
          </View>
        ) : null}
        <Text style={styles.visitActionsTitle}>{copy.visitActions}</Text>
        {pending ? (
          <ActionButton label={copy.waitingForSync} icon="cloud-upload-outline" onPress={() => {}} disabled />
        ) : (
          <>
            {showPresentation ? (
              <VisitActionButton label={copy.presentations} icon="easel-outline" done={presentationDone} onPress={onOpenPresentations} />
            ) : null}
            {merch ? (
              <VisitActionButton label={merch.label} detail={merch.detail} icon="storefront-outline" tone={fieldTheme.color.primary} done={merch.done} onPress={merch.onPress} />
            ) : null}
            {planogram ? (
              <VisitActionButton label={planogram.label} detail={planogram.detail} icon="grid-outline" tone={fieldTheme.color.amber} done={planogram.done} onPress={planogram.onPress} />
            ) : null}
            {order ? (
              <VisitActionButton label={order.label} detail={order.detail} icon="cart-outline" tone={fieldTheme.color.coral} done={order.done} onPress={order.onPress} />
            ) : null}
            {/* Tasks are always here, and no tasks is said as a number: 0.
                The row used to appear only when the visit had tasks, and a
                visit without any looked as if the app could not do them
                (owner's phone, 7 October 2026). */}
            <VisitActionButton
              label={copy.visitTasks}
              detail={taskStepTotal > 0 ? `${taskStepDone} / ${taskStepTotal}` : "0"}
              icon="checkbox-outline"
              tone={fieldTheme.color.blue}
              done={taskStepTotal > 0 && taskStepDone === taskStepTotal}
              onPress={onOpenTasks}
            />
            {/* Stays a camera button however many photos there are: with a
                tick and «done» it read as a finished step, not as the way to
                add another photo. The number says how many are taken. */}
            {showPhoto ? (
              <VisitActionButton
                label={photoCount > 0 ? copy.takeAnotherPhoto : copy.takePhoto}
                detail={photoCount > 0 ? renderTemplate(copy.photos, { count: photoCount }) : undefined}
                icon="camera-outline"
                tone={fieldTheme.color.violet}
                onPress={onPhoto}
                disabled={mutating}
              />
            ) : null}
            {showSignature ? (
              <VisitActionButton
                label={signature.required ? copy.takeSignatureRequired : copy.takeSignature}
                detail={signature.signed ? copy.done : undefined}
                icon="create-outline"
                done={signature.signed}
                onPress={onSignature}
                disabled={mutating}
              />
            ) : null}
            {requiredRemaining.length > 0 ? (
              <Text style={styles.requiredRemaining}>{renderTemplate(copy.requiredRemaining, { count: requiredRemaining.length })}</Text>
            ) : null}
            <ActionButton
              label={mutating ? copy.finishingVisit : copy.finishVisit}
              icon={mutating ? "hourglass-outline" : "checkmark-circle"}
              onPress={onCheckOut}
              disabled={mutating || requiredRemaining.length > 0}
            />
          </>
        )}
      </View>
    )
  }

  if (!point) {
    return (
      <View style={styles.actionPanelEmpty}>
        <Icon name="hand-left-outline" size={30} color={fieldTheme.color.primary} />
        <Text style={styles.actionEmptyText}>{copy.chooseStop}</Text>
      </View>
    )
  }

  const visited = point.status === "VISITED"
  const skipped = point.status === "SKIPPED"
  const isRecommended = nextPoint?.id === point.id
  const who = routeStopWho(point)
  const hasDirections = Boolean(point.customer.address || hasUsableCoordinates(point.customer))
  // Inside the check-in circle the visit comes first; anywhere else the drive
  // does. «Yolu aç» stays after a trip to the map and back — it used to vanish,
  // leaving only «Gəldim — ziyarətə başla» to an agent still on the road
  // (owner, 2026-10-19).
  const nearby = point.distanceMeters != null && point.distanceMeters <= pointCheckInRadius(point)
  const directionsFirst = hasDirections && !nearby

  if (clinicNext && !visited && !skipped) {
    return (
      <View style={[styles.actionPanel, flushTop && styles.flushTop]} testID="route-clinic-next">
        <Text style={styles.actionEyebrow}>{renderTemplate(copy.clinicNextDoctor, { clinic: clinicNext.clinicName })}</Text>
        <Text style={styles.actionTitle}>{who.name}</Text>
        <Text style={styles.actionAddress}>{renderTemplate(copy.clinicDoctorsLeft, { count: clinicNext.doctorsLeft })}</Text>
        <ActionButton
          label={mutating ? copy.finishingVisit : copy.clinicStartDoctor}
          icon={mutating ? "hourglass-outline" : "log-in-outline"}
          onPress={() => onCheckIn(point)}
          disabled={mutating}
        />
        {onNotMet ? <ActionButton label={copy.clinicNotMet} icon="play-skip-forward-outline" onPress={() => onNotMet(point)} disabled={mutating} tone="secondary" /> : null}
      </View>
    )
  }

  return (
    <View style={[styles.actionPanel, flushTop && styles.flushTop]}>
      <Text style={styles.actionEyebrow}>{isRecommended ? copy.nextStop : copy.selectedStop}</Text>
      <Text style={styles.actionTitle}>{who.name}</Text>
      {who.place ? <Text style={styles.actionAddress}>{who.place}</Text> : null}
      {/* The card that sends him there says it too (live check 2026-10-30). */}
      {jointWith ? (
        <View style={styles.jointMark} testID={`route-panel-joint-mark-${point.id}`}>
          <Icon name="people" size={15} color={fieldTheme.color.violet} />
          <Text style={styles.jointMarkText} numberOfLines={1}>{i18next.t("jointVisit.routeMark", { name: jointWith })}</Text>
        </View>
      ) : null}
      {point.customer.address ? null : <Text style={styles.actionAddress}>{copy.noAddress}</Text>}
      <View style={styles.detailFacts}>
        <View style={styles.detailFact}>
          <Icon name="list-outline" size={18} color={fieldTheme.color.inkMuted} />
          <Text style={styles.detailFactText}>{renderTemplate(copy.stopNumber, { number: point.orderIndex + 1 })}</Text>
        </View>
        {point.distanceMeters != null ? (
          <View style={styles.detailFact}>
            <Icon name="navigate-outline" size={18} color={distanceColor(point.distanceMeters, pointCheckInRadius(point))} />
            <Text style={[styles.detailFactText, { color: distanceColor(point.distanceMeters, pointCheckInRadius(point)) }]}>
              {renderTemplate(copy.distanceAway, { distance: formatDistance(point.distanceMeters) })}
            </Text>
          </View>
        ) : !hasUsableCoordinates(point.customer) ? (
          <View style={styles.detailFact}>
            <Icon name="help-circle-outline" size={18} color={fieldTheme.color.inkMuted} />
            <Text style={styles.detailFactText}>{i18next.t("route.noCoordinates")}</Text>
          </View>
        ) : null}
      </View>
      {!isRecommended && nextPoint && !visited && !skipped ? (
        <View style={styles.recommendation}>
          <Icon name="information-circle-outline" size={19} color={fieldTheme.color.amber} />
          <Text style={styles.recommendationText}>{renderTemplate(copy.recommended, { name: routeStopWho(nextPoint).name })}</Text>
        </View>
      ) : null}
      {visited ? (
        <View style={styles.completedState}>
          <Icon name="checkmark-circle" size={27} color={fieldTheme.color.success} />
          <Text style={styles.completedStateText}>{copy.visited}</Text>
        </View>
      ) : skipped ? (
        <View style={styles.completedState}>
          <Icon name="remove-circle" size={27} color={fieldTheme.color.danger} />
          <Text style={styles.completedStateText}>{copy.skipped}</Text>
        </View>
      ) : directionsFirst ? (
        <>
          <ActionButton label={copy.openMaps} icon="navigate" onPress={() => onNavigate(point)} />
          <ActionButton label={navigationStarted ? copy.arrivedCheckIn : copy.alreadyHere} icon="location-outline" onPress={() => onCheckIn(point)} disabled={mutating} tone="secondary" />
        </>
      ) : (
        <>
          <ActionButton
            label={mutating ? copy.finishingVisit : copy.arrivedCheckIn}
            icon={mutating ? "hourglass-outline" : "log-in-outline"}
            onPress={() => onCheckIn(point)}
            disabled={mutating}
          />
          {hasDirections ? <ActionButton label={copy.openMaps} icon="navigate" onPress={() => onNavigate(point)} tone="secondary" /> : null}
        </>
      )}
    </View>
  )
}

export default function RouteScreen() {
  const colorScheme = useFieldColorScheme()
  const { t, i18n } = useTranslation()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const agent = useAuthStore((state) => state.agent)
  const activeWorkday = useWorkdayStore((state) => state.activeWorkday)
  const workdayHydrated = useWorkdayStore((state) => state.hydrated)
  const startWorkday = useWorkdayStore((state) => state.start)
  const currentWorkdayKey = workdayKey(agent?.organizationId, agent?.id)
  const currentWorkday = activeWorkday?.key === currentWorkdayKey ? activeWorkday : null
  const workdayPaused = currentWorkday?.syncState === "CONFIRMED" && currentWorkday.paused === true
  const workdayTransitionPending = currentWorkday?.syncState === "START_PENDING" || currentWorkday?.syncState === "FINISH_PENDING"
  const workdayActive = workdayHydrated && currentWorkday?.syncState === "CONFIRMED" && !workdayPaused
  const ownRoutePlanningPolicy = useBootstrapStore((state) => state.data?.policies.canPlanOwnRoutes === true)
  const timezone = useBootstrapStore((state) => state.data?.timezone)
  // This shortcut is for field agents only. Managers keep their existing
  // team-planning workspace, so they are never sent into a locked "my route"
  // screen by mistake.
  const canPlanOwnRoutes = String(agent?.role).toUpperCase() === "AGENT"
    && ownRoutePlanningPolicy
  const online = useSyncStatusStore((state) => state.online)
  const { width } = useWindowDimensions()
  const tabBarPadding = useTabBarPadding()
  const headerTop = useHeaderTop()
  const tablet = routeLayout(width) === "tablet"
  const touchTarget = tablet ? LAYOUT_TOUCH_TARGETS.expandedTablet : LAYOUT_TOUCH_TARGETS.compact
  // The chosen stop's card follows the page down on a tablet (tablet-pane-follow.ts).
  const pageScroll = useRef(new Animated.Value(0)).current
  const [paneSizes, setPaneSizes] = useState({ columnsTop: 0, listHeight: 0, paneHeight: 0, viewportHeight: 0 })
  const notePaneSize = useCallback((key: keyof typeof paneSizes, value: number) => {
    setPaneSizes((was) => (Math.abs(was[key] - value) < 1 ? was : { ...was, [key]: value }))
  }, [])
  const paneTranslate = useMemo(() => {
    const follow = paneFollow({ ...paneSizes, gap: fieldTheme.space.lg })
    return follow ? pageScroll.interpolate({ ...follow, extrapolate: "clamp" }) : 0
  }, [pageScroll, paneSizes])
  const onPageScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: pageScroll } } }], { useNativeDriver: true }),
    [pageScroll],
  )
  const copy = ROUTE_COPY[routeLanguage(i18n.language)]
  const [route, setRoute] = useState<Route | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [startingWorkday, setStartingWorkday] = useState(false)
  const [startingRoute, setStartingRoute] = useState(false)
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null)
  // Doctors the agent did not find in the clinic today: still unvisited (the
  // day closes them as missed), but not offered again as «next».
  const [notMetLocally, setNotMetLocally] = useState<ReadonlySet<string>>(() => new Set())
  const [phonePanelVisible, setPhonePanelVisible] = useState(false)
  const [navigationStartedFor, setNavigationStartedFor] = useState<string | null>(null)
  const [activeVisit, setActiveVisit] = useState<OptimisticVisit | null>(null)
  // Stops a manager plans to visit with this agent (2026-10-30), from the
  // last answer the phone kept: the mark shows offline too.
  const [jointPlans, setJointPlans] = useState<AgentJointPlan[]>([])
  const jointByStop = useMemo(() => jointManagersByStop(jointPlans), [jointPlans])
  useEffect(() => { cachedJointPlans().then(setJointPlans).catch(() => {}) }, [])
  const [activeWorkspace, setActiveWorkspace] = useState<VisitWorkspace | null>(null)
  const [elapsedMin, setElapsedMin] = useState(0)
  const [notesVisible, setNotesVisible] = useState(false)
  const [cameraVisible, setCameraVisible] = useState(false)
  // «Foto: N» and the photo-first main button read what the visit really has
  // (server + media outbox + uploads here), not a counter that a restart reset
  // to 0 — Galaxy S23, 2026-09-14: 3 photos on the server, «Foto: 0» shown.
  const { signature, photos } = useActiveVisitProgress(activeVisit)
  const shelves = useStorePlanograms(activeVisit)
  const merch = useVisitMerch(activeVisit)
  const visitOrder = useVisitOrder(activeVisit)
  const [routeOrigin, setRouteOrigin] = useState<RouteDataOrigin>("none")
  const [loadIssue, setLoadIssue] = useState<RouteLoadIssue>("none")
  // False until the first visit lookup settles, success or not: before that a
  // missing activeVisit means "not read yet", not "no visit open".
  const [activeVisitKnown, setActiveVisitKnown] = useState(false)
  // True only when the last route read that finished said today has no route.
  // A failed read with no saved copy leaves it false: the route is unknown
  // then, not absent, and the panel must not ask to start it.
  const [routeKnownAbsent, setRouteKnownAbsent] = useState(false)
  // Today's route exists on the server as a draft: saved, waiting for the
  // manager (routeAwaitsApproval). Set by the same read as routeKnownAbsent.
  const [awaitingApproval, setAwaitingApproval] = useState(false)
  // …and its stops in the agent's order, so the plan stays on the phone.
  const [awaitingStops, setAwaitingStops] = useState<AwaitingRouteStop[]>([])
  // Stops whose visit was checked out on this phone, until the server's route
  // says so too (withLocallyFinishedStops). Without them the stop just left
  // came back as «Növbəti nöqtə» for the length of the sync.
  const [finishedLocally, setFinishedLocally] = useState<LocallyFinishedStops>({})

  const fetchActiveVisit = useCallback(async () => {
    try {
      const response = await api.getVisits({ limit: 10 })
      if (response.success) {
        const visits = response.data?.visits || response.data || []
        const list = Array.isArray(visits) ? visits : []
        const active = list.find((visit: any) => visit.status === "CHECKED_IN") || null
        const reconciled = await reconcileOptimisticVisit(
          active ? { ...active, status: "CHECKED_IN", pendingCheckOut: false } : null,
        )
        setActiveVisit(reconciled)
        // A visit the server refused does not finish its stop after all, and
        // a check-out it refused leaves the visit open again.
        const refused = new Set((await conflictOutboxOperations())
          .filter((operation) => operation.entity === "visits" && typeof operation.data?.id === "string")
          .map((operation) => operation.data.id as string))
        setFinishedLocally((current) => withoutRefusedVisits(current, refused, reconciled && !reconciled.pendingCheckOut ? reconciled.id : null))
      }
    } catch {
      // Keep the local visit visible when a refresh fails in weak coverage.
      try {
        const optimistic = await readOptimisticVisit()
        if (optimistic) setActiveVisit(optimistic)
      } catch {}
    }
  }, [])

  const fetchActiveWorkspace = useCallback(async (visitId?: string) => {
    if (!visitId) {
      setActiveWorkspace(null)
      return
    }
    try {
      const response = await api.getVisitWorkspace(visitId)
      if (response.success && response.data?.visit) setActiveWorkspace(toVisitWorkspace(response.data.visit))
    } catch {
      // The active visit card remains usable offline; the server will still
      // enforce any required evidence when checkout is attempted.
    }
  }, [])

  useEffect(() => {
    setActiveWorkspace(null)
    void fetchActiveWorkspace(activeVisit?.id)
  }, [activeVisit?.id, fetchActiveWorkspace])

  // Local reminders for a visit that has run long. Keyed on the visit itself,
  // so a check-in, a reconnect and a cold start all end with the same two
  // alarms, and closing the visit takes them away. The phone knows when the
  // visit started — none of this needs the server or a push service.
  /**
   * Letting the app keep working while the phone rests.
   *
   * Android suspends a stationary app's network, and the day's route stops
   * being recorded until something wakes it. The outbox keeps those
   * coordinates, so nothing is lost — they simply arrive up to half an hour
   * late, which is enough to make the live map say an agent has stopped.
   *
   * The owner removed the card that explained this: an agent does not need a
   * lecture about Doze. The app asks on the first screen and when the workday
   * starts, at most once a day until it is granted (battery-sleep-prompt.ts).
   *
   * Google Play allows the system's one-tap «allow?» only to messengers,
   * security apps and the like; the owner chose the phone's battery settings
   * instead (2026-10-18). Sending the agent into a settings list unasked would
   * look like the app misbehaving, so the app's own sheet says why first.
   */
  const [batteryExempt, setBatteryExempt] = useState(true)

  const refreshBatteryExempt = useCallback(async () => {
    const exempt = await batterySleepExempt().catch(() => true)
    setBatteryExempt(exempt)
    return exempt
  }, [])

  const askBatteryExemptionOnce = useCallback(async (workdayActive: boolean) => {
    const [exempt, lastAskedAt] = await Promise.all([refreshBatteryExempt(), lastBatteryPromptAt()])
    if (!shouldAskBatterySleepExemption({ exempt, workdayActive, lastAskedAt, now: Date.now() })) return
    await rememberBatteryPrompt()
    const open = await ask({
      title: copy.batterySleepTitle,
      message: copy.batterySleepBody,
      tone: "warning",
      buttons: [
        { text: copy.batterySleepLater, value: false, style: "cancel" },
        { text: copy.batterySleepAction, value: true },
      ],
      dismissValue: false,
    })
    if (open) await openBatterySleepSettings()
    await refreshBatteryExempt()
  }, [copy, refreshBatteryExempt])

  // The agent comes back from the battery settings on their own; the line
  // goes away once the phone says the app may stay awake.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshBatteryExempt()
    })
    return () => subscription.remove()
  }, [refreshBatteryExempt])

  // Setting the phone up happens once, on the first screen the agent sees.
  useEffect(() => {
    void askBatteryExemptionOnce(false)
  }, [askBatteryExemptionOnce])

  const remindedVisitId = useRef<string | null>(null)
  useEffect(() => {
    const visitId = activeVisit?.id ?? null
    const previous = remindedVisitId.current
    if (previous && previous !== visitId) void cancelVisitOverrunReminders(previous)
    remindedVisitId.current = visitId
    if (!activeVisit) return
    void ensureReminderChannel(copy.reminderChannel, copy.reminderChannelHint)
    // Asked at check-in, where the agent has just seen what the reminder is
    // about, instead of at app start where such dialogs are dismissed.
    if (!previous) void requestNotificationPermission()
    void scheduleVisitOverrunReminders({
      visitId: activeVisit.id,
      checkInAt: activeVisit.checkInAt,
      language: i18n.language,
    })
  }, [activeVisit, copy.reminderChannel, copy.reminderChannelHint, i18n.language])

  useEffect(() => {
    if (!activeVisit) {
      setElapsedMin(0)
      return
    }
    const update = () => {
      const difference = Date.now() - new Date(activeVisit.checkInAt).getTime()
      setElapsedMin(Math.floor(difference / 60000))
    }
    update()
    const interval = setInterval(update, 30000)
    return () => clearInterval(interval)
  }, [activeVisit])

  const fetchRoute = useCallback(async (signal?: AbortSignal) => {
    setLoadIssue("none")
    const today = localRouteDateKey()
    try {
      let response = await api.getRoutes(today, signal)
      if (!response.success || !response.data?.routes?.length) response = await api.getRoutes(undefined, signal)
      if (!response.success) throw new Error(response.error || "ROUTE_LOAD_FAILED")
      if (response.success && response.data?.routes?.length > 0) {
        // Today's finished route stays on screen as finished: dropping it
        // made the tab say «no route today» right after the last visit.
        const statusRank: Record<string, number> = { IN_PROGRESS: 2, PLANNED: 1, COMPLETED: 0 }
        const activeForToday = response.data.routes
          .filter((candidate: any) => routeDateKey(candidate.date) === today && candidate.status in statusRank)
          .sort((left: any, right: any) => statusRank[right.status] - statusRank[left.status])
        const routeData = activeForToday[0]
        if (!routeData) {
          setRoute(null)
          setRouteOrigin("none")
          setRouteKnownAbsent(true)
          setAwaitingApproval(routeAwaitsApproval(response.data.routes, today))
          setAwaitingStops(awaitingRouteStops(response.data.routes, today))
          return
        }
        setAwaitingApproval(false)
        setAwaitingStops([])
        if (routeData.id) {
          const coordsRequest = new Promise<{ latitude: number; longitude: number } | null>((resolve) => {
            Geolocation.getCurrentPosition(
              (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
              () => resolve(null),
              { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
            )
          })
          // Galaxy S23, 2026-09-15: after «Planı dəyiş» the tab kept showing
          // the removed stop for the whole GPS wait (up to 8 s before the
          // workday). Stops come first; distances follow when a fix arrives.
          let coords = await Promise.race([
            coordsRequest,
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ROUTE_STOPS_BEFORE_GPS_MS)),
          ])
          if (coords === undefined) {
            const quick = await api.getRoute(routeData.id, undefined, signal)
            if (quick.success && quick.data) {
              setRoute(sanitizeRouteDistances(quick.data))
              setRouteOrigin("live")
              setRouteKnownAbsent(false)
              setLoading(false)
              setRefreshing(false)
            }
            if (quick.success && quick.data) {
              // Fresh stops are on screen: a failed distance read must not put
              // the saved offline copy (with the removed stop) back.
              const fix = await coordsRequest
              if (!fix) return
              try {
                const detailed = await api.getRoute(routeData.id, fix, signal)
                if (detailed.success && detailed.data) setRoute(sanitizeRouteDistances(detailed.data))
              } catch {}
              return
            }
            coords = await coordsRequest
          }
          const detail = await api.getRoute(routeData.id, coords ?? undefined, signal)
          if (detail.success && detail.data) {
            setRoute(sanitizeRouteDistances(detail.data))
            setRouteOrigin("live")
            setRouteKnownAbsent(false)
            return
          }
        }
        setRoute(routeData)
        setRouteOrigin("live")
        setRouteKnownAbsent(false)
      } else {
        setRoute(null)
        setRouteOrigin("none")
        setRouteKnownAbsent(true)
        setAwaitingApproval(false)
        setAwaitingStops([])
      }
    } catch (error: any) {
      if (error.message === "ABORTED" || error.message === "SESSION_EXPIRED") return
      setRouteKnownAbsent(false)
      const authAgent = useAuthStore.getState().agent
      if (authAgent) {
        try {
          const cached = await readOfflineRoute(authAgent.organizationId, authAgent.id)
          if (cached && routeDateKey(cached.date) === today) {
            setRoute(cached)
            setRouteOrigin("cache")
          }
        } catch {}
      }
      if (error.message === "REQUEST_TIMEOUT") {
        setLoadIssue("timeout")
      } else {
        setLoadIssue("offline")
        console.warn("Failed to fetch route:", error.message)
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useAutoRefresh(
    useCallback(() => {
      fetchRoute()
      fetchActiveVisit().catch(() => {}).then(() => setActiveVisitKnown(true))
      fetchActiveWorkspace(activeVisit?.id).catch(() => {})
      // Who is in the field with this agent, kept for an offline check-in (joint visit).
      refreshJointManagers(() => api.getJointVisitManagers())
        .then(() => cachedJointPlans())
        .then(setJointPlans)
        .catch(() => {})
    }, [activeVisit?.id, fetchRoute, fetchActiveVisit, fetchActiveWorkspace]),
  )

  // The action panel waits for the workday store (see routeActionPanelState).
  // AndroidApp hydrates it at start-up, but the App.tsx entry (AppNavigator)
  // does not; hydrate() is a no-op once done, so asking here keeps the wait finite
  // on every entry instead of trusting that someone else already asked.
  useEffect(() => {
    if (!workdayHydrated) useWorkdayStore.getState().hydrate().catch(() => {})
  }, [workdayHydrated])

  const sortedPoints = useMemo(
    () => route?.points
      ? withLocallyFinishedStops(
          [...route.points].sort((left, right) => left.orderIndex - right.orderIndex),
          finishedLocally,
          activeVisit,
        )
      : [],
    [route?.points, finishedLocally, activeVisit],
  )
  // Every stop, the one being visited included (routeStopState): the list is
  // the agent's whole day in order, not «what is left besides this visit».
  const displayedPoints = sortedPoints
  // A visit whose check-out only waits to sync is over: its stop reads done.
  const visitingPointId = activeVisit && !activeVisit.pendingCheckOut ? activeVisit.routePointId ?? null : null
  const nearestPointId = useMemo(
    () => nearestPendingStopId(sortedPoints, visitingPointId),
    [sortedPoints, visitingPointId],
  )
  const totalPoints = sortedPoints.length > 0 ? sortedPoints.length : route?.totalPoints ?? 0
  const visitedPoints = sortedPoints.length > 0
    ? sortedPoints.filter((point) => point.status === "VISITED").length
    : route?.visitedPoints ?? 0
  const remaining = Math.max(totalPoints - visitedPoints, 0)
  const nextPoint = sortedPoints.find((point) => point.status === "PENDING" && !notMetLocally.has(point.id)) ?? null
  // The clinic chain reads a doctor left as «not found» as no longer next.
  const chainPoints = useMemo(
    () => sortedPoints.map((point) => (notMetLocally.has(point.id) ? { ...point, status: "NOT_MET" } : point)),
    [sortedPoints, notMetLocally],
  )
  const activeRoutePoint = activeVisit?.routePointId
    ? sortedPoints.find((point) => point.id === activeVisit.routePointId) ?? null
    : null
  const selectedPoint = selectedPointId
    ? sortedPoints.find((point) => point.id === selectedPointId) ?? null
    : null
  const focusPoint = activeRoutePoint ?? selectedPoint ?? nextPoint ?? sortedPoints[0] ?? null
  // Doctors of one clinic in a row: one group, one arrival (Zeytun 2026-11-13, «А: подряд»).
  const clinicGroupByStop = useMemo(() => clinicGroups(sortedPoints), [sortedPoints])
  const clinicHeaderFor = (point: RoutePoint) => {
    const group = clinicGroupByStop.get(point.id)
    return group && group.pointIds[0] === point.id
      ? renderTemplate(copy.clinicGroup, { clinic: group.clinicName, count: group.pointIds.length })
      : null
  }
  const clinicNext = activeVisit || !focusPoint || notMetLocally.has(focusPoint.id) ? null : clinicFollowUp(chainPoints, focusPoint)
  // A fix is kept warm while «Начать визит» or the open visit's buttons are
  // on screen, so the press does not wait for the satellites (owner,
  // 2026-11-13: «начать визит и закончить — секунд 6»).
  const screenFocused = useIsFocused()
  useWarmVisitPosition(screenFocused && (Boolean(activeVisit) || focusPoint?.status === "PENDING"))
  const activeVisitWho = routeStopWho(activeRoutePoint ?? { customer: activeVisit?.customer })
  const staleSinceDay = visitOpenSinceEarlierDay(activeVisit?.checkInAt, new Date(), timezone)
  const staleSinceLabel = staleSinceDay
    ? formatLocalizedDate(staleVisitDayDate(staleSinceDay), i18n.language, { day: "numeric", month: "long" })
    : null
  const currentStep = remaining === 0 && totalPoints > 0
    ? 5
    : activeVisit
      ? activeVisit.pendingCheckOut ? 5 : 4
      : focusPoint && navigationStartedFor === focusPoint.id
        ? 3
        : focusPoint
          ? 2
          : 1
  const presentation = routeScreenPresentation({
    loading,
    hasRoute: Boolean(route),
    routeOrigin,
    issue: loadIssue,
    awaitingApproval,
  })

  useEffect(() => {
    if (selectedPointId && !sortedPoints.some((point) => point.id === selectedPointId)) setSelectedPointId(null)
  }, [selectedPointId, sortedPoints])

  const refresh = () => {
    setRefreshing(true)
    fetchRoute()
    fetchActiveVisit()
    fetchActiveWorkspace(activeVisit?.id)
  }

  const handlePointPress = (point: RoutePoint) => {
    setSelectedPointId(point.id)
    if (!tablet) setPhonePanelVisible(true)
  }

  const handlePhotoTaken = async (path: string) => {
    if (!activeVisit) return
    const shot = photoIdentity()
    let uploadCoords: { latitude: number; longitude: number } | null = null
    try {
      let coords: { latitude: number; longitude: number } | null = null
      try {
        coords = await readVisitPosition(10000)
      } catch {}
      uploadCoords = coords
      await api.uploadPhoto({
        filePath: path,
        visitId: activeVisit.id,
        category: "VISIT",
        ...shot,
        latitude: coords?.latitude,
        longitude: coords?.longitude,
      })
      photos.recordUpload(activeVisit.id)
    } catch (error: any) {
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

  const handleNavigate = (point: RoutePoint) => {
    // «Yolu aç» builds the drive from where the phone is to the client
    // (lib/directions.ts). The pin first — the test the check-in uses, so a 0,0
    // pair is not a destination — and point.customer.address only without one:
    // a search for the address text found nothing and showed the agent's own
    // position instead of a route (owner, 2026-10-19).
    const pin = hasUsableCoordinates(point.customer) ? point.customer : null
    const url = directionsUrl({
      latitude: pin?.latitude,
      longitude: pin?.longitude,
      address: point.customer.address,
    })
    if (!url) return
    setNavigationStartedFor(point.id)
    Linking.openURL(url).catch(() => {
      setNavigationStartedFor(null)
      notify({ tone: "error", title: t("common.error"), message: copy.noAddress })
    })
  }

  const handleStartWorkday = async () => {
    if (startingWorkday || !workdayHydrated || workdayActive || workdayPaused || workdayTransitionPending) return
    setStartingWorkday(true)
    try {
      await startWorkday(currentWorkdayKey)
      await refreshRouteFieldSession()
      await fetchRoute()
      // Asked here and nowhere else: the agent has just said "I am working".
      await askBatteryExemptionOnce(true).catch(() => {})
    } catch {
      notify({ tone: "error", title: t("common.error"), message: copy.workdayStartFailed })
    } finally {
      setStartingWorkday(false)
    }
  }

  // Owner, 2026-09-15: a published route could not be changed at all. Only a
  // live read counts: a cached copy may hold a version the server moved past.
  const changePlanAvailability = route && routeOrigin === "live"
    ? publishedRouteEditAvailability({
        role: agent?.role,
        canPlanOwnRoutes: ownRoutePlanningPolicy,
        agentId: agent?.id,
        routeAgentId: route.agentId,
        status: route.status,
        version: route.version,
        online,
      })
    : "unavailable"
  const openChangePlan = () => {
    if (!route) return
    if (changePlanAvailability === "offline") {
      notify({ tone: "warning", title: t("managerShell.planEditProblemTitle"), message: t("managerShell.planEditOffline") })
      return
    }
    if (changePlanAvailability !== "available") return
    const date = routeDateKey(route.date)
    navigation.navigate("PlanningBuilder", {
      ...(date ? { initialDate: date } : {}),
      initialHorizon: 1,
      editPublished: true,
    })
  }
  const changePlanAction = changePlanAvailability !== "unavailable"
    ? <ChangePlanButton label={t("managerShell.planChangePublished")} onPress={openChangePlan} />
    : null

  const handleStartRoute = async () => {
    if (
      startingRoute ||
      !workdayActive ||
      !route ||
      route.status !== "PLANNED" ||
      routeOrigin !== "live" ||
      typeof route.version !== "number" ||
      !Number.isInteger(route.version) ||
      route.version < 1
    ) return

    setStartingRoute(true)
    try {
      await submitRouteCommand({
        command: "START",
        routeId: route.id,
        payload: { expectedVersion: route.version },
      }, (request) => api.executeRouteCommand(request))
      await fetchRoute()
    } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code
      if (code === "MOBILE_ROUTE_COMMAND_QUEUED") {
        // A parked command is not proof of a dead connection: a server error
        // parks it too. On an online tablet the app said "no connection" while
        // production rejected every START with a database error (2026-09-14).
        if (useSyncStatusStore.getState().online === false) {
          notify({ tone: "success", title: copy.routeStartQueuedTitle, message: copy.routeStartQueuedBody })
        } else {
          notify({ tone: "warning", title: copy.routeStartDeferredTitle, message: copy.routeStartDeferredBody })
        }
      } else if (code === "MTM_ROUTE_WORKDAY_REQUIRED") {
        notify({ tone: "warning", title: copy.workdayRequiredTitle, message: copy.workdayRequiredBody })
      } else {
        notify({ tone: "error", title: t("common.error"), message: copy.routeStartFailed })
      }
      await fetchRoute()
    } finally {
      setStartingRoute(false)
    }
  }

  const handleCheckIn = async (point: RoutePoint) => {
    if (mutating) return
    // «Клиент здесь», while the request waits: the place this agent reported
    // for this customer. From there the server lets him in (and marks the
    // visit for a manager); the app must not stop him first.
    const waitingFix = waitingLocationFixFor(point.customer.id)
    if (!hasUsableCoordinates(point.customer) && !waitingFix) {
      // Owner decision 2 (audit 2026-09-05): no coordinates, no check-in. The
      // server would answer NO_COORDINATES; say it here, before GPS.
      // Standing at the door, the agent can say where the customer is himself, as
      // the visit screen lets him (Zeytun 2026-12-29: «Artıq buradayam» on a clinic
      // without a pin left only «Rəhbərə bildir», and the agent stood there). Once
      // the place is sent, the waiting fix above lets this check-in through.
      if (agentMay(useBootstrapStore.getState().data?.policies, "customerLocationRequest")) {
        const fix = await ask({
          title: t("route.noCoordinatesTitle"),
          message: t("visit.noCoordinatesFixBody", { name: point.customer.name }),
          tone: "warning",
          buttons: [
            { text: t("common.cancel"), value: false, style: "cancel" },
            { text: t("visit.customerIsHere"), value: true },
          ],
          dismissValue: false,
        })
        if (fix) {
          navigation.navigate("OrganizationLocationFix", {
            id: point.customer.id,
            name: point.customer.name,
          })
        }
        return
      }
      const report = await ask({
        title: t("route.noCoordinatesTitle"),
        message: t("route.noCoordinatesBody", { name: point.customer.name }),
        tone: "warning",
        buttons: [
          { text: t("common.cancel"), value: false, style: "cancel" },
          { text: t("visit.reportToManager"), value: true },
        ],
        dismissValue: false,
      })
      if (report) {
        Share.share({
          message: t("visit.reportToManagerMessage", {
            name: point.customer.name,
            address: point.customer.address || t("visit.noAddress"),
          }),
        }).catch(() => {})
      }
      return
    }
    setMutating(true)
    // Who is in the field with him is asked while the position is read, not after it.
    prefetchJointManagersForCheckIn()
    try {
      // The library no longer asks for location by itself (AndroidApp): the
      // check-in asks here, after the disclosure. Refused, the read below
      // fails and the agent is told location is unavailable.
      await ensureFieldLocation()
      let coords: { latitude: number; longitude: number } | null = null
      try {
        coords = await readVisitPosition(15000)
      } catch {
        const staleLimit = 120_000
        const cacheFresh = lastKnownPosition && Date.now() - lastKnownPosition.timestamp < staleLimit
        if (cacheFresh) {
          coords = { latitude: lastKnownPosition!.latitude, longitude: lastKnownPosition!.longitude }
        } else {
          // Held until answered, as before: check-in stays locked while the
          // sheet is open. The back button closes it the same way as «Retry».
          await ask({
            title: t("route.locationUnavailableTitle"),
            message: t("route.locationUnavailableBody"),
            tone: "error",
            buttons: [{ text: t("common.retry"), value: "retry" }],
            dismissValue: "closed",
          })
          setMutating(false)
          return
        }
      }

      // A doctor who works in two clinics (Zeytun, 2026-11-13): standing in
      // his other one, the agent says whether the doctor is here today. On
      // «yes» the visit is recorded there and judged by that clinic's pin; the
      // stop stays planned where it was.
      const fallbackRadius = checkInRadiusMeters(null, useBootstrapStore.getState().data?.policies)
      const otherClinic = point.contact?.id
        ? doctorOtherClinicHere({
            position: coords,
            stop: point.customer,
            stopRadiusMeters: pointCheckInRadius(point),
            otherClinics: parseDoctorOtherClinics(point.otherClinics),
            fallbackRadiusMeters: fallbackRadius,
          })
        : null
      let visitPlace: { customer: RoutePoint["customer"]; radius: number } | null = null
      if (otherClinic) {
        const doctorHere = await ask<boolean>({
          title: copy.doctorHereTitle.replace("{{doctor}}", checkInNoticeName(point)),
          message: renderTemplate(copy.doctorHereBody, { clinic: otherClinic.name, stop: point.customer.name }),
          tone: "info",
          buttons: [
            { text: copy.doctorHereNo, value: false, style: "cancel" },
            { text: copy.doctorHereYes, value: true },
          ],
          dismissValue: false,
        })
        if (doctorHere) {
          visitPlace = {
            customer: { id: otherClinic.id, name: otherClinic.name, address: otherClinic.address, latitude: otherClinic.latitude, longitude: otherClinic.longitude },
            radius: otherClinic.geofenceRadiusMeters ?? fallbackRadius,
          }
        }
      }
      const placeCustomer = visitPlace?.customer ?? point.customer
      const placeRadius = visitPlace?.radius ?? pointCheckInRadius(point)

      // 0°,0° or non-finite stored coordinates count as "no coordinates" (field audit 2026-09-05).
      // Standing at the place he reported, he is measured against it; anywhere else, against the pin as always.
      const leaning = !visitPlace && locationFixCoversCheckIn(waitingFix, coords, placeRadius)
      const customerCoordinates = leaning && waitingFix
        ? { latitude: waitingFix.latitude, longitude: waitingFix.longitude }
        : { latitude: placeCustomer.latitude, longitude: placeCustomer.longitude }
      const measuredDistance = coords && hasUsableCoordinates(customerCoordinates)
        ? Math.round(haversineDistance(
            coords.latitude,
            coords.longitude,
            customerCoordinates.latitude,
            customerCoordinates.longitude,
          ))
        : visitPlace ? null : point.distanceMeters
      let forceCheckIn = false
      if (coords && measuredDistance != null && measuredDistance > placeRadius) {
        const canOverride = api.canForceCheckIn
        // The organization may let its agents check in while not at the
        // client: the visit is recorded as outside the zone and a manager
        // reviews it. That is the organization's rule, not an override — the
        // check-in goes without `force`, which the server refuses to an agent.
        const outsideAllowed = !canOverride && agentMayCheckInOutsideZone(useBootstrapStore.getState().data?.policies)
        let proceed = false
        if (canOverride) {
          proceed = await ask({
            title: t("visit.tooFarTitle"),
            message: t("visit.tooFarBody", { distance: formatDistance(measuredDistance), name: placeCustomer.name, max: placeRadius }),
            tone: "warning",
            buttons: [
              { text: t("common.cancel"), value: false, style: "cancel" },
              { text: t("route.tryAnyway"), value: true },
            ],
            dismissValue: false,
          })
        } else if (outsideAllowed) {
          proceed = await ask({
            title: t("visit.tooFarTitle"),
            message: t("visit.outsideZoneAllowedBody", { distance: formatDistance(measuredDistance), name: placeCustomer.name, max: placeRadius }),
            tone: "warning",
            buttons: [
              { text: t("common.cancel"), value: false, style: "cancel" },
              { text: t("visit.checkInAnyway"), value: true },
            ],
            dismissValue: false,
          })
        } else {
          // Without the right to start out of zone the only way on is to get
          // there, so the answer offers the way, not just «OK». Either answer
          // ends this check-in.
          const pick = await ask<"ok" | "maps">({
            title: t("visit.tooFarTitle"),
            message: t("route.tooFarSupervisorBody", { distance: formatDistance(measuredDistance), name: placeCustomer.name, max: placeRadius }),
            tone: "warning",
            buttons: [
              { text: t("common.ok"), value: "ok", style: "cancel" },
              { text: copy.openMaps, value: "maps" },
            ],
            dismissValue: "ok",
          })
          if (pick === "maps") handleNavigate(point)
        }
        if (!proceed) {
          setMutating(false)
          return
        }
        forceCheckIn = canOverride
      }

      // Joint visit (owner, 2026-10-20): while a manager is in the field
      // with this agent, or planned this stop with him (2026-10-30), the
      // agent says whether he is on this visit.
      const joint = await askJointManagerForCheckIn(t, { routePointId: point.id, customerId: placeCustomer.id })
      if (!joint.proceed) {
        setMutating(false)
        return
      }

      const { visit } = await queueVisitCheckIn({
        customer: placeCustomer,
        latitude: coords?.latitude,
        longitude: coords?.longitude,
        force: forceCheckIn,
        routeId: route?.id,
        routePointId: point.id,
        // The server takes another clinic only for the stop's own doctor.
        ...(visitPlace && point.contact?.id ? { contactId: point.contact.id } : {}),
        jointManagerId: joint.jointManagerId,
      })
      setActiveVisit(visit)
      setPhonePanelVisible(false)
      setSelectedPointId(point.id)
      // The doctor when the stop names one: «Test E2E Klinika ziyarəti» was the
      // organization, not the person the agent came to see (2026-10-17).
      notify({ tone: "success", title: t("visit.checkInQueuedTitle"), message: t("visit.checkInQueuedBody", { name: checkInNoticeName(point) }) })
      // The note from last time, as the visit begins (owner's mockup,
      // 2026-11-13): one sheet, closed with «Понятно»; the strip stays in the
      // visit panel. Not awaited — the visit has started either way.
      const reminder = previousNoteBeforeVisit(point, checkInNoticeName(point), t, i18n.language)
      if (reminder) void ask({ ...reminder, tone: "info" })
      runMobileSync().then(async (result) => {
        await Promise.all([fetchRoute(), fetchActiveVisit()])
        if (result.conflicted > 0) notify({ tone: "warning", title: t("visit.syncConflictTitle"), message: t("visit.syncConflictBody") })
      }).catch(() => {})
    } catch (error: any) {
      if (error.message !== "SESSION_EXPIRED") {
        console.warn("[RouteScreen] check-in error:", error?.message ?? error)
        notify({ tone: "error", title: t("common.error"), message: t("visit.checkInFailed") })
      }
    } finally {
      setMutating(false)
    }
  }

  const openMerch = () => activeVisit && navigation.navigate("VisitMerch", { visitId: activeVisit.id, customerId: activeVisit.customer.id, customerName: activeVisit.customer.name })

  const handleCheckOut = () => {
    if (!activeVisit || mutating) return
    if (merch.required.length) {
      notify({ tone: "warning", title: t("merch.requiredTitle"), message: merch.required.map((part) => t(`merch.${part}`)).join(", ") })
      openMerch()
      return
    }
    if (signature.blocksCheckOut) {
      void ask({
        title: t("signature.requiredTitle"),
        message: t("signature.requiredBody"),
        tone: "warning",
        buttons: [
          { text: t("common.cancel"), value: false, style: "cancel" },
          { text: t("signature.signNow"), value: true },
        ],
        dismissValue: false,
      }).then((signNow) => {
        if (signNow) signature.openPad()
      })
      return
    }
    setNotesVisible(true)
  }

  const handleSignatureSave = async (capture: SignatureCapture, signerName?: string) => {
    try {
      await signature.save(capture, signerName)
      notify({ tone: "success", title: t("signature.savedTitle"), message: t("signature.savedBody") })
    } catch (error: any) {
      console.warn("[RouteScreen] signature error:", error?.message ?? error)
      // The pad stays open after a failed save, and it is a window of its own
      // that covers a notice. A sheet opens above it, like the system dialog
      // did; not awaited, so the pad's Save button is released at once.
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
      let coords: { latitude: number; longitude: number } | null = null
      try {
        coords = await readVisitPosition(10000)
      } catch {}
      const { visit } = await queueVisitCheckOut(activeVisit, {
        latitude: coords?.latitude,
        longitude: coords?.longitude,
        notes: notes || undefined,
      })
      setActiveVisit(visit)
      setFinishedLocally((current) => markStopFinishedLocally(current, visit))
      // The panel moves on to the next stop instead of staying on the one
      // just finished (Redmi Pad SE, 2026-09-15) — the next doctor of the same
      // clinic first, when there is one (Zeytun 2026-11-13, «А: подряд»).
      setSelectedPointId(nextDoctorInClinic(chainPoints, activeVisit.routePointId)?.id ?? null)
      notify({ tone: "success", title: t("visit.checkOutQueuedTitle"), message: t("visit.checkOutQueuedBody") })
      runMobileSync().then(async (result) => {
        await Promise.all([fetchRoute(), fetchActiveVisit()])
        if (result.conflicted > 0) notify({ tone: "warning", title: t("visit.syncConflictTitle"), message: t("visit.syncConflictBody") })
      }).catch(() => {})
    } catch (error: any) {
      if (error.message !== "SESSION_EXPIRED") {
        console.warn("[RouteScreen] check-out error:", error?.message ?? error)
        if (error?.code === "PHOTO_REQUIRED") notify({ tone: "warning", title: t("visit.photoRequiredTitle"), message: t("visit.photoRequiredBody") })
        else notify({ tone: "error", title: t("common.error"), message: t("visit.checkOutFailed") })
      }
    } finally {
      setMutating(false)
    }
  }

  const routeStartReady = route?.status === "PLANNED" && routeOrigin === "live" &&
    typeof route.version === "number" && Number.isInteger(route.version) && route.version > 0
  const actionPanelState = routeActionPanelState({
    loading,
    hasRoute: Boolean(route),
    routeStatus: route?.status,
    routeKnownAbsent,
    workdayHydrated,
    workdayActive,
    workdayPaused,
    hasActiveVisit: Boolean(activeVisit),
    activeVisitKnown,
  })
  const actionPanel = actionPanelState === "loading" ? (
    <RouteActionPanelLoading copy={copy} flushTop={tablet} />
  ) : actionPanelState === "finished" ? (
    <RouteFinishedPanel visited={visitedPoints} total={totalPoints} copy={copy} flushTop={tablet} />
  ) : actionPanelState === "route-unknown" ? (
    // The list beside it already says the route did not load and offers a
    // retry; a second card here would only repeat it.
    null
  ) : actionPanelState === "visit" || actionPanelState === "point" ? (
    <PointActionPanel
      flushTop={tablet}
      point={focusPoint}
      nextPoint={nextPoint}
      activeVisit={activeVisit}
      staleSinceLabel={staleSinceLabel}
      navigationStarted={Boolean(focusPoint && navigationStartedFor === focusPoint.id)}
      photoCount={photos.count}
      elapsedMin={elapsedMin}
      mutating={mutating}
      copy={copy}
      onNavigate={handleNavigate}
      onCheckIn={handleCheckIn}
      onPhoto={() => setCameraVisible(true)}
      workspace={activeWorkspace}
      merch={activeVisit && merch.total ? { label: t("merch.title"), detail: t("merch.doneOf", { done: merch.done, total: merch.total }), done: merch.done === merch.total, onPress: openMerch } : null}
      planogram={activeVisit && shelves.total ? {
        label: t("planogram.title"),
        detail: t("planogram.doneOf", { done: shelves.done, total: shelves.total }),
        done: shelves.done === shelves.total,
        onPress: () => navigation.navigate("VisitPlanograms", { visitId: activeVisit.id, customerId: activeVisit.customer.id, customerName: activeVisitWho.place || activeVisitWho.name }),
      } : null}
      order={visitOrder ? {
        label: t("orders.one"), detail: visitOrder.detail, done: visitOrder.done,
        onPress: () => navigation.navigate("Order", { ...visitOrder.params, customerName: activeVisitWho.place || activeVisitWho.name }),
      } : null}
      onOpenPresentations={() => activeVisit && navigation.navigate("VisitWorkspace", { visitId: activeVisit.id, name: activeVisitWho.name, section: "presentations" })}
      onOpenTasks={() => activeVisit && navigation.navigate("VisitWorkspace", { visitId: activeVisit.id, name: activeVisitWho.name, section: "tasks" })}
      onCheckOut={handleCheckOut}
      signature={signature}
      onSignature={signature.openPad}
      jointWith={focusPoint ? jointByStop.get(focusPoint.id)?.join(", ") ?? null : null}
      clinicNext={clinicNext}
      onNotMet={(point) => {
        const next = nextDoctorInClinic(chainPoints.map((item) => (item.id === point.id ? { ...item, status: "NOT_MET" } : item)), point.id)
        setNotMetLocally((current) => new Set(current).add(point.id))
        setSelectedPointId(next?.id ?? null)
      }}
    />
  ) : (
    <RouteExecutionGate
      flushTop={tablet}
      mode={actionPanelState === "gate-paused" ? "paused" : actionPanelState === "gate-route" ? "route" : "workday"}
      busy={workdayActive ? startingRoute : startingWorkday || workdayTransitionPending}
      copy={copy}
      onPress={() => {
        if (workdayActive) handleStartRoute().catch(() => {})
        else handleStartWorkday().catch(() => {})
      }}
      disabled={workdayActive ? !routeStartReady : workdayTransitionPending}
    />
  )

  // The phone keeps one action at the bottom of the screen instead of a card
  // above the clients. It is the panel's own decision in one line: the same
  // state, the same handlers, the same reasons for being disabled.
  const gateBusy = workdayActive ? startingRoute : startingWorkday || workdayTransitionPending
  const gateDisabled = workdayActive ? !routeStartReady : workdayTransitionPending
  const dockKind = routeDockAction(actionPanelState, Boolean(nextPoint))
  const dockAction = dockKind === "start-workday"
    ? {
        label: gateBusy ? copy.workdaySyncing : copy.startWorkday,
        icon: gateBusy ? "hourglass-outline" : "play-circle",
        onPress: () => { handleStartWorkday().catch(() => {}) },
        disabled: gateBusy || gateDisabled,
      }
    : dockKind === "start-route"
      ? {
          label: gateBusy ? copy.routeStarting : copy.startRoute,
          icon: gateBusy ? "hourglass-outline" : "play-circle",
          onPress: () => { handleStartRoute().catch(() => {}) },
          disabled: gateBusy || gateDisabled,
        }
      : dockKind === "open-visit"
        ? { label: copy.dockOpenVisit, icon: "radio-button-on", onPress: () => setPhonePanelVisible(true) }
        : dockKind === "next-stop" && nextPoint
          ? { label: copy.dockNextStop, icon: "navigate", onPress: () => handlePointPress(nextPoint) }
          : null
  const dockCaption = actionPanelState === "gate-workday"
    ? copy.workdayRequiredTitle
    : actionPanelState === "gate-route"
      ? copy.routeStartRequiredTitle
      : actionPanelState === "gate-paused"
        ? copy.workdayPausedTitle
        : actionPanelState === "visit"
          ? [copy.visiting, activeVisitWho.name].filter(Boolean).join(" · ")
          : actionPanelState === "point" && nextPoint
            ? routeStopWho(nextPoint).name
            : null
  const phoneDock = !tablet && route && (dockAction || dockCaption || changePlanAction)
    ? <RouteDock caption={dockCaption} action={dockAction} secondary={changePlanAction} />
    : null

  // «Визиты» has its own tab now, so the grey «+» that opened it gave its
  // place to «+ Составить маршрут» (owner-approved mockup, 2026-10-20). A new
  // plan asks for its day after the clients, as from the empty route.
  const header = (
    <RouteSectionHeader
      subtitle={copy.subtitle}
      headerTop={headerTop}
      onPlan={canPlanOwnRoutes ? () => navigation.navigate("PlanningBuilder") : undefined}
    >
      {agent?.name ? <Text style={styles.agentName}>{agent.name}</Text> : null}
    </RouteSectionHeader>
  )

  const emptyMode = presentation.empty ?? "no-route"
  const emptyError = emptyMode === "offline-unavailable" || emptyMode === "slow-unavailable"
  const emptyState = emptyMode === "loading" ? (
    <View style={[styles.emptyState, tablet && styles.paneStateCard]}>
      <GuideSpot id="route.first" />
      <ActivityIndicator color={fieldTheme.color.primary} />
      <Text style={styles.emptyTitle}>{copy.loading}</Text>
    </View>
  ) : (
    <View style={[styles.emptyState, tablet && styles.paneStateCard]} accessibilityLiveRegion={emptyError ? "polite" : "none"}>
      <GuideSpot id="route.first" />
      <View style={tablet ? styles.paneStateHeading : styles.emptyHeading}>
        <View style={[
          styles.emptyIcon,
          emptyMode === "offline-unavailable" && styles.emptyIconOffline,
          emptyMode === "slow-unavailable" && styles.emptyIconSlow,
          tablet && styles.paneStateIcon,
        ]}>
          <Icon
            name={emptyMode === "offline-unavailable" ? "cloud-offline-outline" : emptyMode === "slow-unavailable" ? "speedometer-outline" : emptyMode === "awaiting-approval" ? "time-outline" : "calendar-outline"}
            size={tablet ? 22 : 30}
            color={emptyMode === "offline-unavailable" ? fieldTheme.color.coral : emptyMode === "slow-unavailable" ? fieldTheme.color.amber : fieldTheme.color.primary}
          />
        </View>
        <Text style={[styles.emptyTitle, tablet && styles.paneStateTitle]}>
          {emptyMode === "offline-unavailable"
            ? copy.offlineUnavailableTitle
            : emptyMode === "slow-unavailable"
              ? copy.slowTitle
              : emptyMode === "awaiting-approval"
                ? copy.awaitingApprovalTitle
                : t("route.noRouteTitle")}
        </Text>
      </View>
      <Text style={[styles.emptyBody, tablet && styles.paneStateBody]}>
        {emptyMode === "offline-unavailable"
          ? copy.offlineUnavailableBody
          : emptyMode === "slow-unavailable"
            ? copy.slowUnavailableBody
            : emptyMode === "awaiting-approval"
              ? copy.awaitingApprovalBody
              : t("route.noRouteHint")}
      </Text>
      {emptyMode === "awaiting-approval" && awaitingStops.length > 0 ? (
        <View style={styles.awaitingStops}>
          {awaitingStops.map((stop, index) => (
            <View key={stop.key} style={[styles.awaitingStopRow, index > 0 && styles.awaitingStopRowDivider]}>
              <View style={styles.awaitingStopNumber}>
                <Text style={styles.awaitingStopNumberText}>{index + 1}</Text>
              </View>
              <View style={styles.awaitingStopCopy}>
                <Text style={styles.awaitingStopName} numberOfLines={1}>{stop.name}</Text>
                {stop.place ? <Text style={styles.awaitingStopPlace} numberOfLines={2}>{stop.place}</Text> : null}
                {/* A waiting route still says where the manager goes with him (live check 2026-10-30). */}
                {jointByStop.get(stop.key) ? (
                  <View style={styles.jointMark} testID={`route-awaiting-joint-mark-${stop.key}`}>
                    <Icon name="people" size={15} color={fieldTheme.color.violet} />
                    <Text style={styles.jointMarkText} numberOfLines={1}>{i18next.t("jointVisit.routeMark", { name: jointByStop.get(stop.key)!.join(", ") })}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <View style={tablet && styles.paneStateFooter}>
        <ActionButton
          label={emptyError ? copy.retry : canPlanOwnRoutes ? (emptyMode === "awaiting-approval" ? copy.changeDraftRoute : copy.planOwnRoute) : copy.refresh}
          icon={emptyError || !canPlanOwnRoutes ? "refresh" : emptyMode === "awaiting-approval" ? "create-outline" : "add-circle-outline"}
          onPress={() => {
            // Changing today's waiting route opens on today; a new plan asks
            // for its day after the clients.
            if (!emptyError && canPlanOwnRoutes) navigation.navigate("PlanningBuilder", emptyMode === "awaiting-approval" ? { initialDate: localRouteDateKey() } : undefined)
            else { setLoading(true); fetchRoute() }
          }}
          tone="secondary"
        />
        {/* No route yet is when the question comes up. */}
        {canPlanOwnRoutes && !emptyError ? <HowToButton film="plan" /> : null}
      </View>
    </View>
  )

  if (tablet) {
    return (
      <View style={styles.container}>
        {/* One page that scrolls, not two panes that each scroll inside what
            is left under the header. Held in landscape (Redmi Pad SE,
            2026-09-14) the panes got about 170 dp: the stop list showed one
            and a half stops in a box, and «Marşruta başla» was cut in half. */}
        <Animated.ScrollView
          contentContainerStyle={{ paddingBottom: touchTarget }}
          onScroll={onPageScroll}
          scrollEventThrottle={16}
          onLayout={(event) => notePaneSize("viewportHeight", event.nativeEvent.layout.height)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={fieldTheme.color.primary} colors={[fieldTheme.color.primary]} />}
        >
          {header}
          <View style={styles.tabletTop}>
            <ConnectionBanner mode={presentation.banner} copy={copy} />
            <BatterySleepNotice
              visible={!batteryExempt}
              copy={copy}
              onFix={() => { void openBatterySleepSettings().then(() => refreshBatteryExempt()) }}
            />
            {route && !activeVisit ? <JourneySteps activeStep={currentStep} copy={copy} compact={false} /> : null}
            {route && !activeVisit ? <RouteSummary route={route} done={visitedPoints} total={totalPoints} remaining={remaining} language={i18n.language} copy={copy} /> : null}
            {/* The heading belongs above both columns. Keeping it inside
                the list made its first card start lower than the action. */}
            <View style={[styles.sectionHeading, styles.tabletSectionHeading]}>
              <Text style={styles.sectionTitle}>{t("route.pointsSection")}</Text>
              <View style={styles.sectionHeadingEnd}>
                <Text style={styles.sectionCount}>{t("route.stopsCount", { count: displayedPoints.length })}</Text>
              </View>
            </View>
            {changePlanAction ? <View style={styles.planActionRow}>{changePlanAction}</View> : null}
          </View>
          <View
            style={[styles.tabletBody, displayedPoints.length === 0 && styles.tabletEmptyBody]}
            onLayout={(event) => notePaneSize("columnsTop", event.nativeEvent.layout.y + fieldTheme.space.lg)}
          >
            <View
              style={styles.tabletListPane}
              testID="route-list-pane"
              onLayout={(event) => notePaneSize("listHeight", event.nativeEvent.layout.height)}
            >
              <View style={styles.tabletListContent}>
                {displayedPoints.length === 0 ? emptyState : displayedPoints.map((item, position) => (
                  <StopRow
                    key={item.id}
                    flushTop={position === 0}
                    point={item}
                    index={item.orderIndex}
                    selected={focusPoint?.id === item.id}
                    recommended={nextPoint?.id === item.id}
                    onPress={() => handlePointPress(item)}
                    language={i18n.language}
                    copy={copy}
                    first={position === 0}
                    last={position === displayedPoints.length - 1}
                    roadAbove={position > 0 && displayedPoints[position - 1].status === "VISITED"}
                    roadBelow={item.status === "VISITED"}
                    visiting={visitingPointId === item.id}
                    nearest={nearestPointId === item.id}
                    visitFacts={visitingPointId === item.id ? { minutes: elapsedMin, photos: photos.count } : undefined}
                    jointWith={jointByStop.get(item.id)?.join(", ") ?? null}
                    clinicHeader={clinicHeaderFor(item)}
                  />
                ))}
              </View>
            </View>
            <Animated.View
              style={[styles.tabletActionPane, { transform: [{ translateY: paneTranslate }] }]}
              testID="route-action-pane"
              onLayout={(event) => notePaneSize("paneHeight", event.nativeEvent.layout.height)}
            >
              {remaining === 0 && totalPoints > 0 && !activeVisit ? (
                <View style={[styles.completeCard, styles.flushTop]}>
                  <Icon name="checkmark-done-circle" size={34} color={fieldTheme.color.success} />
                  <Text style={styles.completeTitle}>{copy.routeComplete}</Text>
                  <Text style={styles.completeBody}>{copy.routeCompleteBody}</Text>
                </View>
              ) : actionPanel}
            </Animated.View>
          </View>
        </Animated.ScrollView>
        <NotesModal
          visible={notesVisible}
          title={t("visit.checkOutButton")}
          message={t("visit.checkOutNotes")}
          onCancel={() => setNotesVisible(false)}
          onSubmit={(text) => { setNotesVisible(false); performCheckOut(text) }}
        />
        <PhotoCaptureModal visible={cameraVisible} onClose={() => setCameraVisible(false)} onPhotoTaken={handlePhotoTaken} watermark={visitPhotoWatermark(activeVisit)} />
        <SignaturePadModal visible={signature.padVisible} customerName={activeVisitWho.name || undefined} onCancel={signature.closePad} onSave={handleSignatureSave} />
        <LightScreenStatusBar />
        <StatusBarBand tone="light" />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <FlatList
        // Rows are drawn again when the phone switches day and night.
        extraData={colorScheme}
        data={displayedPoints}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.phoneContent, { paddingBottom: tabBarPadding }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={fieldTheme.color.primary} colors={[fieldTheme.color.primary]} />}
        ListHeaderComponent={
          <>
            {header}
            <View style={styles.phoneMain}>
              <ConnectionBanner mode={presentation.banner} copy={copy} />
              <BatterySleepNotice
                visible={!batteryExempt}
                copy={copy}
                onFix={() => { void openBatterySleepSettings().then(() => refreshBatteryExempt()) }}
              />
              {/* The clients come first. The stepper and the two cards that
                  stood here pushed them a whole screen down; what those cards
                  asked for is the dock under the list now. */}
              {route
                ? <RoutePathHead route={route} done={visitedPoints} total={totalPoints} language={i18n.language} copy={copy} plansOwn={canPlanOwnRoutes} />
                : emptyState}
            </View>
          </>
        }
        renderItem={({ item, index: position }) => (
          <View style={styles.phoneRowWrap}>
            <StopRow
              point={item}
              index={item.orderIndex}
              selected={focusPoint?.id === item.id}
              recommended={nextPoint?.id === item.id}
              onPress={() => handlePointPress(item)}
              language={i18n.language}
              copy={copy}
              first={position === 0}
              last={position === displayedPoints.length - 1}
              roadAbove={position > 0 && displayedPoints[position - 1].status === "VISITED"}
              roadBelow={item.status === "VISITED"}
              visiting={visitingPointId === item.id}
              nearest={nearestPointId === item.id}
              visitFacts={visitingPointId === item.id ? { minutes: elapsedMin, photos: photos.count } : undefined}
              jointWith={jointByStop.get(item.id)?.join(", ") ?? null}
              clinicHeader={clinicHeaderFor(item)}
            />
          </View>
        )}
        ListFooterComponent={
          <View style={styles.phoneFooter}>
            {route && remaining === 0 && totalPoints > 0 && !activeVisit ? (
              <View style={styles.completeCard}>
                <Icon name="checkmark-done-circle" size={34} color={fieldTheme.color.success} />
                <Text style={styles.completeTitle}>{copy.routeComplete}</Text>
                <Text style={styles.completeBody}>{copy.routeCompleteBody}</Text>
              </View>
            ) : route && actionPanelState === "finished" ? actionPanel : null}
          </View>
        }
      />
      {phoneDock}

      <Modal visible={phonePanelVisible} transparent animationType="slide" onRequestClose={() => setPhonePanelVisible(false)}>
        {/* Insets of this window, not the app's: the sheet is not translucent,
            so its content already starts below the status bar, and the root
            provider's top inset put the notice a status bar lower here. */}
        <SafeAreaProvider>
          <View style={styles.modalLayer}>
            <Pressable style={styles.modalBackdrop} onPress={() => setPhonePanelVisible(false)} accessibilityLabel={copy.close} />
            <View style={styles.phoneSheet}>
              <View style={styles.sheetTopRow}>
                <View style={styles.sheetHandle} />
                <Pressable
                  onPress={() => setPhonePanelVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel={copy.close}
                  style={styles.sheetClose}
                >
                  <Icon name="close" size={22} color={fieldTheme.color.ink} />
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.sheetContent}>{actionPanel}</ScrollView>
            </View>
            {/* This sheet is its own Android window and hides the app's notice
                layer, while check-in, route start, photo and check-out report
                from inside it. The system dialog used to draw over it. */}
            <AppNoticeLayer />
          </View>
        </SafeAreaProvider>
      </Modal>

      <NotesModal
        visible={notesVisible}
        title={t("visit.checkOutButton")}
        message={t("visit.checkOutNotes")}
        onCancel={() => setNotesVisible(false)}
        onSubmit={(text) => { setNotesVisible(false); performCheckOut(text) }}
      />
      <PhotoCaptureModal visible={cameraVisible} onClose={() => setCameraVisible(false)} onPhotoTaken={handlePhotoTaken} watermark={visitPhotoWatermark(activeVisit)} />
      <SignaturePadModal visible={signature.padVisible} customerName={activeVisitWho.name || undefined} onCancel={signature.closePad} onSave={handleSignatureSave} />
      <LightScreenStatusBar />
      <StatusBarBand tone="light" />
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  phoneContent: { flexGrow: 1 },
  phoneMain: { paddingHorizontal: fieldTheme.space.lg },
  phoneRowWrap: { paddingHorizontal: fieldTheme.space.xs },
  phoneFooter: { paddingHorizontal: fieldTheme.space.lg, paddingTop: fieldTheme.space.lg },

  pathHead: { gap: fieldTheme.space.sm, marginTop: fieldTheme.space.lg, marginBottom: fieldTheme.space.sm },
  pathHeadRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  pathHeadTitle: { flex: 1, color: fieldTheme.color.ink, fontSize: 18, fontWeight: "700" },
  pathHeadDate: { color: fieldTheme.color.inkMuted, fontSize: 13, fontWeight: "400" },
  pathHeadCount: { color: fieldTheme.color.primary, fontSize: 14, fontWeight: "500" },
  gateTitle: { flex: 1 },
  dock: {
    gap: fieldTheme.space.sm,
    paddingHorizontal: fieldTheme.space.lg,
    paddingTop: fieldTheme.space.md,
    paddingBottom: fieldTheme.space.md,
    backgroundColor: fieldTheme.color.surface,
    borderTopWidth: 1,
    borderTopColor: fieldTheme.color.border,
  },
  dockCaption: { color: fieldTheme.color.inkMuted, fontSize: 13, fontWeight: "400" },
  dockRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  dockPrimary: { flex: 1 },

  pressed: { opacity: 0.82 },
  agentName: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "400", marginTop: fieldTheme.space.xs },

  connectionBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.md,
    padding: fieldTheme.space.md,
    borderRadius: fieldTheme.radius.md,
    // White with a coloured edge, not a tinted box (owner-approved colours, 2026-10-18).
    backgroundColor: fieldTheme.color.surface,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    borderLeftWidth: 4,
    borderLeftColor: fieldTheme.color.coral,
    marginTop: fieldTheme.space.md,
  },
  connectionBannerSlow: { borderLeftColor: fieldTheme.color.amber },
  connectionCopy: { flex: 1 },
  connectionTitle: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "500" },
  connectionBody: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },

  stepsWrap: {
    backgroundColor: fieldTheme.color.surface,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    paddingHorizontal: fieldTheme.space.md,
    paddingVertical: fieldTheme.space.md,
    marginTop: fieldTheme.space.md,
  },
  stepsRow: { flexDirection: "row", alignItems: "flex-start" },
  stepItem: { width: 50, alignItems: "center" },
  stepCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: fieldTheme.color.surface,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
  },
  // Done and current are the colour of the ring and the mark, not a filled circle.
  stepCircleDone: { borderColor: fieldTheme.color.success },
  stepCircleCurrent: { borderWidth: 2, borderColor: fieldTheme.color.primary },
  stepNumber: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "500" },
  stepNumberCurrent: { color: fieldTheme.color.primaryStrong },
  stepLabel: { color: fieldTheme.color.inkMuted, fontSize: 10, fontWeight: "700", marginTop: 5, textAlign: "center" },
  stepLabelCurrent: { color: fieldTheme.color.primaryStrong },
  stepLine: { flex: 1, height: 2, backgroundColor: fieldTheme.color.border, marginTop: 14 },
  stepLineDone: { backgroundColor: fieldTheme.color.success },
  currentStepText: { color: fieldTheme.color.primaryStrong, fontSize: 13, fontWeight: "500", textAlign: "center", marginTop: fieldTheme.space.sm },

  summary: {
    backgroundColor: fieldTheme.color.surface,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    padding: fieldTheme.space.lg,
    marginTop: fieldTheme.space.md,
  },
  summaryHeading: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md },
  summaryIcon: {
    width: 42,
    height: 42,
    borderRadius: fieldTheme.radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryCopy: { flex: 1 },
  summaryEyebrow: { color: fieldTheme.color.primaryStrong, fontSize: 11, fontWeight: "500", letterSpacing: 0.6 },
  summaryTitle: { color: fieldTheme.color.ink, fontSize: 17, fontWeight: "700", marginTop: 2 },
  summaryDate: { color: fieldTheme.color.primaryStrong, fontSize: 12, fontWeight: "700", marginTop: 3 },
  summaryBody: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  remainingPill: { paddingVertical: 6 },
  remainingText: { color: fieldTheme.color.amber, fontSize: 11, fontWeight: "500" },
  progressHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: fieldTheme.space.lg },
  progressText: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "700" },
  progressPercent: { color: fieldTheme.color.primaryStrong, fontSize: 13, fontWeight: "500" },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: fieldTheme.color.surfaceStrong, overflow: "hidden", marginTop: fieldTheme.space.sm },
  progressFill: { height: "100%", borderRadius: 4, backgroundColor: fieldTheme.color.success },

  actionPanel: {
    backgroundColor: fieldTheme.color.surface,
    borderRadius: fieldTheme.radius.lg,
    borderWidth: 2,
    borderColor: fieldTheme.color.primary,
    padding: fieldTheme.space.xl,
    marginTop: fieldTheme.space.lg,
    gap: fieldTheme.space.md,
  },
  actionPanelEmpty: {
    minHeight: 220,
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.md,
    padding: fieldTheme.space.xl,
    backgroundColor: fieldTheme.color.surface,
    borderRadius: fieldTheme.radius.lg,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
  },
  // The same gap the real panel keeps under the summary, so nothing jumps
  // when the real panel takes its place.
  actionPanelLoading: { marginTop: fieldTheme.space.lg },
  actionEmptyText: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 21, textAlign: "center", maxWidth: 320 },
  actionEyebrowRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  liveDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: fieldTheme.color.success },
  actionEyebrowText: { flex: 1 },
  actionEyebrow: { color: fieldTheme.color.primaryStrong, fontSize: 12, fontWeight: "700", letterSpacing: 0.7 },
  staleVisitPanel: { borderColor: fieldTheme.color.danger },
  staleVisitEyebrow: { flex: 1, color: fieldTheme.color.danger },
  staleVisitBody: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 20 },
  actionTitle: { color: fieldTheme.color.ink, fontSize: 24, lineHeight: 29, fontWeight: "700", letterSpacing: -0.4 },
  actionAddress: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20 },
  visitFacts: { flexDirection: "row", flexWrap: "wrap", gap: fieldTheme.space.sm },
  factPill: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.pill, paddingHorizontal: 11, paddingVertical: 7 },
  factText: { color: fieldTheme.color.primaryStrong, fontSize: 12, fontWeight: "700" },
  visitTimeNotice: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, borderRadius: fieldTheme.radius.sm, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.amber, backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.md, paddingVertical: fieldTheme.space.sm },
  visitTimeNoticeOvertime: { borderLeftColor: fieldTheme.color.danger },
  visitTimeNoticeText: { flex: 1, color: fieldTheme.color.amber, fontSize: 12, lineHeight: 17, fontWeight: "500" },
  visitTimeNoticeTextOvertime: { color: fieldTheme.color.danger },
  visitActionsTitle: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "700", marginTop: fieldTheme.space.xs },
  visitAction: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, paddingHorizontal: fieldTheme.space.md, paddingVertical: fieldTheme.space.sm, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surface },
  visitActionDone: { borderColor: fieldTheme.color.success },
  visitActionIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  visitActionIconDone: {},
  visitActionCopy: { flex: 1, minWidth: 0 },
  visitActionLabel: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  visitActionLabelDone: { color: fieldTheme.color.success },
  visitActionDetail: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  requiredRemaining: { color: fieldTheme.color.amber, fontSize: 12, lineHeight: 17, fontWeight: "500" },
  detailFacts: { gap: fieldTheme.space.sm },
  detailFact: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  detailFactText: { color: fieldTheme.color.inkMuted, fontSize: 13, fontWeight: "600" },
  recommendation: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.sm, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.amber, backgroundColor: fieldTheme.color.surface },
  recommendationText: { flex: 1, color: fieldTheme.color.amber, fontSize: 12, lineHeight: 17, fontWeight: "600" },
  completedState: { minHeight: 52, flexDirection: "row", gap: fieldTheme.space.sm, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.success },
  completedStateText: { color: fieldTheme.color.success, fontSize: 15, fontWeight: "600" },

  actionButton: {
    minHeight: 52,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.primaryStrong,
    paddingHorizontal: fieldTheme.space.lg,
    paddingVertical: fieldTheme.space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
  },
  actionButtonSecondary: { backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.primary },
  actionButtonDanger: { backgroundColor: fieldTheme.color.danger },
  actionButtonText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "500", textAlign: "center" },
  actionButtonTextSecondary: { color: fieldTheme.color.primaryStrong },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },

  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: fieldTheme.space.xl, marginBottom: fieldTheme.space.sm },
  sectionTitle: { color: fieldTheme.color.ink, fontSize: 18, fontWeight: "700" },
  sectionCount: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "400" },
  sectionHeadingEnd: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, flexShrink: 1 },
  planActionRow: { alignItems: "flex-start", marginBottom: fieldTheme.space.md },
  changePlanButton: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, borderRadius: fieldTheme.radius.pill, borderWidth: 1, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.surface },
  changePlanText: { color: fieldTheme.color.primaryStrong, fontSize: 13, fontWeight: "700" },
  // One road, not a stack of cards: a row has no margin and no padding above
  // or below, so the line of one stop meets the line of the next. As separate
  // cards the road was a grey stub inside each of them.
  clinicHeader: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.xs, paddingLeft: 44, paddingTop: fieldTheme.space.sm, paddingBottom: 2 },
  clinicHeaderText: { flexShrink: 1, color: fieldTheme.color.primaryStrong, fontSize: 13, fontWeight: "700" },
  stopRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "stretch",
    gap: fieldTheme.space.md,
    paddingHorizontal: fieldTheme.space.md,
  },
  // The card, not the row, carries the margin, so the line runs on between cards.
  stopCard: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    marginVertical: 5,
    paddingHorizontal: fieldTheme.space.md,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.md,
  },
  stopCardDone: { marginVertical: 0, paddingHorizontal: 0, backgroundColor: "transparent", borderWidth: 0, elevation: 0, shadowOpacity: 0 },
  // A joint visit stands out in its own colour (owner, 2026-10-30); selected and
  // visiting come after it and take the edge while they last.
  stopCardJoint: { borderWidth: 1.5, borderColor: fieldTheme.color.violet, backgroundColor: fieldTheme.color.violetSoft },
  stopRowSelected: { borderWidth: 1.5, borderColor: fieldTheme.color.primary },
  // The stop being visited: an amber edge round its card, raised above the rest.
  stopRowVisiting: { borderWidth: 1.5, borderColor: fieldTheme.color.amber, elevation: 4 },
  stopRowPressed: { opacity: 0.78 },
  stopRail: { alignItems: "center", alignSelf: "stretch" },
  stopRailWidth: { width: 34 },
  stopRailLine: { flex: 1, width: 4, minHeight: 8, backgroundColor: fieldTheme.color.line },
  stopRailLineDone: { backgroundColor: fieldTheme.color.successFill },
  stopRailLineHidden: { backgroundColor: "transparent" },
  nearestBadge: { paddingVertical: 4 },
  nearestBadgeText: { color: fieldTheme.color.blue, fontSize: 12, fontWeight: "500" },
  stopCopy: { flex: 1, minWidth: 0, paddingVertical: fieldTheme.space.md },
  // The name has the line to itself with the distance at its end; the status
  // stands under the address, where a narrow list never squeezed the name.
  stopTitleRow: { flexDirection: "row", gap: fieldTheme.space.sm, alignItems: "flex-start" },
  stopName: { flexGrow: 1, flexShrink: 1, color: fieldTheme.color.ink, fontSize: 16, fontWeight: "500" },
  stopNameDone: { color: fieldTheme.color.inkMuted, fontWeight: "400" },
  stopNameVisiting: { fontSize: 18, fontWeight: "700" },
  stopDistance: { fontSize: 13, fontWeight: "500", marginTop: 2 },
  stopStatus: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  stopStatusText: { fontSize: 12.5, fontWeight: "500" },
  stopAddress: { color: fieldTheme.color.inkMuted, fontSize: 13, marginTop: 2 },
  jointMark: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: fieldTheme.space.xs,
    paddingHorizontal: fieldTheme.space.sm,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: fieldTheme.color.violetSoft,
  },
  jointMarkText: { flexShrink: 1, color: fieldTheme.color.violet, fontSize: 12, fontWeight: "700" },
  stopMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.xs },
  stopVisitFacts: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.lg, marginTop: fieldTheme.space.sm, paddingTop: fieldTheme.space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fieldTheme.color.border },
  stopVisitFactText: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "500" },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { color: fieldTheme.color.inkMuted, fontSize: 11, fontWeight: "400" },

  completeCard: { alignItems: "center", gap: fieldTheme.space.sm, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.success, borderRadius: fieldTheme.radius.lg, padding: fieldTheme.space.xl, marginTop: fieldTheme.space.lg },
  completeTitle: { color: fieldTheme.color.success, fontSize: 20, fontWeight: "700" },
  completeBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, textAlign: "center" },
  emptyState: { alignItems: "center", justifyContent: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.xxl, backgroundColor: fieldTheme.color.surface, borderRadius: fieldTheme.radius.lg, borderWidth: 1, borderColor: fieldTheme.color.border, marginTop: fieldTheme.space.lg },
  emptyHeading: { alignItems: "center", gap: fieldTheme.space.md },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  emptyIconOffline: {},
  emptyIconSlow: {},
  emptyTitle: { color: fieldTheme.color.ink, fontSize: 18, fontWeight: "700", textAlign: "center" },
  emptyBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, textAlign: "center", maxWidth: 360 },
  awaitingStops: { alignSelf: "stretch", borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.canvas, paddingHorizontal: fieldTheme.space.md },
  awaitingStopRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, paddingVertical: fieldTheme.space.sm },
  awaitingStopRowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fieldTheme.color.border },
  awaitingStopNumber: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: fieldTheme.color.primary },
  awaitingStopNumberText: { color: fieldTheme.color.primaryStrong, fontSize: 12, fontWeight: "700" },
  awaitingStopCopy: { flex: 1, gap: 2 },
  awaitingStopName: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  awaitingStopPlace: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },

  ownRouteCard: { gap: fieldTheme.space.md, padding: fieldTheme.space.lg, marginTop: fieldTheme.space.md, borderRadius: fieldTheme.radius.lg, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.primary },
  cardHeading: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  cardTitle: { color: fieldTheme.color.ink, fontSize: 16, fontWeight: "700" },
  cardBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19 },
  hint: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.sm, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.blue, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.md, marginTop: fieldTheme.space.lg },
  hintText: { flex: 1, color: fieldTheme.color.ink, fontSize: 12, lineHeight: 18 },
  hintClose: { width: 44, height: 44, marginTop: -10, marginRight: -10, alignItems: "center", justifyContent: "center" },

  tabletTop: { paddingHorizontal: fieldTheme.space.xl },
  flushTop: { marginTop: 0 },
  tabletBody: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.xl, padding: fieldTheme.space.xl, paddingTop: fieldTheme.space.lg },
  // Empty-route and workday states are peers: the taller content determines
  // both cards' height; text can grow without a fixed-height clipping trap.
  tabletEmptyBody: { alignItems: "stretch" },
  paneStateCard: { flexGrow: 1, minHeight: 0, marginTop: 0, alignItems: "stretch", justifyContent: "flex-start", padding: fieldTheme.space.lg, gap: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.primary, borderRadius: fieldTheme.radius.lg },
  paneStateHeading: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  paneStateIcon: { width: 22, height: 22, flexShrink: 0 },
  paneStateTitle: { flex: 1, color: fieldTheme.color.ink, fontSize: 18, lineHeight: 24, fontWeight: "700", textAlign: "left" },
  paneStateBody: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, textAlign: "left", maxWidth: "100%" },
  paneStateFooter: { marginTop: "auto" },
  // The stops stand on the ground as cards on the day line, as on the phone;
  // a white pane under white cards hid them (2026-10-18).
  tabletListPane: { flex: 1, minWidth: 0 },
  tabletListContent: { paddingTop: 0, flexGrow: 1 },
  tabletSectionHeading: { marginTop: fieldTheme.space.lg, marginBottom: 0, gap: fieldTheme.space.md, flexWrap: "wrap" },
  tabletActionPane: { flex: 1, minWidth: 0 },

  modalLayer: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: fieldTheme.color.scrim },
  phoneSheet: { maxHeight: "82%", backgroundColor: fieldTheme.color.canvas, borderTopLeftRadius: fieldTheme.radius.lg, borderTopRightRadius: fieldTheme.radius.lg },
  sheetTopRow: { minHeight: 52, alignItems: "center", justifyContent: "center" },
  sheetHandle: { width: 42, height: 5, borderRadius: 3, backgroundColor: fieldTheme.color.border },
  sheetClose: { position: "absolute", right: fieldTheme.space.md, top: 4, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sheetContent: { paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.xxl },
}))
