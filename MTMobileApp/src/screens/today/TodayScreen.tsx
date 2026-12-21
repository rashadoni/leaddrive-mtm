import AttendanceQrScanner from '../../components/AttendanceQrScanner'
import AttendanceQrReceipt from '../../components/AttendanceQrReceipt'
import {useAttendanceQr} from '../../hooks/useAttendanceQr'
import {guardAttendanceQr} from '../../services/attendance-qr'
import AttendanceInstallationCard from '../../components/AttendanceInstallationCard'
import { useAttendanceInstallation } from '../../hooks/useAttendanceInstallation'
import AttendanceLocationConsentCard from "../../components/AttendanceLocationConsentCard"
import AttendanceMarkRecoveryCard from '../../components/AttendanceMarkRecoveryCard'
import { useAttendanceMarkRecovery } from '../../hooks/useAttendanceMarkRecovery'
import React, { useCallback, useEffect, useMemo, useState } from "react"
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import { useNavigation, type NavigationProp } from "@react-navigation/native"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import SyncStatusChip from "../../components/SyncStatusChip"
import HowToButton from "../../components/how-to/HowToButton"
import { workdayFilm } from "../../how-to/films"
import StatusBarBand from "../../components/StatusBarBand"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import NotificationBell from "../../components/NotificationBell"
import GuideSpot from "../../components/guide/GuideSpot"
import { DayLineRail } from "../../components/DayLine"
import { DayTrack, DayTrackFooter, TRACK_COLORS } from "../../components/DayTrack"
import { DayRing } from "../../components/DayRing"
import { freshFix, nextStopMinutes, nextStopMinutesLabel, type PhoneFix } from "../../components/next-stop-eta"
import Geolocation from "@react-native-community/geolocation"
import { checkInRadiusMeters } from "../../lib/check-in-radius"
import { hasUsableCoordinates } from "../visit/visit-checkin-model"
import { readDayTime, type DayTime } from "../../components/day-ring"
import { dayStopState } from "../../components/day-line"
import ConfirmSheet from "../../components/ConfirmSheet"
import { useAutoRefresh } from "../../hooks/useAutoRefresh"
import { useHeaderTop, useTabBarPadding } from "../../hooks/useTabBarHeight"
import { api } from "../../services/api"
import { readOfflineRoute, readOfflineTasks } from "../../services/offline-reads"
import { useAuthStore } from "../../store/auth"
import { useKpiStore } from "../../store/kpi"
import { useWorkdayStore, workdayKey } from "../../store/workday"
import { useBootstrapStore } from "../../store/bootstrap"
import { useSyncStatusStore } from "../../store/sync-status"
import { refreshRouteFieldSession } from "../../services/field-session"
import { canReturnToWorkday, returnToClosedWorkday } from "../../services/workday-return"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { shiftDateKey } from "../../services/week"
import { stopHoursLine, type Language as HoursLanguage } from "../base/organization-hours-model"
import { isExpandedTabletWidth, LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"
import {
  cachedRouteAsTodaySummary,
  localDateKey,
  selectTodayAwaitingRoute,
  selectTodayRoute,
  todayRoutePrimaryAction,
  type TodayRouteSummary,
} from "./today-state"
import { submitRouteCommand } from "../../services/route-command-journal"
import { askBackgroundLocation, backgroundLocationMissing } from "../../services/background-location"
import StaleWorkdayCard from "../../components/StaleWorkdayCard"
import {
  companyClock,
  workdayOpenSinceEarlierDay,
} from "../../services/stale-workday"
import { staleVisitDayDate } from "../../services/stale-visit"

type TodayNavigationParams = {
  Route: { view?: "today" | "month" } | undefined
  PlanningBuilder: { initialDate?: string } | undefined
  /** «Маршрут» → «Месяц»: the calendar is a tab of the route since 2026-10-20. */
  Calendar: undefined
  Tasks: undefined
  Visits: undefined
  More: { screen: "Messages" }
}

type Destination = Exclude<keyof TodayNavigationParams, "More" | "PlanningBuilder">
type NextKind = "route" | "awaiting" | "tasks" | "empty" | "unknown" | "loading"
type DataSource = "live" | "cached" | "unknown"
type TeamMessageSummary = { id: string; title: string; lastMessage?: { body?: string | null } | null }

export default function TodayScreen() {
  const { t, i18n } = useTranslation()
  const navigation = useNavigation<NavigationProp<TodayNavigationParams>>()
  const { width, height } = useWindowDimensions()
  const twoPane = isExpandedTabletWidth(width)
  const shortLandscape = width > height && height < 560
  const compactHeader = width < 420 || shortLandscape
  const headerTop = useHeaderTop()
  const tabBarPadding = useTabBarPadding()
  const agent = useAuthStore((state) => state.agent)
  // The same rule as «Planı dəyiş» on the route: a field agent whose company
  // lets agents plan their own routes.
  const ownRoutePlanningPolicy = useBootstrapStore((state) => state.data?.policies.canPlanOwnRoutes === true)
  const canPlanOwnRoutes = String(agent?.role).toUpperCase() === "AGENT" && ownRoutePlanningPolicy
  const { stats, loading: kpiLoading, error: kpiError, fetchKpi } = useKpiStore()
  const activeWorkday = useWorkdayStore((state) => state.activeWorkday)
  const workdayHydrated = useWorkdayStore((state) => state.hydrated)
  const startWorkday = useWorkdayStore((state) => state.start)
  const endWorkday = useWorkdayStore((state) => state.end)
  const pauseWorkday = useWorkdayStore((state) => state.pause)
  const resumeWorkday = useWorkdayStore((state) => state.resume)
  const finishedWorkday = useWorkdayStore((state) => state.finishedWorkday)
  const serverReturnsWorkdays = useBootstrapStore((state) => canReturnToWorkday(state.data?.policies))
  const online = useSyncStatusStore((state) => state.online)
  const [route, setRoute] = useState<TodayRouteSummary | null>(null)
  // Where his day went (owner, 2026-11-02, «Кольцо дня»): the server counts it.
  const [dayTime, setDayTime] = useState<DayTime | null>(null)
  // Today's route that is saved but not approved yet (selectTodayAwaitingRoute):
  // shown with its stops, never started from here.
  const [awaitingRoute, setAwaitingRoute] = useState<TodayRouteSummary | null>(null)
  const [routeLoading, setRouteLoading] = useState(true)
  const [routeError, setRouteError] = useState(false)
  const [routeSource, setRouteSource] = useState<DataSource>("unknown")
  const [cachedOpenTasks, setCachedOpenTasks] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [startingRoute, setStartingRoute] = useState(false)
  const [workdayBusy, setWorkdayBusy] = useState(false)
  const [workdayError, setWorkdayError] = useState(false)
  const [installationRefusal, setInstallationRefusal] = useState<'installation' | 'app' | null>(null)
  const recovery = useAttendanceMarkRecovery()
  const installation = useAttendanceInstallation()
  const reloadInstallation = installation.reload
  const [scan,setScan] = useState<{scope:string;action:'START'|'FINISH';workdayId?:string}|null>(null)
  // The server's "no" about one particular day, kept with that day's id so it
  // never speaks for another.
  const [returnRefusal, setReturnRefusal] = useState<{ workdayId: string; reason: "notToday" | "locked" } | null>(null)
  const [endDayConfirm, setEndDayConfirm] = useState(false)
  const [notice, setNotice] = useState<{ title: string; body: string; icon: string } | null>(null)
  const [unreadMessage, setUnreadMessage] = useState<TeamMessageSummary | null>(null)
  const currentWorkdayKey = workdayKey(agent?.organizationId, agent?.id)
  const currentWorkday = activeWorkday?.key === currentWorkdayKey ? activeWorkday : null
  const qr = useAttendanceQr(currentWorkday?.workdayId ?? (finishedWorkday?.key===currentWorkdayKey?finishedWorkday.workdayId:undefined))
  const workdayPaused = currentWorkday?.syncState === "CONFIRMED" && currentWorkday.paused === true
  const workdayActive = workdayHydrated && currentWorkday?.syncState === "CONFIRMED" && !workdayPaused
  const workdayOpen = workdayActive || workdayPaused

  // «Allow all the time» is what lets tracking come back by itself after the
  // phone restarts (owner 2026-09-29). It is chosen in the system settings;
  // re-read it when the agent returns, so the card goes away on its own.
  const [backgroundLocationNeeded, setBackgroundLocationNeeded] = useState(false)
  const refreshBackgroundLocation = useCallback(async () => {
    setBackgroundLocationNeeded(await backgroundLocationMissing())
  }, [])
  useEffect(() => {
    void refreshBackgroundLocation()
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshBackgroundLocation()
    })
    return () => subscription.remove()
  }, [refreshBackgroundLocation])
  const workdayStarting = currentWorkday?.syncState === "START_PENDING"
  const workdayEnding = currentWorkday?.syncState === "FINISH_PENDING"
  const todayKey = localDateKey()
  // Audit M-05 / owner decision 4: a finished day is shown as finished and
  // cannot be restarted from this screen the same day.
  const workdayFinishedToday = workdayHydrated && !currentWorkday
    && finishedWorkday?.key === currentWorkdayKey && finishedWorkday.dateKey === todayKey
  // Owner, 2026-10-13: a day closed by mistake, or closed before coming back
  // to work, is returned to the same day — the same workday going on, the time
  // away a pause. Offered only where the server can do it, and not for a day
  // it has already refused.
  const workdayReturnRefused = workdayFinishedToday && returnRefusal?.workdayId === finishedWorkday?.workdayId
    ? returnRefusal?.reason ?? null
    : null
  const workdayReturnable = workdayFinishedToday && serverReturnsWorkdays && !workdayReturnRefused
  const workdayClosedForGood = workdayFinishedToday && !workdayReturnable
  // Owner, 2026-10-18: a day left open since an earlier date is not "going
  // on" — it gets a red card and «Günü bağla». A field agent is outside HR
  // accounting (owner, 2026-10-14 and 2026-10-20: «у полевого агента всё
  // кадровое убрать совсем»): the card closes the day now, after saying how
  // many hours go into it; no time-correction request goes to the manager.
  // The company's timezone decides the dates.
  const companyTimezone = useBootstrapStore((state) => state.data?.timezone ?? null)
  const staleDay = workdayOpen && currentWorkday
    ? workdayOpenSinceEarlierDay(currentWorkday.startedAt, new Date(), companyTimezone)
    : null
  useEffect(()=>{if(workdayPaused || installation.blocked || recovery.operation || workdayStarting || workdayEnding || workdayFinishedToday || !qr.available || (scan && scan.scope!==currentWorkdayKey))setScan(null)},[workdayPaused,installation.blocked,recovery.operation,workdayStarting,workdayEnding,workdayFinishedToday,qr.available,currentWorkdayKey,scan])

  const refresh = useCallback(async () => {
    let liveRouteFailed = false

    const routeRequest = (async () => {
      try {
        const response = await api.getRoutes(todayKey)
        if (!response?.success) throw new Error("ROUTE_UNAVAILABLE")
        const routes = Array.isArray(response.data?.routes) ? response.data.routes : []
        const activeRoute = selectTodayRoute(routes, todayKey)
        setRoute(activeRoute)
        setAwaitingRoute(activeRoute ? null : selectTodayAwaitingRoute(routes, todayKey))
        setRouteSource("live")
        setRouteError(false)
      } catch (error: unknown) {
        if (error instanceof Error && error.message === "SESSION_EXPIRED") return
        liveRouteFailed = true
        const currentAgent = useAuthStore.getState().agent
        let cached: TodayRouteSummary | null = null
        if (currentAgent) {
          try {
            cached = cachedRouteAsTodaySummary(
              await readOfflineRoute(currentAgent.organizationId, currentAgent.id),
              todayKey,
            )
          } catch {}
        }
        setRoute((previous) => cached ?? previous)
        setRouteSource("cached")
        setRouteError(!cached)
      } finally {
        setRouteLoading(false)
      }
    })()

    const messagesRequest = api.getMobileMessages()
      .then((response) => {
        const threads = Array.isArray(response.data?.threads) ? response.data.threads : []
        setUnreadMessage(threads.find((thread: { unread?: boolean }) => thread.unread) ?? null)
      })
      .catch(() => {})

    const dayTimeRequest = api.getDayTime()
      .then((response) => setDayTime(readDayTime(response?.data?.dayTime)))
      .catch(() => {})

    await Promise.all([routeRequest, fetchKpi("today"), messagesRequest, dayTimeRequest])

    const latestKpi = useKpiStore.getState()
    if (latestKpi.error && agent) {
      try {
        const cachedTasks = await readOfflineTasks(agent.organizationId, agent.id)
        setCachedOpenTasks(cachedTasks.filter((task) =>
          task.status === "PENDING" || task.status === "IN_PROGRESS"
        ).length)
      } catch {
        setCachedOpenTasks(null)
      }
    } else {
      setCachedOpenTasks(null)
    }

    if (liveRouteFailed) setRouteSource("cached")
  }, [agent, fetchKpi, todayKey])

  useAutoRefresh(() => { refresh().catch(() => {}) })

  const manualRefresh = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      await refresh()
    } finally {
      setRefreshing(false)
    }
  }, [refresh, refreshing])

  const syncWorkday = useCallback(async (qrToken?: string) => {
    if (workdayBusy || !workdayHydrated) return
    setWorkdayBusy(true)
    setWorkdayError(false)
    setInstallationRefusal(null)
    try {
      if (workdayOpen) {
        if (qrToken !== undefined) await endWorkday(currentWorkdayKey, undefined, qrToken)
        else await endWorkday(currentWorkdayKey)
      } else {
        if (qrToken !== undefined) await startWorkday(currentWorkdayKey, undefined, qrToken)
        else await startWorkday(currentWorkdayKey)
      }
      await refreshRouteFieldSession()
      await refresh()
    } catch {
      setWorkdayError(true)
    } finally {
      setWorkdayBusy(false)
    }
  }, [currentWorkdayKey, endWorkday, refresh, startWorkday, workdayBusy, workdayHydrated, workdayOpen])

  // A7/T2: the break is the agent's own control now. The server refuses GPS
  // recorded inside a pause, so this button is what keeps the device from
  // sending points it would only be told to throw away.
  const toggleWorkdayBreak = useCallback(async () => {
    if (workdayBusy || !workdayHydrated || !workdayOpen) return
    setWorkdayBusy(true)
    setWorkdayError(false)
    setInstallationRefusal(null)
    try {
      if (workdayPaused) {
        await resumeWorkday(currentWorkdayKey)
      } else {
        await pauseWorkday(currentWorkdayKey)
      }
      await refreshRouteFieldSession()
      await refresh()
    } catch {
      setWorkdayError(true)
    } finally {
      setWorkdayBusy(false)
    }
  }, [currentWorkdayKey, pauseWorkday, refresh, resumeWorkday, workdayBusy, workdayHydrated, workdayOpen, workdayPaused])

  const returnToWorkday = useCallback(async () => {
    const workdayId = finishedWorkday?.workdayId
    if (workdayBusy || !workdayHydrated || !workdayReturnable || !workdayId) return
    setWorkdayBusy(true)
    setWorkdayError(false)
    setInstallationRefusal(null)
    try {
      const outcome = await returnToClosedWorkday(currentWorkdayKey, workdayId)
      if (outcome === "notToday" || outcome === "locked") setReturnRefusal({ workdayId, reason: outcome })
      // "alreadyOpen" needs no words: the refresh below shows the day running.
      await refreshRouteFieldSession()
      await refresh()
    } catch (failure) {
      const code = (failure as {code?: string})?.code
      setInstallationRefusal(code === 'MTM_ATTENDANCE_INSTALLATION_APPROVAL_REQUIRED' ? 'installation' : code === 'MTM_ATTENDANCE_INSTALLATION_APP_REQUIRED' ? 'app' : null)
      setWorkdayError(true)
      await reloadInstallation()
    } finally {
      setWorkdayBusy(false)
    }
  }, [reloadInstallation, currentWorkdayKey, finishedWorkday?.workdayId, refresh, workdayBusy, workdayHydrated, workdayReturnable])

  const requestWorkdayAction = useCallback(() => {
    if (recovery.operation || installation.blocked) return
    if (workdayBusy || !workdayHydrated || workdayStarting || workdayEnding || workdayClosedForGood) return
    if (workdayReturnable) {
      returnToWorkday().catch(() => {})
      return
    }
    if (!workdayOpen) {
      syncWorkday().catch(() => {})
      return
    }
    setEndDayConfirm(true)
  }, [recovery.operation, installation.blocked, returnToWorkday, syncWorkday, workdayBusy, workdayClosedForGood, workdayEnding, workdayHydrated, workdayOpen, workdayReturnable, workdayStarting])

  const taskRemaining = stats
    ? Math.max(stats.tasks.total - stats.tasks.done, 0)
    : cachedOpenTasks
  const loading = routeLoading || (kpiLoading && stats === null)

  const nextKind: NextKind = useMemo(() => {
    if (route) return "route"
    if (awaitingRoute) return "awaiting"
    if (loading) return "loading"
    if (routeError) return "unknown"
    if (taskRemaining != null && taskRemaining > 0) return "tasks"
    if (kpiError) return "unknown"
    return "empty"
  }, [awaitingRoute, kpiError, loading, route, routeError, taskRemaining])

  const routeHasHours = Boolean(route?.points.some((point) => point.customer?.workingHours))
  const hoursLanguage: HoursLanguage = i18n.language.toLowerCase().startsWith("az") ? "az" : i18n.language.toLowerCase().startsWith("en") ? "en" : "ru"
  const routeSummaryText = useMemo(() => {
    if (!route) return ""
    if (route.totalPoints === 0) return t("todayV2.routeNoStopsBody")
    if (route.remainingPoints === 0) return t("todayV2.routeCompleteBody")
    return t("todayV2.routeRemaining", { count: route.remainingPoints })
  }, [route, t])

  const nextCopy = useMemo(() => {
    // Every stop done: there is nothing left to open on today's route
    // (owner, 2026-10-19 — the day was over and «Marşrutu aç» still called him
    // to the one client he had already visited). The next thing an agent does
    // is plan tomorrow, where the company allows it; otherwise nothing.
    if (nextKind === "route" && route != null && route.totalPoints > 0 && route.remainingPoints === 0) {
      return {
        eyebrow: t("todayV2.routeDone"),
        title: t("todayV2.routeTitle"),
        body: routeSummaryText,
        supporting: null,
        button: canPlanOwnRoutes ? t("todayV2.planTomorrow") : null,
        icon: "calendar-outline",
        destination: null,
        planTomorrow: canPlanOwnRoutes,
        startRoute: false,
        startWorkday: false,
      }
    }
    if (nextKind === "route") {
      const routeCanStart = route != null && todayRoutePrimaryAction(route, routeSource) === "start"
      const canStartRoute = workdayActive && routeCanStart
      const routeNeedsWorkday = routeCanStart && !workdayActive
      const body = routeNeedsWorkday
        ? t("todayV2.dayStartHint")
        : routeSummaryText
      return {
        eyebrow: t("todayV2.routeReady"),
        title: t("todayV2.routeTitle"),
        body,
        supporting: null,
        // Before the day is started this card opens the route. It used to
        // repeat «Günə başla» from the card right above it, and one screen
        // carried the same button twice (owner's phone, 7 October 2026).
        button: canStartRoute
          ? (startingRoute ? t("todayV2.startingRoute") : t("todayV2.startRoute"))
          : t("todayV2.openRoute"),
        icon: canStartRoute ? "play" : "navigate",
        destination: canStartRoute ? null : "Route" as Destination,
        startRoute: canStartRoute,
        startWorkday: false,
      }
    }
    if (nextKind === "awaiting") {
      return {
        eyebrow: t("todayV2.routeAwaitingTitle"),
        title: t("todayV2.routeTitle"),
        body: t("todayV2.routeAwaitingBody", { count: awaitingRoute?.points.length ?? 0 }),
        supporting: null,
        button: t("todayV2.openRoute"),
        icon: "time-outline",
        destination: "Route" as Destination,
        startRoute: false,
        startWorkday: false,
      }
    }
    if (nextKind === "tasks") {
      return {
        eyebrow: t("todayV2.nextAction"),
        title: t("todayV2.tasksTitle"),
        body: t("todayV2.tasksRemaining", { count: taskRemaining ?? 0 }),
        supporting: null,
        button: t("todayV2.openTasks"),
        icon: "checkbox",
        destination: "Tasks" as Destination,
        startRoute: false,
        startWorkday: false,
      }
    }
    if (nextKind === "empty") {
      return {
        eyebrow: t("todayV2.nextAction"),
        title: t("todayV2.emptyTitle"),
        body: t("todayV2.emptyBody"),
        supporting: null,
        button: t("todayV2.openCalendar"),
        icon: "checkmark-circle",
        destination: "Calendar" as Destination,
        startRoute: false,
        startWorkday: false,
      }
    }
    if (nextKind === "unknown") {
      return {
        eyebrow: t("todayV2.dataUnavailable"),
        title: t("todayV2.checkConnectionTitle"),
        body: t("todayV2.checkConnectionBody"),
        supporting: null,
        button: t("todayV2.refresh"),
        icon: "cloud-offline-outline",
        destination: null,
        startRoute: false,
        startWorkday: false,
      }
    }
    return {
      eyebrow: t("todayV2.loadingEyebrow"),
      title: t("todayV2.loadingTitle"),
      body: t("todayV2.loadingBody"),
      supporting: null,
      button: null,
      icon: "time-outline",
      destination: null,
      startRoute: false,
      startWorkday: false,
    }
  }, [awaitingRoute, canPlanOwnRoutes, nextKind, route, routeSource, routeSummaryText, startingRoute, t, taskRemaining, workdayActive])

  const open = (destination: Destination) => {
    if (destination === "Calendar") navigation.navigate("Route", { view: "month" })
    else navigation.navigate(destination)
  }
  const startRoute = async () => {
    if (startingRoute || !workdayActive || !route || todayRoutePrimaryAction(route, routeSource) !== "start") return
    setStartingRoute(true)
    try {
      const response = await submitRouteCommand({
        command: "START",
        routeId: route.id,
        payload: { expectedVersion: route.version! },
      }, (request) => api.executeRouteCommand(request))
      setRoute((current) => current?.id === response.data.id
        ? {
            ...current,
            status: response.data.status ?? "IN_PROGRESS",
            version: response.data.version,
          }
        : current)
      navigation.navigate("Route")
    } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code
      if (code === "MOBILE_ROUTE_COMMAND_QUEUED") {
        setNotice({ title: t("todayV2.startRouteQueuedTitle"), body: t("todayV2.startRouteQueuedBody"), icon: "📮" })
      } else if (code === "MTM_ROUTE_WORKDAY_REQUIRED") {
        setNotice({ title: t("todayV2.dayNotStarted"), body: t("todayV2.dayStartHint"), icon: "🕗" })
      } else {
        setNotice({ title: t("common.error"), body: t("todayV2.startRouteFailed"), icon: "⚠️" })
      }
      await refresh()
    } finally {
      setStartingRoute(false)
    }
  }
  const nextAction = () => {
    if (nextCopy.planTomorrow) {
      navigation.navigate("PlanningBuilder", { initialDate: shiftDateKey(todayKey, 1) })
      return
    }
    if (nextCopy.startRoute) {
      startRoute().catch(() => {})
      return
    }
    if (nextCopy.startWorkday) {
      requestWorkdayAction()
      return
    }
    if (nextCopy.destination) open(nextCopy.destination)
    else if (nextKind === "unknown") manualRefresh().catch(() => {})
  }

  // «Закрыть сейчас» on a stale day says what it will write: every hour since
  // the start goes into that one day.
  const staleClose = staleDay && currentWorkday ? {
    date: formatLocalizedDate(staleVisitDayDate(staleDay), i18n.language, { day: "numeric", month: "long" }),
    time: companyClock(new Date(currentWorkday.startedAt), companyTimezone),
    hours: Math.max(0, Math.floor((Date.now() - new Date(currentWorkday.startedAt).getTime()) / 3_600_000)),
  } : null
  const dateLabel = new Date().toLocaleDateString(i18n.language, {
    weekday: "long",
    day: "numeric",
    month: "long",
  })
  const startedAt = workdayActive && currentWorkday?.startedAt
    ? new Date(currentWorkday.startedAt).toLocaleTimeString(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null
  // The first client he visited today, by the time of the visit: «НАЧАЛ 09:10 · …».
  const routeFirstVisited = useMemo(() => {
    const visited = (route?.points ?? [])
      .filter((point) => point.status === "VISITED" && point.visitedAt)
      .sort((a, b) => Date.parse(a.visitedAt!) - Date.parse(b.visitedAt!))[0]
    return visited ? visited.contact?.displayName || visited.customer?.name || null : null
  }, [route])
  // «6 dəq qaldı» over his marker (owner 2026-11-02, variant «B. На линии
  // дня»): where the phone is, asked once a minute while this screen is in
  // front and there is a next client with a place on the map.
  const nextStopCustomer = route?.nextPoint?.customer ?? null
  const etaWanted = workdayActive && (route?.remainingPoints ?? 0) > 0 && hasUsableCoordinates(nextStopCustomer)
  const [phoneFix, setPhoneFix] = useState<PhoneFix | null>(null)
  const readPhoneFix = useCallback(() => {
    if (!etaWanted) return
    Geolocation.getCurrentPosition(
      (position) => setPhoneFix({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp,
      }),
      () => {},
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }, [etaWanted])
  useEffect(() => { readPhoneFix() }, [readPhoneFix])
  useAutoRefresh(readPhoneFix)
  const nextStopEta = etaWanted
    ? nextStopMinutes(
      freshFix(phoneFix),
      nextStopCustomer,
      checkInRadiusMeters(route?.nextPoint?.customer?.geofenceRadius, useBootstrapStore.getState().data?.policies),
    )
    : null
  // A workday left open past midnight read "started at 20:57" the next morning,
  // as if it had started today (measured on the phone 2026-09-14). The date is
  // said only when it is not today.
  const startedOn = workdayActive && currentWorkday?.startedAt
    && new Date(currentWorkday.startedAt).toDateString() !== new Date().toDateString()
    ? formatLocalizedDate(new Date(currentWorkday.startedAt), i18n.language, { day: "numeric", month: "long" })
    : null
  const pausedSince = workdayPaused && currentWorkday?.pausedAt
    ? new Date(currentWorkday.pausedAt).toLocaleTimeString(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null
  const finishedAt = workdayFinishedToday && finishedWorkday?.finishedAt
    ? new Date(finishedWorkday.finishedAt).toLocaleTimeString(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null

  const howToFilm = workdayFilm({
    hydrated: workdayHydrated,
    open: workdayOpen || workdayStarting || workdayEnding,
    finishedToday: Boolean(workdayFinishedToday),
  })

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: tabBarPadding }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { manualRefresh().catch(() => {}) }}
            colors={[fieldTheme.color.primary]}
            tintColor={fieldTheme.color.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, shortLandscape && styles.headerShortWindow, { paddingTop: headerTop }]}>
          <View style={[styles.headerInner, compactHeader && styles.headerInnerCompact]}>
            <View style={styles.headerCopy}>
              {/* The greeting has the line to itself. The bell stands beside
                  «Yenilə» on a phone (owner, 2026-10-18: «значок уведомления
                  надо спустить к Yenilə») and above the actions on a tablet. */}
              <View style={styles.titleRow}>
                <Text style={styles.title} numberOfLines={2}>
                  {t("todayV2.greeting", { name: agent?.name ?? "" })}
                </Text>
              </View>
              <Text style={styles.date}>{dateLabel}</Text>
            </View>
            <View style={[styles.headerActions, compactHeader && styles.headerActionsCompact]}>
              {compactHeader ? null : <NotificationBell />}
              <SyncStatusChip />
              <View style={styles.headerButtons}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("todayV2.refresh")}
                  disabled={refreshing}
                  onPress={() => { manualRefresh().catch(() => {}) }}
                  style={({ pressed }) => [
                    styles.refreshButton,
                    pressed && styles.pressed,
                    refreshing && styles.disabled,
                  ]}
                >
                  {refreshing
                    ? <ActivityIndicator size="small" color={fieldTheme.color.primary} />
                    : <Icon name="refresh" size={20} color={fieldTheme.color.ink} />}
                  <Text style={styles.refreshText}>{t("todayV2.refresh")}</Text>
                </Pressable>
                {compactHeader ? <NotificationBell /> : null}
              </View>
            </View>
          </View>
        </View>

        <View style={[styles.content, twoPane && styles.contentTablet]}>
          <View style={[styles.primaryColumn, twoPane && styles.primaryColumnTablet]}>
            {staleDay && currentWorkday ? (
              <StaleWorkdayCard
                day={staleDay}
                startedAt={currentWorkday.startedAt}
                timezone={companyTimezone}
                mode="closeOnly"
                busy={workdayBusy || !workdayHydrated}
                error={workdayError ? t(installationRefusal ? `attendanceLocation.${installationRefusal}Body` : "todayV2.workdayError") : null}
                onCloseDay={requestWorkdayAction}
              />
            ) : (
            <View style={styles.workdayPanel}>
              <GuideSpot id="today.workday" />
              <View style={styles.workdayCopy}>
                <View style={styles.workdayTitleRow}>
                  <View style={[styles.statusDot, workdayActive && styles.statusDotActive]} />
                  <Text style={styles.workdayTitle}>
                    {t(!workdayHydrated
                      ? "todayV2.dayChecking"
                      : workdayStarting
                        ? "todayV2.dayStarting"
                        : workdayEnding
                          ? "todayV2.dayEnding"
                          : workdayPaused
                            ? "todayV2.dayPaused"
                          : workdayActive
                            ? "todayV2.dayActive"
                            : workdayFinishedToday
                              ? "todayV2.dayFinished"
                              : "todayV2.dayNotStarted")}
                  </Text>
                </View>
                <View style={styles.workdayBodyRow}>
                  <Text style={[styles.workdayBody, styles.workdayBodyText]}>
                    {!workdayHydrated
                      ? t("todayV2.dayCheckingBody")
                      : workdayStarting
                        ? t("todayV2.dayStartingBody")
                          : workdayEnding
                            ? t("todayV2.dayEndingBody")
                            : workdayPaused
                              ? (pausedSince
                                ? t("todayV2.dayPausedSince", { time: pausedSince })
                                : t("todayV2.dayPausedBody"))
                            : workdayActive && startedAt
                            ? (startedOn
                              ? t("todayV2.dayStartedOnAt", { date: startedOn, time: startedAt })
                              : t("todayV2.dayStartedAt", { time: startedAt }))
                            : workdayFinishedToday
                              ? t(workdayReturnable ? "todayV2.dayFinishedReturn" : "todayV2.dayFinishedAt", { time: finishedAt ?? "" })
                              : t("todayV2.dayStartHint")}
                  </Text>
                  {howToFilm ? <HowToButton film={howToFilm} /> : null}
                </View>
                {workdayReturnRefused ? (
                  <Text style={styles.inlineError}>
                    {t(workdayReturnRefused === "locked" ? "todayV2.returnLocked" : "todayV2.returnNotToday")}
                  </Text>
                ) : null}
                {workdayError ? <Text style={styles.inlineError}>{t(installationRefusal ? `attendanceLocation.${installationRefusal}Body` : "todayV2.workdayError")}</Text> : null}
              </View>
              {/*
                One row on a phone. Stacked, the two buttons took 48 dp each plus
                the gap, and "Today" without a route did not fit one screen
                (audit B7, measured on the phone 2026-09-13).
              */}
              <View style={[styles.workdayActions, !twoPane && styles.workdayActionsPhone]}>
              {workdayOpen && !workdayEnding ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: workdayBusy || !workdayHydrated }}
                  disabled={workdayBusy || !workdayHydrated}
                  onPress={() => { toggleWorkdayBreak().catch(() => {}) }}
                  style={({ pressed }) => [
                    styles.workdayButton,
                    !twoPane && styles.workdayButtonPhone,
                    styles.workdayBreakButton,
                    pressed && styles.pressed,
                    (workdayBusy || !workdayHydrated) && styles.disabled,
                  ]}
                >
                  {/* In the phone row the caption says it all; the icon cost the
                      room "Завершить день" needed (measured 2026-09-13). */}
                  {twoPane ? (
                    <Icon
                      name={workdayPaused ? "play-circle-outline" : "pause-circle-outline"}
                      size={22}
                      color={fieldTheme.color.primaryStrong}
                    />
                  ) : null}
                  <Text style={[styles.workdayButtonText, styles.workdayButtonTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {t(workdayPaused ? "todayV2.resumeDay" : "todayV2.breakDay")}
                  </Text>
                </Pressable>
              ) : null}
              {!recovery.operation && !installation.blocked && <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: workdayOpen, disabled: workdayBusy || !workdayHydrated || workdayStarting || workdayEnding || workdayClosedForGood }}
                disabled={workdayBusy || !workdayHydrated || workdayStarting || workdayEnding || workdayClosedForGood}
                onPress={requestWorkdayAction}
                style={({ pressed }) => [
                  styles.workdayButton,
                  !twoPane && styles.workdayButtonPhone,
                  (workdayOpen || qr.available) && styles.workdayButtonActive,
                  pressed && styles.pressed,
                  (workdayBusy || !workdayHydrated || workdayStarting || workdayEnding || workdayClosedForGood) && styles.disabled,
                ]}
              >
                {workdayBusy || !workdayHydrated ? (
                  <ActivityIndicator size="small" color={workdayOpen || qr.available ? fieldTheme.color.primaryStrong : fieldTheme.color.onColor} />
                ) : twoPane || !workdayOpen || workdayEnding ? (
                  <Icon
                    name={workdayOpen ? "stop-circle-outline" : workdayClosedForGood ? "checkmark-circle" : "play-circle"}
                    size={22}
                    color={workdayOpen || qr.available ? fieldTheme.color.primaryStrong : fieldTheme.color.onColor}
                  />
                ) : null}
                <Text style={[styles.workdayButtonText, (workdayOpen || qr.available) && styles.workdayButtonTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {t(qr.available && !workdayReturnable && !workdayFinishedToday ? (workdayOpen ? "attendanceQr.finishWithoutQr" : "attendanceQr.startWithoutQr") : workdayOpen
                    ? "todayV2.endDay"
                    : workdayEnding
                      ? "todayV2.endDayPendingButton"
                      : workdayReturnable
                        ? "todayV2.returnToWork"
                        : workdayFinishedToday
                          ? "todayV2.dayFinishedButton"
                          : "todayV2.startDay")}
                </Text>
              </Pressable>}
              </View>
            </View>
            )}
            {qr.available && !staleDay && !workdayPaused && !workdayFinishedToday && !recovery.operation && !installation.blocked && <View style={{gap:12}}><Text style={{fontSize:15,lineHeight:23,color:fieldTheme.color.inkMuted}}>{t('attendanceQr.optional')}</Text><Pressable testID="today-workday-qr" accessibilityRole="button" disabled={workdayBusy || !workdayHydrated || workdayStarting || workdayEnding} style={[styles.workdayButton,{minHeight:52}]} onPress={()=>setScan({scope:currentWorkdayKey,action:workdayOpen?'FINISH':'START',workdayId:currentWorkday?.workdayId})}><Text style={styles.workdayButtonText}>{t(workdayOpen?'attendanceQr.finishWithQr':'attendanceQr.startWithQr')}</Text></Pressable></View>}
            {qr.available && !staleDay && workdayPaused && <Text style={{fontSize:15,lineHeight:23,color:fieldTheme.color.inkMuted}}>{t("attendanceQr.breakPrivacy")}</Text>}
            <AttendanceQrReceipt receipts={qr.receipts}/>
            <AttendanceInstallationCard installation={installation} />
            <AttendanceMarkRecoveryCard installationBlocked={installation.blocked} operation={recovery.operation} refresh={async () => { await refreshRouteFieldSession(); await refresh(); await recovery.reload() }} />
            <AttendanceLocationConsentCard />
            {online === false ? (
              <View style={styles.cachedBadge}>
                <Icon name="cloud-offline-outline" size={16} color={fieldTheme.color.amber} />
                <Text style={styles.cachedBadgeText}>{t("todayV2.offlineRefresh")}</Text>
              </View>
            ) : null}
            {/* Also the disclosure Google Play requires before background
                location is asked for: what is recorded, when and why. */}
            {workdayActive && backgroundLocationNeeded ? (
              <View style={styles.alwaysNotice} accessibilityLiveRegion="polite">
                <Icon name="location-outline" size={22} color={fieldTheme.color.amber} />
                <View style={styles.alwaysNoticeCopy}>
                  <Text style={styles.alwaysNoticeTitle}>{t("todayV2.backgroundLocationTitle")}</Text>
                  <Text style={styles.alwaysNoticeBody}>{t("todayV2.backgroundLocationBody")}</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => { void askBackgroundLocation().then(() => refreshBackgroundLocation()) }}
                    style={({ pressed }) => [styles.alwaysNoticeAction, pressed && styles.pressed]}
                  >
                    <Text style={styles.alwaysNoticeActionText}>{t("todayV2.backgroundLocationAction")}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>

          <View style={[styles.primaryColumn, twoPane && styles.secondaryColumnTablet]}>
            {unreadMessage ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={unreadMessage.title}
                onPress={() => navigation.navigate("More", { screen: "Messages" })}
                style={({ pressed }) => [styles.messageBanner, pressed && styles.pressed]}
              >
                <View style={styles.messageBannerIcon}><Icon name="megaphone-outline" size={22} color={fieldTheme.color.primaryStrong} /></View>
                <View style={styles.messageBannerCopy}>
                  <Text style={styles.messageBannerLabel}>{i18n.language.toLowerCase().startsWith("az") ? "Yeni mesaj" : i18n.language.toLowerCase().startsWith("en") ? "New message" : "Новое сообщение"}</Text>
                  <Text style={styles.messageBannerTitle} numberOfLines={1}>{unreadMessage.title}</Text>
                  {unreadMessage.lastMessage?.body ? <Text style={styles.messageBannerBody} numberOfLines={2}>{unreadMessage.lastMessage.body}</Text> : null}
                </View>
                <Icon name="chevron-forward" size={20} color={fieldTheme.color.primaryStrong} />
              </Pressable>
            ) : null}
            {nextKind === "empty" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${nextCopy.title}. ${nextCopy.body}`}
                onPress={nextAction}
                style={({ pressed }) => [styles.nextEmptyRow, pressed && styles.pressed]}
              >
                <View style={styles.nextEmptyIcon}>
                  <Icon name="checkmark-circle" size={22} color={fieldTheme.color.success} />
                </View>
                <View style={styles.nextEmptyCopy}>
                  <Text style={styles.nextEmptyTitle}>{nextCopy.title}</Text>
                  <Text style={styles.nextEmptyAction}>{nextCopy.button}</Text>
                </View>
                <Icon name="chevron-forward" size={20} color={fieldTheme.color.primaryStrong} />
              </Pressable>
            ) : (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.nextPanel,
                  (nextKind === "route" || nextKind === "awaiting") && styles.nextPanelRoute,
                  nextKind === "tasks" && styles.nextPanelTasks,
                  nextKind === "unknown" && styles.nextPanelUnknown,
                ]}
              >
                {nextKind === "route" && route && route.points.length > 0 ? (
                  <>
                    {/* The day as a parcel's way in a delivery app (owner,
                        2026-11-01, mockup approved with «Давай»): the count,
                        the road with «you are here» on it while the day is
                        under way, where he began and who is next. */}
                    <View style={styles.routeDayCard} testID="today-route-strip">
                      <Text style={styles.routeDayTitle}>{t("todayV2.routeTitle")}</Text>
                      {route.totalPoints > 0 ? (
                        <Text style={styles.routeDayCount}>
                          {route.visitedPoints}
                          <Text style={styles.routeDayTotal}>{` ${t("dayTrack.ofVisits", { count: route.totalPoints })}`}</Text>
                        </Text>
                      ) : null}
                      <Text style={styles.routeDayMeta}>{routeSummaryText}</Text>
                      {route.totalPoints > 0 ? (
                        <DayTrack
                          tone="dark"
                          visited={route.visitedPoints}
                          planned={route.totalPoints}
                          marker={workdayActive && route.remainingPoints > 0
                            ? {
                              icon: "navigate",
                              color: TRACK_COLORS.here,
                              ink: TRACK_COLORS.hereInk,
                              text: nextStopEta != null ? nextStopMinutesLabel(nextStopEta, t) : t("dayTrack.here"),
                              lead: nextStopEta != null,
                            }
                            : null}
                          label={routeSummaryText}
                        />
                      ) : null}
                      <DayTrackFooter
                        tone="dark"
                        left={startedAt ? (routeFirstVisited ? {
                          label: t("dayTrack.started", { time: startedAt }),
                          value: routeFirstVisited,
                        } : {
                          label: t("dayTrack.startedLabel"),
                          value: startedAt,
                        }) : null}
                        right={route.totalPoints === 0 ? null : route.remainingPoints === 0 ? {
                          label: t("dayTrack.left"),
                          value: t("dayTrack.allDone"),
                        } : route.nextPoint ? {
                          label: route.nextPoint.plannedTime
                            ? t("dayTrack.nextAt", { time: companyClock(new Date(route.nextPoint.plannedTime), companyTimezone) })
                            : t("dayTrack.next"),
                          value: route.nextPoint.contact?.displayName || route.nextPoint.customer?.name || t("todayV2.nextStopShort"),
                          sub: route.nextPoint.customer?.address ?? null,
                        } : null}
                      />
                      {workdayOpen && dayTime ? (
                        <View style={styles.routeDayRing} testID="today-day-ring">
                          <DayRing tone="dark" day={dayTime} t={t} sinceLabel={t("dayRing.since", { time: companyClock(new Date(dayTime.startedAt), companyTimezone) })} />
                        </View>
                      ) : null}
                    </View>
                    {/* The day as a line with its stops on it: the stops
                        behind the agent filled, the next one ringed. */}
                    <View style={styles.routeClients}>
                      {route.points.map((point, index) => {
                        const done = point.status === "VISITED"
                        const isNext = point.id === route.nextPoint?.id
                        // «Часы приёма» under each stop still ahead: open now
                        // for the next one, at its planned time for the rest.
                        // «Часы не указаны» only once some stop of the day has hours.
                        const hours = !done && (point.customer?.workingHours || routeHasHours)
                          ? stopHoursLine(
                            point.customer?.workingHours ?? null,
                            point.plannedTime ? new Date(point.plannedTime) : null,
                            new Date(),
                            isNext,
                            hoursLanguage,
                          )
                          : null
                        const visitedAt = done && point.visitedAt
                          ? new Date(point.visitedAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" })
                          : null
                        return (
                          <View key={point.id} style={styles.routeClientRow}>
                            <DayLineRail
                              state={dayStopState(point.status, false, isNext)}
                              first={index === 0}
                              last={index === route.points.length - 1}
                              filledAbove={index > 0 && route.points[index - 1].status === "VISITED"}
                              filledBelow={done}
                            />
                            <View style={[styles.routeClientCopy, isNext && styles.routeClientCopyNext]}>
                              <Text style={[styles.routeClientName, done && styles.routeClientNameDone, isNext && styles.routeClientNameNext]} numberOfLines={1}>
                                {[point.contact?.displayName, point.customer?.name].filter(Boolean).join(" · ") || t("todayV2.routeTitle")}
                              </Text>
                              {isNext ? <Text style={styles.routeClientNextText}>{t("todayV2.nextStopShort")}</Text> : null}
                              {hours ? (
                                <Text
                                  testID={`today-stop-hours-${index + 1}`}
                                  style={[
                                    styles.routeClientHours,
                                    hours.tone === "ok" && styles.routeClientHoursOk,
                                    hours.tone === "wait" && styles.routeClientHoursWait,
                                    hours.tone === "off" && styles.routeClientHoursOff,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {hours.text}
                                </Text>
                              ) : null}
                            </View>
                            {visitedAt ? <Text style={styles.routeClientTime}>{visitedAt}</Text> : null}
                          </View>
                        )
                      })}
                    </View>
                  </>
                ) : nextKind === "awaiting" && awaitingRoute ? (
                  <>
                    <View style={styles.routeSummaryHeader}>
                      <View style={styles.routeSummaryIcon}>
                        <Icon name={nextCopy.icon} size={22} color={fieldTheme.color.primary} />
                      </View>
                      <View style={styles.routeSummaryCopy}>
                        <Text style={styles.routeSummaryTitle}>{nextCopy.eyebrow}</Text>
                        <Text style={styles.routeSummaryMeta}>{nextCopy.body}</Text>
                      </View>
                    </View>
                    {/* The same list a running route gets, without what an
                        unapproved one cannot have: nothing is done, nothing is next. */}
                    <View style={styles.routeClients}>
                      {awaitingRoute.points.map((point, index) => (
                        <View key={point.id} style={styles.routeClientRow}>
                          <DayLineRail
                            state="planned"
                            first={index === 0}
                            last={index === awaitingRoute.points.length - 1}
                            filledAbove={false}
                            filledBelow={false}
                          />
                          <View style={styles.routeClientCopy}>
                            <Text style={styles.routeClientName} numberOfLines={1}>
                              {[point.contact?.displayName, point.customer?.name].filter(Boolean).join(" · ") || t("todayV2.routeTitle")}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.nextIcon}>
                      {nextKind === "loading"
                        ? <ActivityIndicator size="small" color={fieldTheme.color.primaryStrong} />
                        : <Icon name={nextCopy.icon} size={22} color={fieldTheme.color.primaryStrong} />}
                    </View>
                    <Text style={styles.nextEyebrow}>
                      {nextCopy.eyebrow}
                    </Text>
                    <Text style={styles.nextTitle}>
                      {nextCopy.title}
                    </Text>
                    <Text style={styles.nextBody}>
                      {nextCopy.body}
                    </Text>
                    {nextCopy.supporting ? (
                      <Text style={styles.nextSupporting}>
                        {nextCopy.supporting}
                      </Text>
                    ) : null}
                  </>
                )}
                {routeSource === "cached" && nextKind === "route" ? (
                  <View style={styles.cachedBadge}>
                    <Icon name="cloud-offline-outline" size={16} color={fieldTheme.color.amber} />
                    <Text style={styles.cachedBadgeText}>{t("todayV2.savedRoute")}</Text>
                  </View>
                ) : null}
                {nextKind === "tasks" && !stats && cachedOpenTasks != null ? (
                  <View style={styles.cachedBadge}>
                    <Icon name="cloud-offline-outline" size={16} color={fieldTheme.color.amber} />
                    <Text style={styles.cachedBadgeText}>{t("todayV2.savedTasks")}</Text>
                  </View>
                ) : null}
                {nextCopy.button ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={nextAction}
                    style={({ pressed }) => [styles.nextButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.nextButtonText}>
                      {nextCopy.button}
                    </Text>
                    <Icon
                      name={nextKind === "unknown" ? "refresh" : nextCopy.startRoute || nextCopy.startWorkday ? "play" : "arrow-forward"}
                      size={20}
                      color={fieldTheme.color.onColor}
                    />
                  </Pressable>
                ) : null}
              </View>
            )}
            {stats && stats.tasks.overdue > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => open("Tasks")}
                style={({ pressed }) => [styles.attentionRow, pressed && styles.pressed]}
              >
                <Icon name="alert-circle-outline" size={18} color={fieldTheme.color.coral} />
                <Text style={styles.attentionText}>
                  {t("todayV2.overdueTasks", { count: stats.tasks.overdue })}
                </Text>
                <Icon name="chevron-forward" size={18} color={fieldTheme.color.coral} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </ScrollView>
      <AttendanceQrScanner visible={!!scan && scan.scope===currentWorkdayKey && qr.available && !workdayPaused && !installation.blocked && !recovery.operation && !workdayStarting && !workdayEnding && !workdayFinishedToday} scope={currentWorkdayKey} action={scan?.action??'START'} onClose={()=>setScan(null)} onConfirm={async token=>{
        if(!scan || scan.scope!==currentWorkdayKey || (scan.action==='FINISH' && currentWorkday?.workdayId!==scan.workdayId) || (scan.action==='START' && currentWorkday))throw new Error('ATTENDANCE_QR_CHANGED')
        guardAttendanceQr(currentWorkdayKey);await syncWorkday(token);setScan(null)
      }}/>
      <ConfirmSheet
        visible={endDayConfirm}
        icon={staleClose ? "⚠️" : "🌙"}
        iconColor={staleClose ? fieldTheme.color.danger : fieldTheme.color.primaryStrong}
        title={staleClose ? t("todayV2.staleEndConfirmTitle") : t("todayV2.endDayConfirmTitle")}
        message={staleClose ? t("todayV2.staleEndConfirmBody", staleClose) : t("todayV2.endDayConfirmBody")}
        cancelText={staleClose ? t("common.cancel") : t("todayV2.endDayConfirmCancel")}
        confirmText={staleClose ? t("todayV2.staleEndNow") : t("todayV2.endDayConfirmAction")}
        destructive
        onCancel={() => setEndDayConfirm(false)}
        onConfirm={() => {
          setEndDayConfirm(false)
          syncWorkday().catch(() => {})
        }}
      />
      <ConfirmSheet
        visible={notice !== null}
        icon={notice?.icon}
        iconColor={fieldTheme.color.primaryStrong}
        title={notice?.title ?? ""}
        message={notice?.body ?? ""}
        confirmText={t("common.ok")}
        hideCancel
        onCancel={() => setNotice(null)}
        onConfirm={() => setNotice(null)}
      />
      <LightScreenStatusBar />
      <StatusBarBand tone="light" />
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: fieldTheme.color.canvas,
  },
  // White, like every tab's header (owner-approved colours, 2026-10-18):
  // green stays the accent, not the surface.
  header: {
    backgroundColor: fieldTheme.color.surface,
    borderBottomWidth: 1,
    borderBottomColor: fieldTheme.color.border,
    paddingHorizontal: fieldTheme.space.lg,
    paddingBottom: fieldTheme.space.xl,
  },
  headerInner: {
    width: "100%",
    maxWidth: 1120,
    alignSelf: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: fieldTheme.space.lg,
  },
  headerShortWindow: {
    paddingBottom: fieldTheme.space.md,
  },
  headerCopy: {
    flex: 1,
    gap: fieldTheme.space.xs,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.md,
  },
  headerButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
  },
  // Stretched: in a column the greeting's block otherwise takes the width of
  // its words, and with the bell pulled into its line «Salam, …» wrapped to
  // «Sal / am…» beside it (owner's phone, 2026-10-18, since 3.11.19).
  headerInnerCompact: {
    flexDirection: "column",
    alignItems: "stretch",
  },
  // Bold only where the eye should land: the greeting, names, numbers
  // (owner-approved mockup, 2026-10-18). Text set 800–900 everywhere made
  // nothing stand out.
  title: {
    flex: 1,
    color: fieldTheme.color.ink,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  date: {
    color: fieldTheme.color.inkMuted,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "400",
  },
  headerActions: {
    alignItems: "flex-end",
    gap: fieldTheme.space.sm,
  },
  headerActionsCompact: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  refreshButton: {
    minHeight: LAYOUT_TOUCH_TARGETS.compact,
    paddingHorizontal: fieldTheme.space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
    borderRadius: fieldTheme.radius.pill,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    backgroundColor: fieldTheme.color.surface,
  },
  refreshText: {
    color: fieldTheme.color.ink,
    fontSize: 13,
    fontWeight: "500",
  },
  content: {
    width: "100%",
    maxWidth: 1120,
    alignSelf: "center",
    paddingHorizontal: fieldTheme.space.lg,
    paddingTop: fieldTheme.space.lg,
    gap: fieldTheme.space.md,
  },
  contentTablet: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: fieldTheme.space.xl,
    paddingTop: fieldTheme.space.xl,
    gap: fieldTheme.space.xl,
  },
  primaryColumn: {
    gap: fieldTheme.space.md,
  },
  primaryColumnTablet: {
    flex: 1,
    minWidth: 0,
  },
  secondaryColumnTablet: {
    flex: 1.15,
    minWidth: 0,
  },
  // Buttons under the text on a tablet too. Beside it, «Fasilə» and «Günü
  // bitir» left the text 130 dp and «İş günü 11 sentyabr, 20:57-da başlayıb»
  // ran to three lines (Redmi Pad SE in landscape, 2026-09-14).
  workdayPanel: {
    minHeight: 126,
    padding: fieldTheme.space.lg,
    flexDirection: "column",
    alignItems: "stretch",
    gap: fieldTheme.space.md,
    // A white card on the tinted ground, lifted by a shadow instead of a
    // green outline (owner-approved mockup, 2026-10-18).
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  workdayCopy: {
    flex: 1,
    gap: fieldTheme.space.xs,
  },
  workdayTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: fieldTheme.color.amber,
  },
  statusDotActive: {
    backgroundColor: fieldTheme.color.success,
  },
  workdayTitle: {
    color: fieldTheme.color.ink,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: "700",
  },
  workdayBodyRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  workdayBodyText: { flex: 1 },
  workdayBody: {
    color: fieldTheme.color.inkMuted,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "400",
  },
  inlineError: {
    color: fieldTheme.color.danger,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
  workdayButton: {
    minHeight: LAYOUT_TOUCH_TARGETS.expandedTablet,
    paddingHorizontal: fieldTheme.space.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
    borderRadius: fieldTheme.radius.pill,
    backgroundColor: fieldTheme.color.primaryStrong,
  },
  workdayActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
  },
  workdayActionsPhone: {
    alignSelf: "stretch",
  },
  workdayButtonPhone: {
    flex: 1,
    paddingHorizontal: fieldTheme.space.md,
  },
  workdayBreakButton: {
    backgroundColor: fieldTheme.color.surface,
    borderWidth: 1,
    borderColor: fieldTheme.color.primary,
  },
  // «Günü bitir» is outlined like «Fasilə»: the screen's one filled button is
  // the route's (owner's rule, 2026-10-18).
  workdayButtonActive: {
    borderWidth: 1,
    borderColor: fieldTheme.color.primary,
    backgroundColor: fieldTheme.color.surface,
  },
  workdayButtonText: {
    color: fieldTheme.color.onColor,
    fontSize: 15,
    fontWeight: "500",
  },
  workdayButtonTextActive: {
    color: fieldTheme.color.primaryStrong,
  },
  nextPanel: {
    padding: fieldTheme.space.lg,
    alignItems: "flex-start",
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  // A new message is said by a green edge, not a green card.
  messageBanner: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.md, marginBottom: fieldTheme.space.md, borderWidth: 1, borderLeftWidth: 4, borderColor: fieldTheme.color.border, borderLeftColor: fieldTheme.color.primary, borderRadius: fieldTheme.radius.lg, backgroundColor: fieldTheme.color.surface },
  messageBannerIcon: { width: 28, alignItems: "center", justifyContent: "center" },
  messageBannerCopy: { flex: 1, minWidth: 0 },
  messageBannerLabel: { color: fieldTheme.color.primaryStrong, fontSize: 11, lineHeight: 14, fontWeight: "500", letterSpacing: 0.3 },
  messageBannerTitle: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700", marginTop: 1 },
  messageBannerBody: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  // The next step is a white card for every kind (owner-approved colours,
  // 2026-10-18): its kind shows in the edge, the one fill is its button. The
  // route's card has no edge: the day line is its colour (mockup approved
  // the same evening).
  nextPanelRoute: {},
  nextPanelTasks: {
    borderLeftWidth: 4,
    borderLeftColor: fieldTheme.color.blue,
  },
  nextPanelUnknown: {
    borderLeftWidth: 4,
    borderLeftColor: fieldTheme.color.amber,
  },
  nextEmptyRow: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.md,
    paddingHorizontal: fieldTheme.space.lg,
    paddingVertical: fieldTheme.space.sm,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  nextEmptyIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
  },
  nextEmptyCopy: { flex: 1, minWidth: 0 },
  nextEmptyTitle: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  nextEmptyAction: { color: fieldTheme.color.primaryStrong, fontSize: 12, lineHeight: 17, fontWeight: "500", marginTop: 2 },
  nextIcon: {
    width: 40,
    height: 40,
    marginBottom: fieldTheme.space.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: fieldTheme.radius.md,
  },
  nextEyebrow: {
    color: fieldTheme.color.primaryStrong,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    letterSpacing: 0.3,
  },
  nextTitle: {
    marginTop: fieldTheme.space.sm,
    color: fieldTheme.color.ink,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  nextBody: {
    marginTop: fieldTheme.space.sm,
    maxWidth: 560,
    color: fieldTheme.color.inkMuted,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "400",
  },
  nextSupporting: {
    marginTop: fieldTheme.space.xs,
    color: fieldTheme.color.inkMuted,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
  },
  // The green card of the day: the app's strong green, white words on it.
  routeDayCard: {
    alignSelf: "stretch",
    padding: fieldTheme.space.lg,
    borderRadius: fieldTheme.radius.lg,
    backgroundColor: fieldTheme.color.primaryStrong,
  },
  routeDayRing: { marginTop: fieldTheme.space.md, paddingTop: fieldTheme.space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: TRACK_COLORS.darkMuted },
  routeDayTitle: { color: TRACK_COLORS.darkMuted, fontSize: 12, lineHeight: 16, fontWeight: "600", letterSpacing: 0.4 },
  routeDayMeta: { marginTop: 2, color: TRACK_COLORS.darkMuted, fontSize: 13, lineHeight: 18, fontWeight: "400" },
  routeDayCount: { marginTop: 4, color: TRACK_COLORS.darkInk, fontSize: 30, lineHeight: 36, fontWeight: "700" },
  routeDayTotal: { color: TRACK_COLORS.darkMuted, fontSize: 15, fontWeight: "400" },
  routeSummaryHeader: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  routeSummaryIcon: { width: 34, alignItems: "center" },
  routeSummaryCopy: { flex: 1, minWidth: 0 },
  routeSummaryTitle: { color: fieldTheme.color.ink, fontSize: 18, lineHeight: 23, fontWeight: "700" },
  routeSummaryMeta: { marginTop: 2, color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18, fontWeight: "400" },
  routeClients: { alignSelf: "stretch", marginTop: fieldTheme.space.sm },
  // No padding above or below a row: the line of one stop meets the next.
  routeClientRow: { minHeight: 44, flexDirection: "row", alignItems: "stretch", gap: fieldTheme.space.md },
  routeClientCopy: { flex: 1, minWidth: 0, justifyContent: "center", paddingVertical: fieldTheme.space.xs },
  routeClientCopyNext: { paddingVertical: fieldTheme.space.sm },
  routeClientName: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "400" },
  routeClientNameDone: { color: fieldTheme.color.inkMuted },
  routeClientNameNext: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  routeClientNextText: { color: fieldTheme.color.primary, fontSize: 13, lineHeight: 17, fontWeight: "500" },
  routeClientHours: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 17, fontWeight: "500" },
  routeClientHoursOk: { color: fieldTheme.color.success },
  routeClientHoursWait: { color: fieldTheme.color.amber },
  routeClientHoursOff: { color: fieldTheme.color.danger },
  routeClientTime: { alignSelf: "center", color: fieldTheme.color.success, fontSize: 13, fontWeight: "500" },
  cachedBadge: {
    minHeight: 30,
    marginTop: fieldTheme.space.md,
    paddingHorizontal: fieldTheme.space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    borderRadius: fieldTheme.radius.pill,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
  },
  cachedBadgeText: {
    color: fieldTheme.color.amber,
    fontSize: 12,
    fontWeight: "500",
  },
  alwaysNotice: {
    marginTop: fieldTheme.space.md,
    padding: fieldTheme.space.md,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderColor: fieldTheme.color.border,
    borderLeftColor: fieldTheme.color.amber,
    borderRadius: fieldTheme.radius.lg,
    backgroundColor: fieldTheme.color.surface,
  },
  alwaysNoticeCopy: { flex: 1, minWidth: 0 },
  alwaysNoticeTitle: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  alwaysNoticeBody: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  alwaysNoticeAction: {
    alignSelf: "flex-start",
    minHeight: LAYOUT_TOUCH_TARGETS.expandedTablet,
    marginTop: fieldTheme.space.sm,
    paddingHorizontal: fieldTheme.space.lg,
    justifyContent: "center",
    borderRadius: fieldTheme.radius.pill,
    backgroundColor: fieldTheme.color.primaryStrong,
  },
  alwaysNoticeActionText: { color: fieldTheme.color.onColor, fontSize: 14, fontWeight: "500" },
  // Across the card: the screen's one filled button, as wide as the line above it.
  nextButton: {
    alignSelf: "stretch",
    minHeight: LAYOUT_TOUCH_TARGETS.expandedTablet,
    marginTop: fieldTheme.space.md,
    paddingHorizontal: fieldTheme.space.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
    borderRadius: fieldTheme.radius.pill,
    backgroundColor: fieldTheme.color.primaryStrong,
  },
  nextButtonText: {
    color: fieldTheme.color.onColor,
    fontSize: 15,
    fontWeight: "500",
  },
  // Overdue tasks: a white card said in coral — icon, words, arrow.
  attentionRow: {
    minHeight: 52,
    paddingHorizontal: fieldTheme.space.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    ...fieldTheme.card,
    borderRadius: fieldTheme.radius.lg,
  },
  attentionText: {
    flex: 1,
    color: fieldTheme.color.coral,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "500",
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.985 }],
  },
  disabled: {
    opacity: 0.6,
  },
}))
