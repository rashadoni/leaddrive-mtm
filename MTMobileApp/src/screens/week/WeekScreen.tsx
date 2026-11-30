import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import { useFocusEffect, useNavigation, type NavigationProp } from "@react-navigation/native"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import ShortWindowPage from "../../components/ShortWindowPage"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useTranslation } from "react-i18next"
import i18next from "i18next"
import { statusLabel } from "../../lib/status-labels"
import Icon from "react-native-vector-icons/Ionicons"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import { api } from "../../services/api"
import { getOfflineScope } from "../../services/offline-scope"
import { loadCalendarMonth } from "../../services/calendar-month"
import { CACHED_VIEW_NOTICE_KEYS, cachedViewNotice, type CachedViewNotice } from "../../lib/cached-view-notice"
import { useSyncStatusStore } from "../../store/sync-status"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { upperFirst } from "../../lib/upper"
import {
  dayRouteAgenda,
  shiftDateKey,
  shiftMonthKey,
  weekOfDate,
  type DayStopRow,
  type WeekData,
  type WeekDay,
  type WeekTaskItem,
} from "../../services/week"
import { useTabBarPadding, useHeaderTop } from "../../hooks/useTabBarHeight"
import RouteSectionHeader, { useRouteSection } from "../route/RouteSectionHeader"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { LAYOUT_TOUCH_TARGETS, isShortWindow, tabContentWidth } from "../../theme/layoutBreakpoints"
import { useAuthStore } from "../../store/auth"
import { useBootstrapStore } from "../../store/bootstrap"
import { planningTimeLabel } from "../../services/manager-planning"
import RouteRepeatSheet from "./RouteRepeatSheet"

type CalendarLanguage = "ru" | "az" | "en"

const CALENDAR_COPY = {
  ru: {
    title: "Календарь",
    subtitle: "Месяц целиком: маршруты, визиты и задачи",
    loadingTitle: "Собираем календарь на месяц",
    loadingBody: "Это займёт несколько секунд.",
    errorTitle: "Не удалось открыть календарь",
    errorBody: "Проверьте интернет и попробуйте ещё раз.",
    staleBody: "Показываем последний загруженный месяц. Потяните экран вниз, когда связь появится.",
    retry: "Попробовать снова",
    summary: "Итоги месяца",
    dayPlan: "План на день",
    chooseDay: "Выберите день в календаре, чтобы увидеть подробности.",
    emptyWeekTitle: "На этот месяц ничего не запланировано",
    emptyWeekBody: "Выберите другой месяц или вернитесь к сегодняшней дате.",
    noVisits: "Визитов на этот день нет",
    noVisitsBody: "Маршрут и задачи всё равно показаны выше.",
    visitsDone: "Выполнено визитов",
    tasksDone: "Выполнено задач",
    routeStops: "Точек маршрута",
    routeShort: "Маршрут",
    moreRoutes: "ещё",
    openVisit: "Открыть визит",
    completed: "Выполнен",
    planned: "Запланирован",
    todayMarker: "Сегодня",
    openRoute: "Открыть маршрут",
    previousWeek: "Предыдущий месяц",
    nextWeek: "Следующий месяц",
    visitsShort: "Визиты",
    tasksShort: "Задачи",
    noAgenda: "На этот день планов нет",
    noAgendaBody: "Новые визиты или задачи появятся здесь автоматически.",
    noTasks: "Задач на этот день нет",
    noTasksBody: "Если руководитель назначит задачу, она появится здесь.",
    openTask: "Открыть задачу",
    untitledTask: "Задача без названия",
    taskPending: "К выполнению",
    taskInProgress: "В работе",
    taskCompleted: "Готово",
    taskOverdue: "Просрочено",
    taskCancelled: "Отменено",
    taskStatus: "Задача",
    priorityLow: "Обычная",
    priorityMedium: "Важная",
    priorityHigh: "Высокая",
    priorityUrgent: "Срочная",
    priorityLabel: "Приоритет",
    client: "Клиент",
    planOwnRoute: "Составить мой маршрут",
    planOwnRouteHint: "Выберите клиентов и день — редактировать этот план сможете только вы.",
    modeWeek: "Неделя",
    modeMonth: "Месяц",
    previousWeekOnly: "Предыдущая неделя",
    nextWeekOnly: "Следующая неделя",
    noRouteDay: "Маршрута нет",
    modeLabel: "Вид календаря",
    offRouteVisits: "Визиты вне маршрута",
    stopVisited: "Визит был",
    stopMissed: "Не посещён",
    stopPlanned: "По плану",
  },
  az: {
    title: "Təqvim",
    subtitle: "Bütün ay: marşrutlar, ziyarətlər və tapşırıqlar",
    loadingTitle: "Aylıq təqvim hazırlanır",
    loadingBody: "Bu, bir neçə saniyə çəkəcək.",
    errorTitle: "Təqvimi açmaq alınmadı",
    errorBody: "İnterneti yoxlayın və yenidən cəhd edin.",
    staleBody: "Son yüklənmiş ayı göstəririk. Bağlantı bərpa olunanda ekranı aşağı çəkin.",
    retry: "Yenidən cəhd et",
    summary: "Ayın yekunu",
    dayPlan: "Günün planı",
    chooseDay: "Ətraflı baxmaq üçün təqvimdə günü seçin.",
    emptyWeekTitle: "Bu ay üçün plan yoxdur",
    emptyWeekBody: "Başqa ayı seçin və ya bugünkü tarixə qayıdın.",
    noVisits: "Bu gün üçün ziyarət yoxdur",
    noVisitsBody: "Marşrut və tapşırıqlar yuxarıda göstərilir.",
    visitsDone: "Tamamlanan ziyarətlər",
    tasksDone: "Tamamlanan tapşırıqlar",
    routeStops: "Marşrut nöqtələri",
    routeShort: "Marşrut",
    moreRoutes: "daha",
    openVisit: "Ziyarəti aç",
    completed: "Tamamlanıb",
    planned: "Planlaşdırılıb",
    todayMarker: "Bu gün",
    openRoute: "Marşrutu aç",
    previousWeek: "Əvvəlki ay",
    nextWeek: "Növbəti ay",
    visitsShort: "Ziyarət",
    tasksShort: "Tapşırıq",
    noAgenda: "Bu tarix üçün plan yoxdur",
    noAgendaBody: "Yeni ziyarət və ya tapşırıq burada avtomatik görünəcək.",
    noTasks: "Bu gün üçün tapşırıq yoxdur",
    noTasksBody: "Rəhbər tapşırıq verəndə burada görünəcək.",
    openTask: "Tapşırığı aç",
    untitledTask: "Adsız tapşırıq",
    taskPending: "Görüləcək",
    taskInProgress: "İcrada",
    taskCompleted: "Tamam",
    taskOverdue: "Gecikib",
    taskCancelled: "Ləğv edilib",
    taskStatus: "Tapşırıq",
    priorityLow: "Adi",
    priorityMedium: "Vacib",
    priorityHigh: "Yüksək",
    priorityUrgent: "Təcili",
    priorityLabel: "Prioritet",
    client: "Müştəri",
    planOwnRoute: "Öz marşrutumu qur",
    planOwnRouteHint: "Müştəriləri və günü seçin — bu planı yalnız siz redaktə edə bilərsiniz.",
    modeWeek: "Həftə",
    modeMonth: "Ay",
    previousWeekOnly: "Əvvəlki həftə",
    nextWeekOnly: "Növbəti həftə",
    noRouteDay: "Marşrut yoxdur",
    modeLabel: "Təqvimin görünüşü",
    offRouteVisits: "Marşrutdan kənar ziyarətlər",
    stopVisited: "Ziyarət olunub",
    stopMissed: "Ziyarət olunmayıb",
    stopPlanned: "Planda",
  },
  en: {
    title: "Calendar",
    subtitle: "Your whole month of routes, visits and tasks",
    loadingTitle: "Building your monthly calendar",
    loadingBody: "This should only take a few seconds.",
    errorTitle: "We couldn't open the calendar",
    errorBody: "Check your connection and try again.",
    staleBody: "Showing the last loaded month. Pull down when your connection returns.",
    retry: "Try again",
    summary: "Month summary",
    dayPlan: "Plan for the day",
    chooseDay: "Choose a day in the calendar to see its details.",
    emptyWeekTitle: "Nothing is planned for this month",
    emptyWeekBody: "Choose another month or return to today's date.",
    noVisits: "No visits planned for this day",
    noVisitsBody: "The route and tasks are still shown above.",
    visitsDone: "Visits completed",
    tasksDone: "Tasks completed",
    routeStops: "Route stops",
    routeShort: "Route",
    moreRoutes: "more",
    openVisit: "Open visit",
    completed: "Completed",
    planned: "Planned",
    todayMarker: "Today",
    openRoute: "Open route",
    previousWeek: "Previous month",
    nextWeek: "Next month",
    visitsShort: "Visits",
    tasksShort: "Tasks",
    noAgenda: "Nothing is planned for this day",
    noAgendaBody: "New visits or tasks will appear here automatically.",
    noTasks: "No tasks planned for this day",
    noTasksBody: "A task will appear here when your manager assigns it.",
    openTask: "Open task",
    untitledTask: "Untitled task",
    taskPending: "To do",
    taskInProgress: "In progress",
    taskCompleted: "Done",
    taskOverdue: "Overdue",
    taskCancelled: "Cancelled",
    taskStatus: "Task",
    priorityLow: "Routine",
    priorityMedium: "Important",
    priorityHigh: "High",
    priorityUrgent: "Urgent",
    priorityLabel: "Priority",
    client: "Client",
    planOwnRoute: "Build my route",
    planOwnRouteHint: "Choose customers and a day — only you can edit this plan.",
    modeWeek: "Week",
    modeMonth: "Month",
    previousWeekOnly: "Previous week",
    nextWeekOnly: "Next week",
    noRouteDay: "No route",
    modeLabel: "Calendar view",
    offRouteVisits: "Visits off the route",
    stopVisited: "Visited",
    stopMissed: "Not visited",
    stopPlanned: "Planned",
  },
} as const

type Copy = typeof CALENDAR_COPY[CalendarLanguage]

export function calendarLanguage(language: string): CalendarLanguage {
  if (language.toLowerCase().startsWith("az")) return "az"
  if (language.toLowerCase().startsWith("en")) return "en"
  return "ru"
}

/**
 * Room right of the rail the split calendar needs. At 600 (the generic
 * two-pane line) a phone on its side got it with 654 dp and every text broke:
 * «14 senty…», «14 sen / tyabr», «Tamaml / anan» (Galaxy S23, 2026-09-14). The
 * day list and the day plan each need ~360 dp, so the split waits for 720; a
 * tablet in landscape (973) keeps it, the phone gets one full-width column.
 */
export const CALENDAR_TWO_PANE_CONTENT_WIDTH = 720

export function calendarLayout(width: number): "phone" | "tablet" {
  return tabContentWidth(width) >= CALENDAR_TWO_PANE_CONTENT_WIDTH ? "tablet" : "phone"
}

type AgendaTaskPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT"

function normalizedTaskPriority(priority?: string | null): AgendaTaskPriority {
  const value = String(priority || "MEDIUM").toUpperCase()
  return value === "LOW" || value === "HIGH" || value === "URGENT" ? value : "MEDIUM"
}

function taskStatusPresentation(task: WeekTaskItem, copy: Copy) {
  const status = String(task.status || "PENDING").toUpperCase()
  if (status === "COMPLETED") {
    return {
      label: copy.taskCompleted,
      icon: "checkmark-circle" as const,
      ink: fieldTheme.color.success,
      fill: fieldTheme.color.successSoft,
    }
  }
  const dueAt = task.dueDate ? new Date(task.dueDate).getTime() : Number.NaN
  if (status === "OVERDUE" || (
    status !== "COMPLETED"
    && status !== "CANCELLED"
    && Number.isFinite(dueAt)
    && dueAt < Date.now()
  )) {
    return {
      label: copy.taskOverdue,
      icon: "alert-circle" as const,
      ink: fieldTheme.color.danger,
      fill: fieldTheme.color.dangerSoft,
    }
  }
  if (status === "IN_PROGRESS") {
    return {
      label: copy.taskInProgress,
      icon: "play-circle" as const,
      ink: fieldTheme.color.blue,
      fill: fieldTheme.color.blueSoft,
    }
  }
  if (status === "CANCELLED") {
    return {
      label: copy.taskCancelled,
      icon: "close-circle" as const,
      ink: fieldTheme.color.inkMuted,
      fill: fieldTheme.color.surfaceStrong,
    }
  }
  if (status === "PENDING") {
    return {
      label: copy.taskPending,
      icon: "time" as const,
      ink: fieldTheme.color.amber,
      fill: fieldTheme.color.amberSoft,
    }
  }
  return {
    label: copy.taskStatus,
    icon: "ellipse" as const,
    ink: fieldTheme.color.inkMuted,
    fill: fieldTheme.color.surfaceStrong,
  }
}

function taskPriorityPresentation(priority: string | null | undefined, copy: Copy) {
  switch (normalizedTaskPriority(priority)) {
    case "URGENT":
      return { label: copy.priorityUrgent, ink: fieldTheme.color.danger, fill: fieldTheme.color.dangerSoft }
    case "HIGH":
      return { label: copy.priorityHigh, ink: fieldTheme.color.coral, fill: fieldTheme.color.coralSoft }
    case "LOW":
      return { label: copy.priorityLow, ink: fieldTheme.color.success, fill: fieldTheme.color.successSoft }
    default:
      return { label: copy.priorityMedium, ink: fieldTheme.color.amber, fill: fieldTheme.color.amberSoft }
  }
}

/**
 * Why a day is not a working day (audit M-10): the tenant's holiday name when
 * one exists, otherwise the localized day kind — never "WEEKEND" as sent.
 */
function dayOffReason(day: { nonWorkingReason?: string; calendarKind?: string }): string {
  if (day.nonWorkingReason) return day.nonWorkingReason
  if (day.calendarKind) return statusLabel((key) => i18next.t(key), "dayKind", day.calendarKind)
  return i18next.t("week.dayOff")
}

function dateFromKey(dateKey: string): Date | null {
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDayNumber(dateKey: string): string {
  const match = /^\d{4}-\d{2}-(\d{2})$/.exec(dateKey)
  return match ? String(Number(match[1])) : ""
}

function weekdayShort(dateKey: string, lang: string): string {
  const date = dateFromKey(dateKey)
  return date?.toLocaleDateString(lang, { weekday: "short", timeZone: "UTC" }) ?? ""
}

function formatFullDate(dateKey: string, lang: string): string {
  const date = dateFromKey(dateKey)
  return date ? upperFirst(formatLocalizedDate(date, lang, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }), lang) : ""
}

function localDateKey(now: Date = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function monthStartKey(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(0, 7)}-01` : value
}

function sameMonth(left: string, right: string): boolean {
  return left.slice(0, 7) === right.slice(0, 7)
}

function formatMonthTitle(anchor: string, lang: string): string {
  const date = dateFromKey(monthStartKey(anchor))
  return date ? upperFirst(formatLocalizedDate(date, lang, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }), lang) : ""
}

/** The sibling tab this screen can hand today over to. */
type WeekTabParams = { Route: undefined }

export default function WeekScreen() {
  const { t, i18n } = useTranslation()
  // `offline` here has only ever meant "the last request failed"; the radio
  // is a separate fact the sync store already publishes (audit B4/T7).
  const online = useSyncStatusStore((state) => state.online)
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const tabNavigation = useNavigation<NavigationProp<WeekTabParams>>()
  const { width, height } = useWindowDimensions()
  const tabBarPadding = useTabBarPadding()
  const headerTop = useHeaderTop()
  const myAgentId = useAuthStore((state) => state.agent?.id)
  const myAgentRole = useAuthStore((state) => state.agent?.role)
  const ownRoutePlanningPolicy = useBootstrapStore((state) => state.data?.policies.canPlanOwnRoutes === true)
  const canPlanOwnRoutes = String(myAgentRole).toUpperCase() === "AGENT"
    && ownRoutePlanningPolicy
  const [anchor, setAnchor] = useState(() => monthStartKey(localDateKey()))
  const [data, setData] = useState<WeekData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [offline, setOffline] = useState(false)
  const notice = cachedViewNotice({ online, requestFailed: offline })
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  // «по дням/неделям» (Zeytun 2026-11-13): the month grid, or the chosen
  // day's week as seven rows that name each day's stops.
  const [mode, setMode] = useState<"week" | "month">("month")
  const [repeatRouteId, setRepeatRouteId] = useState<string | null>(null)
  const scrollRef = useRef<ScrollView>(null)
  // Only the latest read may land: a quiet re-read of this month must not
  // overwrite the month the agent has paged to meanwhile.
  const latestRequest = useRef(0)

  const fetchMonth = useCallback(async (month: string) => {
    const request = ++latestRequest.current
    const scope = getOfflineScope(), session = useAuthStore.getState().agent
    const server = api.serverOrigin()
    const current = () => request === latestRequest.current && getOfflineScope() === scope
      && useAuthStore.getState().agent === session && api.serverOrigin() === server
    try {
      const identity = scope ? await api.getOfflineBootstrapBinding().catch(() => null) : null
      if (!current()) return
      const result = await loadCalendarMonth({ month, binding: identity && scope ? { ...identity, scope } : null,
        current, getWeek: start => api.getWeek(start), today: localDateKey() })
      if (result && current()) {
        setData(result.data)
        setOffline(result.stale)
      }
    } catch {
      if (current()) { setData(null); setOffline(true) }
    } finally {
      if (current()) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => () => { latestRequest.current++ }, [])

  useEffect(() => {
    fetchMonth(anchor)
  }, [anchor, fetchMonth])

  // Back from the planner the month is read again (agent's phone,
  // 2026-10-18: a route just saved for the 21st left the 21st empty until a
  // pull-to-refresh). Quietly: the month stays on screen, the chosen day stays
  // chosen. The first focus is the mount, which the effect above reads.
  const anchorRef = useRef(anchor)
  anchorRef.current = anchor
  const focusedBefore = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focusedBefore.current) {
      focusedBefore.current = true
      return
    }
    fetchMonth(anchorRef.current)
  }, [fetchMonth]))

  useEffect(() => {
    if (!data?.days.length) {
      setSelectedDate(null)
      return
    }
    // While another month loads, the days on screen are the old month's. A
    // week paged across the month's end (30 Nov → 7 Dec) is not in them, and
    // choosing again here moved the agent to 1 Dec — the same week, not the
    // next one. Choose once the new month is here.
    if (loading) return
    const selectedStillExists = data.days.some((day) => day.date === selectedDate && sameMonth(day.date, anchor))
    if (selectedStillExists) return
    const today = data.days.find((day) => day.isToday && sameMonth(day.date, anchor))
    const firstOfMonth = data.days.find((day) => day.date === monthStartKey(anchor))
    setSelectedDate((today ?? firstOfMonth ?? data.days[0]).date)
  }, [anchor, data, loading, selectedDate])

  const language = calendarLanguage(i18n.language)
  const copy = CALENDAR_COPY[language]
  const layout = calendarLayout(width)
  const tablet = layout === "tablet"
  // A phone on its side (384 dp): the header scrolls away with the week instead
  // of pinning 46% of the height above it (2026-09-14, no inner scroll). No
  // StatusBarBand here: the header is light, and in landscape the rail layout
  // already paints the green band under the clock.
  const short = isShortWindow(height)
  const touchTarget = tablet ? LAYOUT_TOUCH_TARGETS.expandedTablet : LAYOUT_TOUCH_TARGETS.compact
  const selectedDay = useMemo(
    () => data?.days.find((day) => day.date === selectedDate) ?? null,
    [data, selectedDate],
  )
  const currentMonth = Boolean(data?.today && sameMonth(data.today, anchor))

  const changeMonth = (offset: number) => {
    if (loading) return
    setLoading(true)
    setAnchor(shiftMonthKey(anchor, offset))
  }

  const weekDates = useMemo(() => weekOfDate(selectedDate ?? data?.today ?? localDateKey()), [selectedDate, data])
  const weekDays = useMemo(
    () => weekDates.flatMap((date) => data?.days.find((day) => day.date === date) ?? []),
    [weekDates, data],
  )

  const selectCalendarDay = (date: string) => {
    setSelectedDate(date)
    if (!sameMonth(date, anchor)) {
      setLoading(true)
      setAnchor(monthStartKey(date))
    }
  }

  const changeWeek = (offset: number) => {
    if (loading || !weekDates.length) return
    selectCalendarDay(shiftDateKey(selectedDate ?? weekDates[0], offset * 7))
  }

  const returnToToday = () => {
    if (data && currentMonth) {
      setSelectedDate(data.today)
      scrollRef.current?.scrollTo({ y: 0, animated: true })
      return
    }
    setLoading(true)
    setAnchor(monthStartKey(localDateKey()))
  }

  const retry = () => {
    setLoading(true)
    fetchMonth(anchor)
  }

  const openVisit = (id: string, name: string) => {
    navigation.navigate("VisitWorkspace", { visitId: id, name })
  }

  const openTask = (task: WeekTaskItem) => {
    navigation.navigate("TaskDetail", {
      task: { ...task, agentId: task.agentId ?? myAgentId ?? null },
    })
  }

  const routeSection = useRouteSection()
  const openTodayRoute = () => {
    // Inside «Маршрут» today's route is the other tab of the same screen.
    if (routeSection) routeSection.show("today")
    else tabNavigation.navigate("Route")
  }

  const openOwnRoutePlanner = () => {
    // The planner asks for the day after the clients (owner, 2026-10-17).
    // A day the agent moved to on the calendar is his answer already; the
    // calendar's own default, today, is not.
    const pickedDay = selectedDate && selectedDate !== data?.today ? selectedDate : null
    navigation.navigate("PlanningBuilder", {
      ...(pickedDay ? { initialDate: pickedDay } : {}),
      initialHorizon: 1,
    })
  }

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true)
        fetchMonth(anchor)
      }}
      tintColor={fieldTheme.color.primary}
      colors={[fieldTheme.color.primary]}
    />
  )

  // The month is «Маршрут» → «Месяц» since 2026-10-20 (owner-approved
  // mockup): the route's header with «+ Составить маршрут», then the month's
  // arrows on the canvas. Its «Сегодня» button went with it — beside a tab
  // called «Сегодня» it read as the same thing; the month's name takes the
  // agent back to today instead.
  const header = (
    <>
      <RouteSectionHeader
        subtitle={copy.subtitle}
        headerTop={headerTop}
        onPlan={canPlanOwnRoutes ? openOwnRoutePlanner : undefined}
      />
      <MonthNavigation
        range={mode === "week" ? formatWeekRange(weekDates, i18n.language) : formatMonthTitle(anchor, i18n.language)}
        todayLabel={t("week.today")}
        previousLabel={mode === "week" ? copy.previousWeekOnly : copy.previousWeek}
        nextLabel={mode === "week" ? copy.nextWeekOnly : copy.nextWeek}
        loading={loading}
        touchTarget={touchTarget}
        onPrevious={() => (mode === "week" ? changeWeek(-1) : changeMonth(-1))}
        onNext={() => (mode === "week" ? changeWeek(1) : changeMonth(1))}
        onToday={returnToToday}
      />
      <CalendarModeSwitch mode={mode} copy={copy} onChange={setMode} />
    </>
  )

  return (
    <View style={styles.container}>
      <LightScreenStatusBar />
      <RouteRepeatSheet
        routeId={repeatRouteId}
        today={localDateKey()}
        onClose={(created) => {
          setRepeatRouteId(null)
          if (created) fetchMonth(anchor)
        }}
      />
      {short ? null : header}

      {loading ? (
        <ShortWindowPage short={short} header={header}>
          <LoadingState title={copy.loadingTitle} body={copy.loadingBody} />
        </ShortWindowPage>
      ) : !data && offline ? (
        <ShortWindowPage short={short} header={header}>
          <StatePanel
            icon="cloud-offline-outline"
            title={copy.errorTitle}
            body={copy.errorBody}
            action={copy.retry}
            onAction={retry}
            touchTarget={touchTarget}
          />
        </ShortWindowPage>
      ) : !data || data.days.length === 0 ? (
        <ShortWindowPage short={short} header={header}>
          <StatePanel
            icon="calendar-clear-outline"
            title={copy.emptyWeekTitle}
            body={copy.emptyWeekBody}
            action={copy.retry}
            onAction={retry}
            touchTarget={touchTarget}
          />
        </ShortWindowPage>
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scroll,
            tablet && styles.scrollTablet,
            { paddingBottom: tabBarPadding },
          ]}
          refreshControl={refreshControl}
          showsVerticalScrollIndicator={false}
        >
          {short ? <View style={tablet ? styles.headerInScrollTablet : styles.headerInScroll}>{header}</View> : null}

          {notice !== "none" && (
            <OfflineNotice
              notice={notice}
              title={t(CACHED_VIEW_NOTICE_KEYS[notice])}
              body={notice === "offline" ? copy.staleBody : undefined}
            />
          )}

          {tablet ? (
            <View style={styles.tabletWorkspace}>
              <View style={styles.monthPane}>
                {mode === "week"
                  ? <WeekList days={weekDays} selectedDate={selectedDate} lang={i18n.language} copy={copy} t={t} onSelect={selectCalendarDay} />
                  : <MonthCalendar
                      days={data.days}
                      anchor={anchor}
                      selectedDate={selectedDate}
                      lang={i18n.language}
                      todayLabel={copy.todayMarker}
                      copy={copy}
                      tablet
                      onSelect={selectCalendarDay}
                    />}
          {canPlanOwnRoutes ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.planOwnRoute}
              accessibilityHint={copy.planOwnRouteHint}
              onPress={openOwnRoutePlanner}
              style={({ pressed }) => [styles.ownRoutePlanner, pressed && styles.pressed]}
            >
              <View style={styles.ownRoutePlannerIcon}>
                <Icon name="add-circle-outline" size={24} color={fieldTheme.color.primary} />
              </View>
              <View style={styles.ownRoutePlannerCopy}>
                <Text style={styles.ownRoutePlannerTitle}>{copy.planOwnRoute}</Text>
                <Text style={styles.ownRoutePlannerBody}>{copy.planOwnRouteHint}</Text>
              </View>
              <Icon name="chevron-forward" size={22} color={fieldTheme.color.primary} />
            </Pressable>
          ) : null}
                <WeekSummary data={data} title={copy.summary} t={t} tablet />
              </View>
              <View style={styles.dayDetail}>
                {selectedDay ? (
                  <DayDetail
                    day={selectedDay}
                    lang={i18n.language}
                    copy={copy}
                    t={t}
                    touchTarget={touchTarget}
                    onVisitPress={openVisit}
                    onTaskPress={openTask}
                    onRepeat={canPlanOwnRoutes ? setRepeatRouteId : undefined}
                  />
                ) : (
                  <Text style={styles.chooseDay}>{copy.chooseDay}</Text>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.phoneDays}>
              {mode === "week"
                ? <WeekList days={weekDays} selectedDate={selectedDate} lang={i18n.language} copy={copy} t={t} onSelect={selectCalendarDay} />
                : <MonthCalendar
                    days={data.days}
                    anchor={anchor}
                    selectedDate={selectedDate}
                    lang={i18n.language}
                    todayLabel={copy.todayMarker}
                    copy={copy}
                    tablet={false}
                    onSelect={selectCalendarDay}
                  />}
          {canPlanOwnRoutes ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.planOwnRoute}
              accessibilityHint={copy.planOwnRouteHint}
              onPress={openOwnRoutePlanner}
              style={({ pressed }) => [styles.ownRoutePlanner, pressed && styles.pressed]}
            >
              <View style={styles.ownRoutePlannerIcon}>
                <Icon name="add-circle-outline" size={24} color={fieldTheme.color.primary} />
              </View>
              <View style={styles.ownRoutePlannerCopy}>
                <Text style={styles.ownRoutePlannerTitle}>{copy.planOwnRoute}</Text>
                <Text style={styles.ownRoutePlannerBody}>{copy.planOwnRouteHint}</Text>
              </View>
              <Icon name="chevron-forward" size={22} color={fieldTheme.color.primary} />
            </Pressable>
          ) : null}
              {selectedDay ? (
                <PhoneDay
                  day={selectedDay}
                  lang={i18n.language}
                  copy={copy}
                  t={t}
                  touchTarget={touchTarget}
                  onVisitPress={openVisit}
                  onTaskPress={openTask}
                  onOpenRoute={openTodayRoute}
                  onRepeat={canPlanOwnRoutes ? setRepeatRouteId : undefined}
                />
              ) : (
                <Text style={styles.chooseDay}>{copy.chooseDay}</Text>
              )}
              <WeekSummary data={data} title={copy.summary} t={t} tablet={false} />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  )
}

function MonthNavigation({
  range,
  todayLabel,
  previousLabel,
  nextLabel,
  loading,
  touchTarget,
  onPrevious,
  onNext,
  onToday,
}: {
  range: string
  todayLabel: string
  previousLabel: string
  nextLabel: string
  loading: boolean
  touchTarget: number
  onPrevious: () => void
  onNext: () => void
  onToday: () => void
}) {
  return (
    <View style={styles.monthNavigation}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={previousLabel}
        disabled={loading || !range}
        onPress={onPrevious}
        style={({ pressed }) => [
          styles.navButton,
          { width: touchTarget, height: touchTarget },
          (loading || !range) && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <Icon name="chevron-back" size={22} color={fieldTheme.color.ink} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={range || todayLabel}
        accessibilityHint={todayLabel}
        disabled={loading || !range}
        onPress={onToday}
        style={({ pressed }) => [styles.rangeBlock, pressed && styles.pressed]}
      >
        <Text style={styles.rangeLabel}>{range || "—"}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={nextLabel}
        disabled={loading || !range}
        onPress={onNext}
        style={({ pressed }) => [
          styles.navButton,
          { width: touchTarget, height: touchTarget },
          (loading || !range) && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <Icon name="chevron-forward" size={22} color={fieldTheme.color.ink} />
      </Pressable>
    </View>
  )
}

function LoadingState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <View style={styles.stateIconSoft}>
        <ActivityIndicator size="large" color={fieldTheme.color.primary} />
      </View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateBody}>{body}</Text>
    </View>
  )
}

function StatePanel({ icon, title, body, action, onAction, touchTarget }: {
  icon: string
  title: string
  body: string
  action: string
  onAction: () => void
  touchTarget: number
}) {
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <View style={styles.stateIconSoft}>
        <Icon name={icon} size={30} color={fieldTheme.color.primary} />
      </View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateBody}>{body}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={onAction}
        style={({ pressed }) => [styles.primaryButton, { minHeight: touchTarget }, pressed && styles.pressed]}
      >
        <Icon name="refresh" size={19} color={fieldTheme.color.onColor} />
        <Text style={styles.primaryButtonText}>{action}</Text>
      </Pressable>
    </View>
  )
}

function OfflineNotice({ notice, title, body }: { notice: Exclude<CachedViewNotice, "none">; title: string; body?: string }) {
  return (
    <View style={styles.offlineNotice} accessibilityLiveRegion="polite">
      <View style={styles.offlineIcon}>
        <Icon name={notice === "offline" ? "cloud-offline-outline" : "alert-circle-outline"} size={20} color={fieldTheme.color.amber} />
      </View>
      <View style={styles.noticeCopy}>
        <Text style={styles.offlineTitle}>{title}</Text>
        {body ? <Text style={styles.offlineBody}>{body}</Text> : null}
      </View>
    </View>
  )
}

function WeekSummary({ data, title, t, tablet }: {
  data: WeekData
  title: string
  t: (key: string, options?: any) => string
  tablet: boolean
}) {
  return (
    <View style={styles.summarySection}>
      <Text style={styles.sectionEyebrow}>{title}</Text>
      <View style={[styles.summaryStrip, tablet && styles.summaryStripTablet]}>
        <SummaryMetric
          icon="checkmark-circle-outline"
          value={`${data.summary.visitsCompleted}/${data.summary.visits}`}
          label={t("week.statVisits")}
          color={fieldTheme.color.success}
          softColor={fieldTheme.color.successSoft}
        />
        <SummaryMetric
          icon="checkbox-outline"
          value={`${data.summary.tasksCompleted}/${data.summary.tasks}`}
          label={t("week.statTasks")}
          color={fieldTheme.color.blue}
          softColor={fieldTheme.color.blueSoft}
        />
        <SummaryMetric
          icon="analytics-outline"
          value={`${Math.round(data.summary.coveragePct)}%`}
          label={t("week.statCoverage")}
          color={fieldTheme.color.violet}
          softColor={fieldTheme.color.violetSoft}
        />
      </View>
    </View>
  )
}

function SummaryMetric({ icon, value, label, color, softColor }: {
  icon: string
  value: string
  label: string
  color: string
  softColor: string
}) {
  return (
    <View style={styles.summaryMetric}>
      <View style={[styles.metricIcon, { backgroundColor: softColor }]}>
        <Icon name={icon} size={19} color={color} />
      </View>
      <View style={styles.metricCopy}>
        <Text style={[styles.metricValue, { color }]}>{value}</Text>
        <Text style={styles.metricLabel}>{label}</Text>
      </View>
    </View>
  )
}

function formatWeekRange(dates: string[], lang: string): string {
  const first = dates.length ? dateFromKey(dates[0]) : null
  const last = dates.length ? dateFromKey(dates[dates.length - 1]) : null
  if (!first || !last) return ""
  const day = (date: Date) => formatLocalizedDate(date, lang, { day: "numeric", timeZone: "UTC" })
  const dayMonth = (date: Date) => formatLocalizedDate(date, lang, { day: "numeric", month: "long", timeZone: "UTC" })
  return first.getUTCMonth() === last.getUTCMonth()
    ? `${day(first)}–${dayMonth(last)}`
    : `${dayMonth(first)} – ${dayMonth(last)}`
}

function CalendarModeSwitch({ mode, copy, onChange }: {
  mode: "week" | "month"
  copy: Copy
  onChange: (mode: "week" | "month") => void
}) {
  return (
    <View style={styles.modeSwitch} accessibilityRole="tablist" accessibilityLabel={copy.modeLabel}>
      {(["week", "month"] as const).map((value) => {
        const active = mode === value
        return (
          <Pressable
            key={value}
            testID={`calendar-mode-${value}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(value)}
            style={({ pressed }) => [styles.modeButton, active && styles.modeButtonActive, pressed && styles.pressed]}
          >
            <Text style={[styles.modeText, active && styles.modeTextActive]}>
              {value === "week" ? copy.modeWeek : copy.modeMonth}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** Seven rows, Monday first: each day names its routes and the people on them. */
function WeekList({ days, selectedDate, lang, copy, t, onSelect }: {
  days: WeekDay[]
  selectedDate: string | null
  lang: string
  copy: Copy
  t: (key: string, options?: any) => string
  onSelect: (date: string) => void
}) {
  return (
    <View style={styles.weekList}>
      {days.map((day) => {
        const selected = day.date === selectedDate
        const routeLines = day.routes.map((route, index) => {
          const names = (route.stops ?? []).map((stop) => stop.name).filter(Boolean)
          const shown = names.slice(0, 3).join(", ")
          return {
            key: route.id || `${day.date}-${index}`,
            title: `${route.name || copy.routeShort} · ${t("week.stopsTemplate", { count: route.plannedStops })}`,
            people: names.length > 3 ? `${shown} +${names.length - 3}` : shown,
            status: route.status ? statusLabel((key) => t(key), "route", route.status) : "",
          }
        })
        const empty = routeLines.length === 0
        const emptyText = day.isWorkingDay ? copy.noRouteDay : dayOffReason(day)
        return (
          <Pressable
            key={day.date}
            testID="calendar-week-day"
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={[
              formatFullDate(day.date, lang),
              day.isToday ? copy.todayMarker : null,
              ...routeLines.map((line) => `${line.title}: ${line.people}`),
              empty ? emptyText : null,
            ].filter(Boolean).join(", ")}
            onPress={() => onSelect(day.date)}
            style={({ pressed }) => [styles.weekRow, selected && styles.weekRowSelected, pressed && styles.pressed]}
          >
            <View style={[styles.dateTile, day.isToday && styles.dateTileToday]}>
              <Text style={[styles.dateWeekday, day.isToday && styles.dateTextToday]}>{weekdayShort(day.date, lang)}</Text>
              <Text style={[styles.dateNumber, day.isToday && styles.dateTextToday]}>{formatDayNumber(day.date)}</Text>
            </View>
            <View style={styles.weekRowCopy}>
              {empty ? (
                <Text style={styles.weekRowEmpty}>{emptyText}</Text>
              ) : routeLines.map((line) => (
                <View key={line.key} style={styles.weekRoute}>
                  <Text style={styles.weekRouteTitle} numberOfLines={1}>{line.title}</Text>
                  {line.people ? <Text style={styles.weekRoutePeople} numberOfLines={2}>{line.people}</Text> : null}
                  {line.status ? <Text style={styles.routeStatusChip}>{line.status}</Text> : null}
                </View>
              ))}
              {day.tasksTotal > 0 ? (
                <Text style={styles.weekRowTasks}>{copy.tasksShort}: {day.tasksCompleted}/{day.tasksTotal}</Text>
              ) : null}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

function MonthCalendar({ days, anchor, selectedDate, lang, todayLabel, copy, tablet, onSelect }: {
  days: WeekDay[]
  anchor: string
  selectedDate: string | null
  lang: string
  todayLabel: string
  copy: Copy
  tablet: boolean
  onSelect: (date: string) => void
}) {
  const weekdayDays = days.slice(0, 7)
  return (
    <View style={[styles.monthCalendar, tablet && styles.monthCalendarTablet]}>
      <View style={styles.monthWeekdays}>
        {weekdayDays.map((day) => (
          <Text key={day.date} style={styles.monthWeekday} numberOfLines={1}>
            {weekdayShort(day.date, lang)}
          </Text>
        ))}
      </View>
      <View style={styles.monthGrid}>
        {days.map((day) => {
          const selected = day.date === selectedDate
          const current = sameMonth(day.date, anchor)
          const hasRoute = day.routeCount > 0 || day.plannedStops > 0
          const hasTasks = day.tasksTotal > 0
          const hasVisits = day.visitsTotal > 0
          const accessibilityLabel = [
            formatFullDate(day.date, lang),
            day.isToday ? todayLabel : null,
            `${copy.routeStops}: ${day.plannedStops}`,
            `${copy.visitsShort}: ${day.visitsTotal}`,
            `${copy.tasksShort}: ${day.tasksTotal}`,
          ].filter(Boolean).join(", ")
          return (
            <Pressable
              key={day.date}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={accessibilityLabel}
              onPress={() => onSelect(day.date)}
              style={({ pressed }) => [
                styles.monthCell,
                tablet && styles.monthCellTablet,
                !current && styles.monthCellOutside,
                selected && styles.monthCellSelected,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.monthCellTop}>
                <View style={[
                  styles.monthNumberTile,
                  day.isToday && !selected && styles.monthNumberToday,
                  selected && styles.monthNumberSelected,
                ]}>
                  <Text style={[
                    styles.monthNumber,
                    (day.isToday || selected) && styles.monthNumberEmphasis,
                  ]}>
                    {formatDayNumber(day.date)}
                  </Text>
                </View>
              </View>
              {tablet ? (
                <View style={styles.monthAgendaTablet}>
                  {day.routes.slice(0, 2).map((route, index) => (
                    <View key={route.id || `${day.date}-${index}`} style={styles.monthRouteRow}>
                      <View style={styles.monthRouteStripe} />
                      <Text style={styles.monthRouteName} numberOfLines={1}>
                        {route.name || copy.routeShort}
                      </Text>
                      <Text style={styles.monthRouteStops}>{route.plannedStops}</Text>
                    </View>
                  ))}
                  {day.routes.length > 2 ? (
                    <Text style={styles.monthRouteMore}>+{day.routes.length - 2} {copy.moreRoutes}</Text>
                  ) : null}
                  <View style={styles.monthSignalsTablet}>
                  {hasTasks ? (
                    <View style={[styles.monthSignal, styles.monthSignalTask]}>
                      <Icon name="checkbox-outline" size={12} color={fieldTheme.color.blue} />
                      <Text style={styles.monthSignalTaskText}>{day.tasksTotal}</Text>
                    </View>
                  ) : null}
                  {hasVisits ? (
                    <View style={[styles.monthSignal, styles.monthSignalVisit]}>
                      <Icon name="person-outline" size={12} color={fieldTheme.color.success} />
                      <Text style={styles.monthSignalVisitText}>{day.visitsTotal}</Text>
                    </View>
                  ) : null}
                  </View>
                </View>
              ) : (
                <View style={styles.monthAgendaPhone}>
                  {hasRoute ? (
                    <View style={styles.monthRouteCompact}>
                      <Text style={styles.monthRouteCompactText} numberOfLines={1}>
                        {copy.routeShort} · {day.plannedStops}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.monthDots}>
                    {hasTasks ? <View style={[styles.monthDot, styles.monthDotTask]} /> : null}
                    {hasVisits ? <View style={[styles.monthDot, styles.monthDotVisit]} /> : null}
                  </View>
                </View>
              )}
            </Pressable>
          )
        })}
      </View>
      <View style={styles.monthLegend}>
        <View style={styles.monthLegendItem}><View style={styles.monthLegendRoute} /><Text style={styles.monthLegendText}>{copy.routeShort}</Text></View>
        <View style={styles.monthLegendItem}><View style={[styles.monthDot, styles.monthDotTask]} /><Text style={styles.monthLegendText}>{copy.tasksShort}</Text></View>
        <View style={styles.monthLegendItem}><View style={[styles.monthDot, styles.monthDotVisit]} /><Text style={styles.monthLegendText}>{copy.visitsShort}</Text></View>
      </View>
    </View>
  )
}

function DayDetail({ day, lang, copy, t, touchTarget, onVisitPress, onTaskPress, onRepeat }: {
  day: WeekDay
  lang: string
  copy: Copy
  t: (key: string, options?: any) => string
  touchTarget: number
  onVisitPress: (id: string, name: string) => void
  onTaskPress: (task: WeekTaskItem) => void
  onRepeat?: (routeId: string) => void
}) {
  const hasAgenda = day.visits.length > 0 || day.tasks.length > 0
  return (
    <View>
      <Text style={styles.sectionEyebrow}>{copy.dayPlan}</Text>
      <View style={styles.detailHeadingRow}>
        <View style={[styles.largeDateTile, day.isToday && styles.dateTileToday]}>
          <Text style={[styles.largeDateNumber, day.isToday && styles.dateTextToday]}>{formatDayNumber(day.date)}</Text>
          <Text style={[styles.dateWeekday, day.isToday && styles.dateTextToday]}>{weekdayShort(day.date, lang)}</Text>
        </View>
        <View style={styles.detailHeadingCopy}>
          <Text style={styles.detailTitle}>{formatFullDate(day.date, lang)}</Text>
          <Text style={styles.detailSubtitle}>
            {day.isWorkingDay ? t("week.stopsTemplate", { count: day.plannedStops }) : dayOffReason(day)}
          </Text>
        </View>
        {day.isWorkingDay && day.routeStatus ? (
          <Text style={styles.routeStatusChip}>{statusLabel((key) => t(key), "route", day.routeStatus)}</Text>
        ) : null}
      </View>

      {day.isWorkingDay ? (
        <View style={styles.dayMetrics}>
          <DayMetric icon="navigate-outline" value={String(day.plannedStops)} label={copy.routeStops} />
          <DayMetric icon="checkmark-circle-outline" value={`${day.visitsCompleted}/${day.visitsTotal}`} label={copy.visitsDone} />
          <DayMetric icon="checkbox-outline" value={`${day.tasksCompleted}/${day.tasksTotal}`} label={copy.tasksDone} />
        </View>
      ) : hasAgenda ? (
        <DayOffNotice reason={dayOffReason(day)} />
      ) : (
        <DayOffState reason={dayOffReason(day)} />
      )}

      {(day.isWorkingDay || hasAgenda) && (
        <DayAgenda
          day={day}
          copy={copy}
          t={t}
          touchTarget={touchTarget}
          onVisitPress={onVisitPress}
          onTaskPress={onTaskPress}
          onRepeat={onRepeat}
        />
      )}
    </View>
  )
}

function PhoneDay({ day, lang, copy, t, touchTarget, onVisitPress, onTaskPress, onOpenRoute, onRepeat }: {
  day: WeekDay
  lang: string
  copy: Copy
  t: (key: string, options?: any) => string
  touchTarget: number
  onVisitPress: (id: string, name: string) => void
  onTaskPress: (task: WeekTaskItem) => void
  onOpenRoute: () => void
  onRepeat?: (routeId: string) => void
}) {
  const hasAgenda = day.visits.length > 0 || day.tasks.length > 0
  return (
    <View style={[styles.phoneDay, day.isToday && styles.phoneDayToday]}>
      <View style={styles.phoneDayHeading}>
        <View style={[styles.dateTile, day.isToday && styles.dateTileToday]}>
          <Text style={[styles.dateWeekday, day.isToday && styles.dateTextToday]}>{weekdayShort(day.date, lang)}</Text>
          <Text style={[styles.dateNumber, day.isToday && styles.dateTextToday]}>{formatDayNumber(day.date)}</Text>
        </View>
        <View style={styles.phoneDayTitleBlock}>
          <View style={styles.daySelectorTitleRow}>
            <Text style={styles.phoneDayTitle}>{formatFullDate(day.date, lang)}</Text>
            {day.isToday && <Text style={styles.todayTag}>{copy.todayMarker}</Text>}
          </View>
          <Text style={styles.phoneDaySubtitle}>
            {day.isWorkingDay ? t("week.stopsTemplate", { count: day.plannedStops }) : dayOffReason(day)}
          </Text>
        </View>
        {day.isWorkingDay && day.routeStatus ? (
          <Text style={styles.routeStatusChip}>{statusLabel((key) => t(key), "route", day.routeStatus)}</Text>
        ) : null}
      </View>

      {day.isToday && day.routeCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={onOpenRoute}
          style={({ pressed }) => [styles.openRouteButton, { minHeight: touchTarget }, pressed && styles.pressed]}
        >
          <Icon name="navigate-outline" size={19} color={fieldTheme.color.primaryStrong} />
          <Text style={styles.openRouteText}>{copy.openRoute}</Text>
          <Icon name="chevron-forward" size={19} color={fieldTheme.color.primaryStrong} />
        </Pressable>
      ) : null}

      {day.isWorkingDay ? (
        <View style={styles.phoneMetrics}>
          <CompactMetric icon="navigate-outline" value={String(day.plannedStops)} label={copy.routeStops} />
          <CompactMetric icon="checkmark-circle-outline" value={`${day.visitsCompleted}/${day.visitsTotal}`} label={copy.visitsDone} />
          <CompactMetric icon="checkbox-outline" value={`${day.tasksCompleted}/${day.tasksTotal}`} label={copy.tasksDone} />
        </View>
      ) : hasAgenda ? (
        <DayOffNotice reason={dayOffReason(day)} compact />
      ) : (
        <Text style={styles.dayOffText}>{dayOffReason(day)}</Text>
      )}

      {(day.isWorkingDay || hasAgenda) && (
        <DayAgenda
          day={day}
          copy={copy}
          t={t}
          touchTarget={touchTarget}
          onVisitPress={onVisitPress}
          onTaskPress={onTaskPress}
          onRepeat={onRepeat}
          compact
        />
      )}
    </View>
  )
}

function DayMetric({ icon, value, label }: { icon: string; value: string; label: string }) {
  return (
    <View style={styles.dayMetric}>
      <Icon name={icon} size={20} color={fieldTheme.color.primary} />
      <Text style={styles.dayMetricValue}>{value}</Text>
      <Text style={styles.dayMetricLabel}>{label}</Text>
    </View>
  )
}

function CompactMetric({ icon, value, label }: { icon: string; value: string; label: string }) {
  return (
    <View style={styles.compactMetric}>
      <View style={styles.compactMetricTop}>
        <Icon name={icon} size={17} color={fieldTheme.color.primary} />
        <Text style={styles.compactMetricValue}>{value}</Text>
      </View>
      <Text style={styles.compactMetricLabel}>{label}</Text>
    </View>
  )
}

function DayAgenda({ day, copy, t, touchTarget, onVisitPress, onTaskPress, onRepeat, compact = false }: {
  day: WeekDay
  copy: Copy
  t: (key: string, options?: any) => string
  touchTarget: number
  onVisitPress: (id: string, name: string) => void
  onTaskPress: (task: WeekTaskItem) => void
  /** «Повторить маршрут» (Zeytun 2026-11-13) for the agent's own routes of the day. */
  onRepeat?: (routeId: string) => void
  compact?: boolean
}) {
  const { stops, offRouteVisits } = dayRouteAgenda(day)
  const agendaEmpty = day.visitsTotal === 0
    && day.tasksTotal === 0
    && day.visits.length === 0
    && day.tasks.length === 0
    && stops.length === 0
  // A day with a planned route is not an empty day. Its metrics row already
  // says how many stops the route has; saying "nothing is planned" underneath
  // contradicted it. Measured on the phone 2026-09-13: 14 September showed
  // "Planlaşdırılıb · 2 nöqtə" and "Bu gün üçün plan yoxdur" in one card.
  if (agendaEmpty && day.plannedStops > 0) return null
  if (agendaEmpty) {
    return (
      <View style={[styles.agendaEmpty, compact && styles.agendaEmptyCompact]}>
        <Icon name="calendar-clear-outline" size={22} color={fieldTheme.color.inkMuted} />
        <View style={styles.noticeCopy}>
          <Text style={styles.visitEmptyTitle}>{copy.noAgenda}</Text>
          <Text style={styles.visitEmptyBody}>{copy.noAgendaBody}</Text>
        </View>
      </View>
    )
  }
  // The day's route comes first, stop by stop — a future day included
  // (Zeytun 2026-11-13). A visit made at a stop opens from its stop; the
  // visits list below keeps only the visits made off the route.
  return (
    <>
      {stops.length > 0 ? (
        <AgendaSection
          icon="navigate-outline"
          label={copy.routeShort}
          count={stops.length}
          compact={compact}
        >
          <StopList
            stops={stops}
            copy={copy}
            touchTarget={touchTarget}
            onVisitPress={onVisitPress}
            compact={compact}
          />
          {onRepeat ? day.routes.filter((route) => route.own && route.plannedStops > 0).map((route, index, own) => (
            <Pressable
              key={route.id}
              testID="calendar-route-repeat"
              accessibilityRole="button"
              onPress={() => onRepeat(route.id)}
              style={({ pressed }) => [styles.repeatButton, { minHeight: touchTarget }, pressed && styles.pressed]}
            >
              <Icon name="repeat" size={19} color={fieldTheme.color.primaryStrong} />
              <Text style={styles.repeatButtonText} numberOfLines={1}>
                {own.length > 1 && route.name ? `${t("routeRepeat.button")} · ${route.name}` : t("routeRepeat.button")}
              </Text>
            </Pressable>
          )) : null}
        </AgendaSection>
      ) : null}
      {stops.length === 0 || offRouteVisits.length > 0 ? (
        <AgendaSection
          icon="checkmark-circle-outline"
          label={stops.length > 0 ? copy.offRouteVisits : copy.visitsShort}
          count={stops.length > 0 ? offRouteVisits.length : day.visitsTotal}
          compact={compact}
        >
          <VisitList
            visits={stops.length > 0 ? offRouteVisits : day.visits}
            copy={copy}
            touchTarget={touchTarget}
            onVisitPress={onVisitPress}
            compact={compact}
          />
        </AgendaSection>
      ) : null}
      <AgendaSection
        icon="checkbox-outline"
        label={copy.tasksShort}
        count={day.tasksTotal}
        compact={compact}
      >
        <TaskList
          tasks={day.tasks}
          copy={copy}
          touchTarget={touchTarget}
          onTaskPress={onTaskPress}
          compact={compact}
        />
      </AgendaSection>
    </>
  )
}

function AgendaSection({ icon, label, count, compact, children }: {
  icon: string
  label: string
  count: number
  compact: boolean
  children: React.ReactNode
}) {
  return (
    <View style={[styles.agendaSection, compact && styles.agendaSectionCompact]}>
      <View style={styles.agendaHeading}>
        <Icon name={icon} size={18} color={fieldTheme.color.primary} />
        <Text style={styles.agendaHeadingText}>{label}</Text>
        <View style={styles.agendaCount}>
          <Text style={styles.agendaCountText}>{count}</Text>
        </View>
      </View>
      {children}
    </View>
  )
}

function TaskList({ tasks, copy, touchTarget, onTaskPress, compact = false }: {
  tasks: WeekTaskItem[]
  copy: Copy
  touchTarget: number
  onTaskPress: (task: WeekTaskItem) => void
  compact?: boolean
}) {
  if (tasks.length === 0) {
    return (
      <View style={[styles.visitEmpty, compact && styles.visitEmptyCompact]}>
        <Icon name="checkbox-outline" size={22} color={fieldTheme.color.inkMuted} />
        <View style={styles.noticeCopy}>
          <Text style={styles.visitEmptyTitle}>{copy.noTasks}</Text>
          {!compact && <Text style={styles.visitEmptyBody}>{copy.noTasksBody}</Text>}
        </View>
      </View>
    )
  }

  return (
    <View style={styles.visitList}>
      {tasks.map((task) => {
        const status = taskStatusPresentation(task, copy)
        const priority = taskPriorityPresentation(task.priority, copy)
        const title = task.title || copy.untitledTask
        const customerName = task.customer?.name || null
        return (
          <Pressable
            key={task.id}
            accessibilityRole="button"
            accessibilityLabel={[
              copy.openTask,
              title,
              status.label,
              priority.label,
              customerName,
            ].filter(Boolean).join(", ")}
            onPress={() => onTaskPress(task)}
            style={({ pressed }) => [
              styles.taskRow,
              { minHeight: touchTarget },
              pressed && styles.visitRowPressed,
            ]}
          >
            <View style={[styles.taskStatusIcon, { backgroundColor: status.fill }]}>
              <Icon name={status.icon} size={21} color={status.ink} />
            </View>
            <View style={styles.visitCopy}>
              <Text style={styles.taskTitle} numberOfLines={2}>{title}</Text>
              {task.description ? (
                <Text style={styles.taskDescription} numberOfLines={compact ? 1 : 2}>{task.description}</Text>
              ) : null}
              <View style={styles.taskSignals}>
                <View style={[styles.taskSignal, { backgroundColor: status.fill }]}>
                  <Text style={[styles.taskSignalText, { color: status.ink }]}>{status.label}</Text>
                </View>
                <View style={[styles.taskSignal, { backgroundColor: priority.fill }]}>
                  <Icon name="flag-outline" size={13} color={priority.ink} />
                  <Text style={[styles.taskSignalText, { color: priority.ink }]}>{copy.priorityLabel}: {priority.label}</Text>
                </View>
              </View>
              {customerName ? (
                <View style={styles.taskCustomer}>
                  <Icon name="business-outline" size={14} color={fieldTheme.color.inkMuted} />
                  <Text style={styles.taskCustomerText} numberOfLines={1}>{copy.client}: {customerName}</Text>
                </View>
              ) : null}
            </View>
            <Icon name="chevron-forward" size={20} color={fieldTheme.color.inkMuted} />
          </Pressable>
        )
      })}
    </View>
  )
}

function stopPresentation(status: string, copy: Copy) {
  switch (status.toUpperCase()) {
    case "VISITED":
      return { label: copy.stopVisited, icon: "checkmark-circle", ink: fieldTheme.color.success }
    case "MISSED":
      return { label: copy.stopMissed, icon: "close-circle-outline", ink: fieldTheme.color.danger }
    default:
      return { label: copy.stopPlanned, icon: "time-outline", ink: fieldTheme.color.blue }
  }
}

function StopList({ stops, copy, touchTarget, onVisitPress, compact = false }: {
  stops: DayStopRow[]
  copy: Copy
  touchTarget: number
  onVisitPress: (id: string, name: string) => void
  compact?: boolean
}) {
  const timezone = useBootstrapStore((state) => state.data?.timezone)
  return (
    <View style={styles.visitList}>
      {stops.map(({ key, stop, visit }, index) => {
        const presentation = stopPresentation(stop.status, copy)
        const time = planningTimeLabel(stop.plannedTime, timezone)
        const name = stop.name || copy.client
        const body = (
          <>
            <Text style={styles.stopOrder}>{index + 1}</Text>
            <View style={styles.visitCopy}>
              <Text style={styles.visitName} numberOfLines={2}>{name}</Text>
              {stop.place ? <Text style={styles.stopPlace} numberOfLines={1}>{stop.place}</Text> : null}
              <View style={styles.stopStatusRow}>
                <Icon name={presentation.icon} size={15} color={presentation.ink} />
                <Text style={[styles.visitStatus, { color: presentation.ink }]}>
                  {time ? `${time} · ${presentation.label}` : presentation.label}
                </Text>
              </View>
            </View>
          </>
        )
        return visit ? (
          <Pressable
            key={key}
            testID="calendar-route-stop"
            accessibilityRole="button"
            accessibilityLabel={`${copy.openVisit}: ${name}`}
            onPress={() => onVisitPress(visit.id, visit.name || name)}
            style={({ pressed }) => [
              styles.visitRow,
              compact && styles.visitRowCompact,
              { minHeight: touchTarget },
              pressed && styles.visitRowPressed,
            ]}
          >
            {body}
            <Icon name="chevron-forward" size={20} color={fieldTheme.color.inkMuted} />
          </Pressable>
        ) : (
          <View
            key={key}
            testID="calendar-route-stop"
            accessible
            accessibilityLabel={[name, stop.place, time, presentation.label].filter(Boolean).join(", ")}
            style={[styles.visitRow, compact && styles.visitRowCompact, { minHeight: touchTarget }]}
          >
            {body}
          </View>
        )
      })}
    </View>
  )
}

function VisitList({ visits, copy, touchTarget, onVisitPress, compact = false }: {
  visits: WeekDay["visits"]
  copy: Copy
  touchTarget: number
  onVisitPress: (id: string, name: string) => void
  compact?: boolean
}) {
  if (visits.length === 0) {
    return (
      <View style={[styles.visitEmpty, compact && styles.visitEmptyCompact]}>
        <Icon name="calendar-clear-outline" size={22} color={fieldTheme.color.inkMuted} />
        <View style={styles.noticeCopy}>
          <Text style={styles.visitEmptyTitle}>{copy.noVisits}</Text>
          {!compact && <Text style={styles.visitEmptyBody}>{copy.noVisitsBody}</Text>}
        </View>
      </View>
    )
  }

  return (
    <View style={styles.visitList}>
      {visits.map((visit) => {
        const completed = visit.status === "CHECKED_OUT"
        return (
          <Pressable
            key={visit.id}
            accessibilityRole="button"
            accessibilityLabel={`${copy.openVisit}: ${visit.name}`}
            onPress={() => onVisitPress(visit.id, visit.name)}
            style={({ pressed }) => [
              styles.visitRow,
              compact && styles.visitRowCompact,
              { minHeight: touchTarget },
              pressed && styles.visitRowPressed,
            ]}
          >
            <Icon
              name={completed ? "checkmark-circle" : "time-outline"}
              size={21}
              color={completed ? fieldTheme.color.success : fieldTheme.color.blue}
            />
            <View style={styles.visitCopy}>
              <Text style={styles.visitName} numberOfLines={2}>{visit.name || copy.openVisit}</Text>
              <Text style={[styles.visitStatus, completed && styles.visitStatusDone]}>
                {completed ? copy.completed : copy.planned}
              </Text>
            </View>
            <Icon name="chevron-forward" size={20} color={fieldTheme.color.inkMuted} />
          </Pressable>
        )
      })}
    </View>
  )
}

function DayOffNotice({ reason, compact = false }: { reason: string; compact?: boolean }) {
  return (
    <View style={[styles.dayOffNotice, compact && styles.dayOffNoticeCompact]}>
      <Icon name="moon-outline" size={20} color={fieldTheme.color.inkMuted} />
      <Text style={styles.dayOffNoticeText}>{reason}</Text>
    </View>
  )
}

function DayOffState({ reason }: { reason: string }) {
  return (
    <View style={styles.dayOffState}>
      <Icon name="moon-outline" size={24} color={fieldTheme.color.inkMuted} />
      <Text style={styles.dayOffStateText}>{reason}</Text>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  // The month's arrows under the route's header, on the canvas like the month itself.
  monthNavigation: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    paddingHorizontal: fieldTheme.space.lg,
    paddingTop: fieldTheme.space.md,
  },
  navButton: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.surface,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
  },
  rangeBlock: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" },
  rangeLabel: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "600" },
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },
  disabled: { opacity: 0.4 },
  scroll: { padding: fieldTheme.space.lg },
  scrollTablet: { width: "100%", maxWidth: 1180, alignSelf: "center", padding: fieldTheme.space.xl },
  // The header inside the padded scroll: full bleed, and the padding it cancels
  // above the content comes back below it.
  headerInScroll: { marginHorizontal: -fieldTheme.space.lg, marginTop: -fieldTheme.space.lg, marginBottom: fieldTheme.space.lg },
  headerInScrollTablet: { marginHorizontal: -fieldTheme.space.xl, marginTop: -fieldTheme.space.xl, marginBottom: fieldTheme.space.xl },
  center: { flex: 1, minHeight: 300, justifyContent: "center", alignItems: "center", padding: fieldTheme.space.xl },
  stateIconSoft: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  stateTitle: { color: fieldTheme.color.ink, fontSize: 20, lineHeight: 26, fontWeight: "700", textAlign: "center", marginTop: fieldTheme.space.lg },
  stateBody: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 22, textAlign: "center", maxWidth: 430, marginTop: fieldTheme.space.sm },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
    paddingHorizontal: fieldTheme.space.xl,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.primary,
    marginTop: fieldTheme.space.xl,
  },
  primaryButtonText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "500" },
  offlineNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.md,
    padding: fieldTheme.space.md,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.surface,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    borderLeftWidth: 4,
    borderLeftColor: fieldTheme.color.amber,
    marginBottom: fieldTheme.space.lg,
  },
  offlineIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: fieldTheme.color.surface,
  },
  noticeCopy: { flex: 1 },
  offlineTitle: { color: fieldTheme.color.amber, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  offlineBody: { color: fieldTheme.color.ink, fontSize: 13, lineHeight: 19, marginTop: 2 },
  ownRoutePlanner: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.md,
    padding: fieldTheme.space.md,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.md,
    marginBottom: fieldTheme.space.lg,
  },
  ownRoutePlannerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: fieldTheme.color.surface,
  },
  ownRoutePlannerCopy: { flex: 1, minWidth: 0 },
  ownRoutePlannerTitle: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  ownRoutePlannerBody: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  summarySection: { marginBottom: fieldTheme.space.xl },
  sectionEyebrow: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16, fontWeight: "500", letterSpacing: 0.7, marginBottom: fieldTheme.space.sm },
  summaryStrip: {
    flexDirection: "row",
    gap: fieldTheme.space.sm,
    padding: fieldTheme.space.md,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  summaryStripTablet: { flexDirection: "row" },
  summaryMetric: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, paddingHorizontal: fieldTheme.space.xs },
  metricIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  metricCopy: { flex: 1 },
  metricValue: { fontSize: 17, lineHeight: 21, fontWeight: "700" },
  metricLabel: { color: fieldTheme.color.inkMuted, fontSize: 11, lineHeight: 14, fontWeight: "600", marginTop: 1 },
  tabletWorkspace: { flexDirection: "column", gap: fieldTheme.space.lg },
  monthPane: { width: "100%" },
  monthCalendar: {
    overflow: "hidden",
    marginHorizontal: -10,
    marginBottom: fieldTheme.space.lg,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  monthCalendarTablet: { marginHorizontal: 0 },
  monthWeekdays: { flexDirection: "row", backgroundColor: fieldTheme.color.surfaceStrong },
  monthWeekday: {
    width: "14.285714%",
    paddingVertical: 8,
    color: fieldTheme.color.inkMuted,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  monthGrid: { flexDirection: "row", flexWrap: "wrap" },
  monthCell: {
    width: "14.285714%",
    minHeight: 76,
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 5,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderColor: fieldTheme.color.border,
    backgroundColor: fieldTheme.color.surface,
  },
  monthCellTablet: { minHeight: 112, alignItems: "stretch", paddingHorizontal: 5, paddingVertical: 6 },
  monthCellOutside: { opacity: 0.42 },
  monthCellSelected: { backgroundColor: fieldTheme.color.primarySoft },
  monthCellTop: { minHeight: 30, alignItems: "center", justifyContent: "center" },
  monthNumberTile: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  monthNumberToday: { backgroundColor: fieldTheme.color.coralFill },
  monthNumberSelected: { backgroundColor: fieldTheme.color.primary },
  monthNumber: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 18, fontWeight: "700" },
  monthNumberEmphasis: { color: fieldTheme.color.onColor },
  monthAgendaPhone: { width: "100%", minHeight: 30, alignItems: "stretch", justifyContent: "flex-end", gap: 4, paddingHorizontal: 2 },
  monthRouteCompact: { minHeight: 17, justifyContent: "center", paddingHorizontal: 3, borderRadius: 3, backgroundColor: fieldTheme.color.primary },
  monthRouteCompactText: { color: fieldTheme.color.onColor, fontSize: 8, lineHeight: 11, fontWeight: "700" },
  monthDots: { minHeight: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 },
  monthDot: { width: 6, height: 6, borderRadius: 3 },
  monthDotTask: { backgroundColor: fieldTheme.color.blue },
  monthDotVisit: { backgroundColor: fieldTheme.color.success },
  monthAgendaTablet: { minHeight: 66, justifyContent: "flex-end", gap: 3 },
  monthRouteRow: { minHeight: 20, flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 4, borderRadius: 4, overflow: "hidden", backgroundColor: fieldTheme.color.primarySoft },
  monthRouteStripe: { alignSelf: "stretch", width: 3, backgroundColor: fieldTheme.color.primary },
  monthRouteName: { flex: 1, minWidth: 0, color: fieldTheme.color.primaryStrong, fontSize: 9, lineHeight: 12, fontWeight: "500" },
  monthRouteStops: { color: fieldTheme.color.primaryStrong, fontSize: 9, lineHeight: 12, fontWeight: "700" },
  monthRouteMore: { color: fieldTheme.color.primaryStrong, fontSize: 8, lineHeight: 10, fontWeight: "500", paddingLeft: 6 },
  monthSignalsTablet: { minHeight: 22, flexDirection: "row", flexWrap: "wrap", alignContent: "center", gap: 3 },
  monthSignal: { minHeight: 22, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 5, borderRadius: fieldTheme.radius.pill },
  monthSignalTask: { backgroundColor: fieldTheme.color.blueSoft },
  monthSignalVisit: { backgroundColor: fieldTheme.color.successSoft },
  monthSignalTaskText: { color: fieldTheme.color.blue, fontSize: 9, fontWeight: "700" },
  monthSignalVisitText: { color: fieldTheme.color.success, fontSize: 9, fontWeight: "700" },
  monthLegend: { minHeight: 34, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 8, borderTopWidth: 1, borderColor: fieldTheme.color.border },
  monthLegendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  monthLegendRoute: { width: 14, height: 7, borderRadius: 2, backgroundColor: fieldTheme.color.primary },
  monthLegendText: { color: fieldTheme.color.inkMuted, fontSize: 10, lineHeight: 14, fontWeight: "700" },
  dayDetail: {
    flex: 1,
    minWidth: 0,
    minHeight: 460,
    padding: fieldTheme.space.xl,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  chooseDay: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 22, textAlign: "center", marginTop: 120 },
  daySelector: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.md,
    padding: fieldTheme.space.sm,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.md,
  },
  daySelectorSelected: { backgroundColor: fieldTheme.color.primarySoft, borderWidth: 1, borderColor: fieldTheme.color.primary },
  dateTile: { width: 52, minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.sm, backgroundColor: fieldTheme.color.surfaceStrong },
  dateTileToday: { backgroundColor: fieldTheme.color.primary },
  dateWeekday: { color: fieldTheme.color.inkMuted, fontSize: 10, lineHeight: 13, fontWeight: "500" },
  dateNumber: { color: fieldTheme.color.ink, fontSize: 21, lineHeight: 25, fontWeight: "700" },
  dateTextToday: { color: fieldTheme.color.onColor },
  daySelectorCopy: { flex: 1, minWidth: 0 },
  daySelectorTitleRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  daySelectorTitle: { flex: 1, minWidth: 0, color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  daySelectorMeta: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  // Words in the colour of their meaning, no pale pill under them (owner's rule, 2026-10-18).
  todayTag: { color: fieldTheme.color.primary, fontSize: 12, lineHeight: 15, fontWeight: "500" },
  detailHeadingRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.lg },
  largeDateTile: { width: 72, height: 72, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surfaceStrong },
  largeDateNumber: { color: fieldTheme.color.ink, fontSize: 30, lineHeight: 34, fontWeight: "700" },
  detailHeadingCopy: { flex: 1 },
  detailTitle: { color: fieldTheme.color.ink, fontSize: 22, lineHeight: 28, fontWeight: "700" },
  detailSubtitle: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, marginTop: fieldTheme.space.xs },
  dayMetrics: { flexDirection: "row", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.xl },
  dayMetric: { flex: 1, minHeight: 106, justifyContent: "center", padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border },
  dayMetricValue: { color: fieldTheme.color.ink, fontSize: 20, lineHeight: 24, fontWeight: "700", marginTop: fieldTheme.space.sm },
  dayMetricLabel: { color: fieldTheme.color.inkMuted, fontSize: 11, lineHeight: 16, fontWeight: "600", marginTop: 2 },
  phoneDays: { gap: fieldTheme.space.md },
  repeatButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: fieldTheme.space.xs, marginTop: fieldTheme.space.sm, paddingHorizontal: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.surface },
  repeatButtonText: { flexShrink: 1, color: fieldTheme.color.primaryStrong, fontSize: 15, fontWeight: "700" },
  modeSwitch: { flexDirection: "row", gap: fieldTheme.space.xs, marginHorizontal: fieldTheme.space.lg, marginBottom: fieldTheme.space.sm, padding: 3, borderRadius: fieldTheme.radius.sm, backgroundColor: fieldTheme.color.surfaceStrong },
  modeButton: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.sm - 2 },
  modeButtonActive: { backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.primary },
  modeText: { color: fieldTheme.color.inkMuted, fontSize: 15, fontWeight: "600" },
  modeTextActive: { color: fieldTheme.color.primaryStrong, fontWeight: "700" },
  weekList: { gap: fieldTheme.space.sm },
  weekRow: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md, padding: fieldTheme.space.sm, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  weekRowSelected: { borderColor: fieldTheme.color.primary, borderWidth: 2 },
  weekRowCopy: { flex: 1, minWidth: 0, gap: fieldTheme.space.xs, paddingTop: 2 },
  weekRowEmpty: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 19, paddingTop: fieldTheme.space.sm },
  weekRoute: { gap: 1 },
  weekRouteTitle: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  weekRoutePeople: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18 },
  weekRowTasks: { color: fieldTheme.color.blue, fontSize: 12, lineHeight: 16, fontWeight: "600" },
  weekStrip: { flexDirection: "row", gap: fieldTheme.space.xs },
  routeStatusChip: { color: fieldTheme.color.primaryStrong, fontSize: 12, lineHeight: 15, fontWeight: "500" },
  openRouteButton: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, paddingHorizontal: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.surface },
  openRouteText: { flex: 1, color: fieldTheme.color.primaryStrong, fontSize: 14, fontWeight: "500" },
  stripDay: {
    flex: 1,
    minWidth: 0,
    minHeight: LAYOUT_TOUCH_TARGETS.compact,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: fieldTheme.space.xs,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1,
    borderColor: "transparent",
  },
  stripDaySelected: { borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.primarySoft },
  stripWeekday: { color: fieldTheme.color.inkMuted, fontSize: 10, lineHeight: 13, fontWeight: "500" },
  stripTextSelected: { color: fieldTheme.color.primary },
  stripNumberTile: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15 },
  stripNumberTileToday: { backgroundColor: fieldTheme.color.primary },
  stripNumber: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 21, fontWeight: "700" },
  stripDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "transparent" },
  stripDotPlanned: { backgroundColor: fieldTheme.color.primary },
  phoneDay: { padding: fieldTheme.space.md, ...fieldTheme.card, borderRadius: fieldTheme.radius.lg },
  phoneDayToday: { borderWidth: 1.5, borderColor: fieldTheme.color.primary },
  phoneDayHeading: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  phoneDayTitleBlock: { flex: 1, minWidth: 0 },
  phoneDayTitle: { flex: 1, color: fieldTheme.color.ink, fontSize: 16, lineHeight: 21, fontWeight: "700" },
  phoneDaySubtitle: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  phoneMetrics: { flexDirection: "row", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.md },
  compactMetric: { flex: 1, minHeight: 68, justifyContent: "center", paddingHorizontal: fieldTheme.space.sm, paddingVertical: fieldTheme.space.sm, borderRadius: fieldTheme.radius.sm, borderWidth: 1, borderColor: fieldTheme.color.border },
  compactMetricTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  compactMetricValue: { color: fieldTheme.color.ink, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  compactMetricLabel: { color: fieldTheme.color.inkMuted, fontSize: 9, lineHeight: 12, fontWeight: "600", marginTop: 3 },
  agendaSection: { marginTop: fieldTheme.space.xl, gap: fieldTheme.space.sm },
  agendaSectionCompact: { marginTop: fieldTheme.space.lg },
  agendaEmpty: { minHeight: 82, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surfaceStrong, marginTop: fieldTheme.space.xl },
  agendaEmptyCompact: { marginTop: fieldTheme.space.lg },
  agendaHeading: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  agendaHeadingText: { flex: 1, color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  agendaCount: { minWidth: 28, height: 24, alignItems: "center", justifyContent: "center" },
  agendaCountText: { color: fieldTheme.color.primary, fontSize: 11, lineHeight: 15, fontWeight: "700" },
  visitList: { gap: fieldTheme.space.sm },
  visitRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, paddingHorizontal: fieldTheme.space.md, paddingVertical: fieldTheme.space.sm, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.border },
  visitRowCompact: { marginTop: 0 },
  visitRowPressed: { backgroundColor: fieldTheme.color.primarySoft, borderColor: fieldTheme.color.primary },
  visitCopy: { flex: 1, minWidth: 0 },
  visitName: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  visitStatus: { color: fieldTheme.color.blue, fontSize: 11, lineHeight: 15, fontWeight: "700", marginTop: 2 },
  stopOrder: { width: 24, height: 24, borderRadius: 12, overflow: "hidden", textAlign: "center", lineHeight: 24, fontSize: 12, fontWeight: "700", color: fieldTheme.color.primaryStrong, backgroundColor: fieldTheme.color.surfaceStrong },
  stopPlace: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16, marginTop: 1 },
  stopStatusRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  visitStatusDone: { color: fieldTheme.color.success },
  visitEmpty: { minHeight: 82, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surfaceStrong },
  visitEmptyCompact: { minHeight: 56 },
  visitEmptyTitle: { color: fieldTheme.color.ink, fontSize: 13, lineHeight: 18, fontWeight: "500" },
  visitEmptyBody: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  taskRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.border },
  taskStatusIcon: { width: 40, height: 40, flexShrink: 0, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  taskTitle: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  taskDescription: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 3 },
  taskSignals: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: fieldTheme.space.sm },
  taskSignal: { minHeight: 26, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderRadius: fieldTheme.radius.pill },
  taskSignalText: { fontSize: 10, lineHeight: 14, fontWeight: "500" },
  taskCustomer: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: fieldTheme.space.sm },
  taskCustomerText: { flex: 1, color: fieldTheme.color.inkMuted, fontSize: 11, lineHeight: 15, fontWeight: "600" },
  dayOffText: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, fontWeight: "600", marginTop: fieldTheme.space.md },
  dayOffNotice: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, paddingHorizontal: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surfaceStrong, marginTop: fieldTheme.space.xl },
  dayOffNoticeCompact: { marginTop: fieldTheme.space.md },
  dayOffNoticeText: { flex: 1, color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, fontWeight: "700" },
  dayOffState: { minHeight: 180, alignItems: "center", justifyContent: "center", gap: fieldTheme.space.md, marginTop: fieldTheme.space.xl, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surfaceStrong },
  dayOffStateText: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 22, fontWeight: "700" },
}))
