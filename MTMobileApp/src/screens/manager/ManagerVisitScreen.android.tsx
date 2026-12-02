import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { managerApi } from "../../services/manager-api"
import { formatGpsPointTime, gpsDateKey } from "../../services/gps-history"
import { formatDistance } from "../../services/manager-employee-day"
import { isShortVisit, pagesShare, toManagerVisitDetail, type ManagerVisitDetail } from "../../services/manager-visits"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { statusLabel } from "../../lib/status-labels"
import { useBootstrapStore } from "../../store/bootstrap"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"

/**
 * One visit of the manager's team (owner, 2026-12-02, mockup screen 3: «не
 * видно … что делал во время визитов»). Opened from «Bu gün · vizitlər», from
 * an agent's card under the team map and from a visited stop of the
 * employee's day. What the server did not record is said in words —
 * «qeyd yoxdur», «yoxdur», «təyin edilməyib» — never left blank.
 */
export default function ManagerVisitScreen() {
  const navigation = useNavigation()
  const route = useRoute<RouteProp<RootStackParamList, "ManagerVisit">>()
  const { visitId } = route.params
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const headerTop = useHeaderTop()
  const timezone = useBootstrapStore((state) => state.data?.timezone)
  const [visit, setVisit] = useState<ManagerVisitDetail | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "failed" | "notFound">("loading")
  const [refreshing, setRefreshing] = useState(false)
  const requestId = useRef(0)

  const load = useCallback(async (mode: "initial" | "manual") => {
    const current = ++requestId.current
    if (mode === "manual") setRefreshing(true)
    try {
      const response = await managerApi.getTeamVisit(visitId)
      if (current !== requestId.current) return
      const detail = toManagerVisitDetail(response)
      setVisit(detail)
      setState(detail ? "ready" : "notFound")
    } catch (error: any) {
      if (current !== requestId.current || error?.message === "SESSION_EXPIRED") return
      // A visit outside his line is a 404 by design; anything else keeps what is on screen.
      if (error?.status === 404) {
        setVisit(null)
        setState("notFound")
      } else {
        setState((previous) => (previous === "ready" ? previous : "failed"))
      }
    } finally {
      if (current === requestId.current) setRefreshing(false)
    }
  }, [visitId])

  useEffect(() => { void load("initial") }, [load])

  const time = (value: string | null | undefined) => (value ? formatGpsPointTime(value, language, timezone) : "—")
  const dayChip = visit
    ? formatLocalizedDate(gpsDateKey(new Date(visit.checkInAt), timezone), language, { day: "numeric", month: "long", timeZone: "UTC" })
    : null

  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void load("manual") }} colors={[fieldTheme.color.primary]} tintColor={fieldTheme.color.primary} />}
      >
        <View style={[styles.top, { paddingTop: headerTop }]}>
          <Pressable testID="manager-visit-back" accessibilityRole="button" onPress={() => navigation.goBack()} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Icon name="arrow-back" size={18} color={fieldTheme.color.primary} />
            <Text style={styles.backText}>{t("managerVisit.back")}</Text>
          </Pressable>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{t("managerVisit.title")}</Text>
            {dayChip ? <View style={[styles.chip, styles.chipBlue]}><Text style={[styles.chipText, styles.chipBlueText]}>{dayChip}</Text></View> : null}
          </View>
        </View>

        <View style={styles.body}>
          {state === "loading" && !visit ? (
            <View style={styles.state}>
              <ActivityIndicator color={fieldTheme.color.primary} />
              <Text style={styles.stateText}>{t("managerVisit.loading")}</Text>
            </View>
          ) : state === "notFound" ? (
            <View style={styles.state} testID="manager-visit-not-found">
              <Icon name="eye-off-outline" size={30} color={fieldTheme.color.inkMuted} />
              <Text style={styles.stateText}>{t("managerVisit.notFound")}</Text>
            </View>
          ) : state === "failed" && !visit ? (
            <View style={styles.state} testID="manager-visit-failed">
              <Icon name="cloud-offline-outline" size={30} color={fieldTheme.color.amber} />
              <Text style={styles.stateText}>{t("managerVisit.loadFailed")}</Text>
              <Pressable accessibilityRole="button" onPress={() => { void load("manual") }} style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
                <Text style={styles.retryText}>{t("managerVisit.retry")}</Text>
              </Pressable>
            </View>
          ) : visit ? (
            <VisitDetail visit={visit} time={time} />
          ) : null}
        </View>
      </ScrollView>
    </View>
  )
}

function VisitDetail({ visit, time }: { visit: ManagerVisitDetail; time: (value: string | null | undefined) => string }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const short = isShortVisit(visit)
  const distance = visit.atDoor === null ? null : formatDistance(visit.distanceMeters, language)
  const doctor = visit.contact?.displayName ?? null
  const nextStep = visit.nextActionDueAt
    ? formatLocalizedDate(visit.nextActionDueAt, language, { day: "numeric", month: "long" })
    : t("managerVisit.notSet")
  const note = [visit.resultNotes, visit.notes].filter(Boolean).join(" · ")
  return (
    <>
      <View style={styles.card} testID="manager-visit-head">
        <Text style={styles.doctor}>
          {doctor ?? t("managerVisit.noDoctor")}
          {visit.contact?.specialtyName ? <Text style={styles.meta}>{` · ${visit.contact.specialtyName}`}</Text> : null}
        </Text>
        <Text style={styles.meta}>{visit.customer.name}</Text>
        <Text style={styles.meta}>{t("managerVisit.agent", { name: visit.agent.name })}</Text>
        <View style={styles.chips}>
          {visit.joint ? (
            <View style={[styles.chip, styles.chipGreen]} testID="manager-visit-joint">
              <Text style={[styles.chipText, styles.chipGreenText]}>{t("managerVisit.joint")}</Text>
            </View>
          ) : null}
          {visit.routeStop || !visit.onRoute ? (
            <View style={[styles.chip, styles.chipMuted]}>
              <Text style={[styles.chipText, styles.chipMutedText]}>
                {visit.routeStop ? t("managerVisit.routeStop", { value: visit.routeStop }) : t("managerVisit.offRoute")}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.tiles}>
          <Tile value={`${time(visit.checkInAt)}–${visit.open ? t("managerVisit.stillThere") : time(visit.checkOutAt)}`} label={t("managerVisit.cameLeft")} />
          <Tile value={t("managerVisit.minutes", { value: visit.minutes })} label={t("managerVisit.duration")} tone={short ? "coral" : "plain"} testID="manager-visit-minutes" />
          {distance ? (
            <Tile
              value={distance}
              label={t(visit.atDoor ? "managerVisit.atDoor" : "managerVisit.notAtDoor")}
              tone={visit.atDoor ? "green" : "coral"}
              testID="manager-visit-distance"
            />
          ) : null}
          <Tile value={t("managerVisit.seconds", { value: visit.presentationSeconds })} label={t("managerVisit.onPresentations")} />
        </View>
      </View>

      <View style={styles.sectionRow}>
        <Text style={styles.section}>{t("managerVisit.presentationsTitle", { value: visit.presentationList.length })}</Text>
        {visit.presentationList.length > 0 ? <Text style={styles.sectionAside}>{t("managerVisit.presentationsTotal", { value: visit.presentationSeconds })}</Text> : null}
      </View>
      <View style={styles.card} testID="manager-visit-presentations">
        {visit.presentationList.length === 0 ? (
          <Text style={styles.empty}>{t("managerVisit.noPresentations")}</Text>
        ) : visit.presentationList.map((item, index) => (
          <View key={item.id} style={[styles.presentation, index > 0 && styles.divider]}>
            <Text style={styles.presentationName} numberOfLines={2}>{item.name}</Text>
            <Text style={styles.meta}>
              {item.pageCount ? t("managerVisit.pages", { seen: item.pagesSeen, total: item.pageCount }) : t("managerVisit.pagesSeen", { seen: item.pagesSeen })}
            </Text>
            <View style={styles.bar}><View style={[styles.barFill, { width: `${Math.round(pagesShare(item) * 100)}%` as `${number}%` }]} /></View>
            <Text style={styles.seconds}>{t("managerVisit.seconds", { value: item.seconds })}</Text>
          </View>
        ))}
      </View>

      <Text style={styles.section}>{t("managerVisit.resultTitle")}</Text>
      <View style={styles.card} testID="manager-visit-result">
        <Line label={t("managerVisit.outcome")} value={visit.outcome ? statusLabel(t, "visitOutcome", visit.outcome) : t("managerVisit.noNote")} />
        {note ? <Line label={t("managerVisit.notes")} value={note} /> : null}
        <Line label={t("managerVisit.photos")} value={visit.photos > 0 ? String(visit.photos) : t("managerVisit.none")} />
        <Line label={t("managerVisit.nextStep")} value={nextStep} />
        <Line label={t("managerVisit.tasks")} value={visit.tasks.total > 0 ? `${visit.tasks.done} / ${visit.tasks.total}` : t("managerVisit.none")} />
      </View>
    </>
  )
}

function Tile({ value, label, tone = "plain", testID }: { value: string; label: string; tone?: "plain" | "coral" | "green"; testID?: string }) {
  return (
    <View style={[styles.tile, tone === "coral" && styles.tileCoral, tone === "green" && styles.tileGreen]} testID={testID}>
      <Text style={[styles.tileValue, tone === "coral" && styles.coralText, tone === "green" && styles.greenText]}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  content: { paddingBottom: fieldTheme.space.xxl },
  top: { backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.md, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border },
  back: { minHeight: LAYOUT_TOUCH_TARGETS.compact, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  backText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "800" },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: fieldTheme.space.sm },
  title: { flexShrink: 1, color: fieldTheme.color.ink, fontSize: 24, lineHeight: 30, fontWeight: "900" },
  body: { padding: fieldTheme.space.lg, gap: fieldTheme.space.md },
  state: { alignItems: "center", gap: fieldTheme.space.md, paddingVertical: fieldTheme.space.xxl },
  stateText: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  retry: { minHeight: LAYOUT_TOUCH_TARGETS.compact, justifyContent: "center", paddingHorizontal: fieldTheme.space.lg },
  retryText: { color: fieldTheme.color.primary, fontSize: 14, fontWeight: "900" },
  card: { gap: 4, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.md },
  doctor: { color: fieldTheme.color.ink, fontSize: 16, fontWeight: "800" },
  meta: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18, fontWeight: "400" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  chip: { minHeight: 26, justifyContent: "center", paddingHorizontal: 10, borderRadius: fieldTheme.radius.pill },
  chipText: { fontSize: 12, fontWeight: "700" },
  chipBlue: { backgroundColor: fieldTheme.color.blueSoft },
  chipBlueText: { color: fieldTheme.color.blue },
  chipGreen: { backgroundColor: fieldTheme.color.primarySoft },
  chipGreenText: { color: fieldTheme.color.primaryStrong },
  chipMuted: { backgroundColor: fieldTheme.color.surfaceStrong },
  chipMutedText: { color: fieldTheme.color.inkMuted },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.sm },
  tile: { width: "48%", flexGrow: 1, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.md, backgroundColor: fieldTheme.color.canvas },
  tileCoral: { backgroundColor: fieldTheme.color.coralSoft },
  tileGreen: { backgroundColor: fieldTheme.color.successSoft },
  tileValue: { color: fieldTheme.color.ink, fontSize: 18, fontWeight: "900" },
  coralText: { color: fieldTheme.color.coral },
  greenText: { color: fieldTheme.color.success },
  tileLabel: { color: fieldTheme.color.inkMuted, fontSize: 12, marginTop: 2 },
  sectionRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.sm },
  section: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "900", letterSpacing: 0.5, marginTop: fieldTheme.space.sm },
  sectionAside: { color: fieldTheme.color.inkMuted, fontSize: 12 },
  empty: { color: fieldTheme.color.inkMuted, fontSize: 14, paddingVertical: fieldTheme.space.sm },
  presentation: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, paddingVertical: fieldTheme.space.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fieldTheme.color.border },
  presentationName: { flex: 1, color: fieldTheme.color.ink, fontSize: 14, fontWeight: "800" },
  bar: { width: 56, height: 6, overflow: "hidden", borderRadius: fieldTheme.radius.pill, backgroundColor: fieldTheme.color.surfaceStrong },
  barFill: { height: 6, borderRadius: fieldTheme.radius.pill, backgroundColor: fieldTheme.color.primary },
  seconds: { minWidth: 48, textAlign: "right", color: fieldTheme.color.ink, fontSize: 13, fontWeight: "800" },
  line: { flexDirection: "row", justifyContent: "space-between", gap: fieldTheme.space.md, paddingVertical: 6 },
  lineLabel: { color: fieldTheme.color.inkMuted, fontSize: 14 },
  lineValue: { flexShrink: 1, textAlign: "right", color: fieldTheme.color.ink, fontSize: 14, fontWeight: "800" },
  pressed: { opacity: 0.72 },
}))
