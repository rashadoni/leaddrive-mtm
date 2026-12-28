import React, { useCallback, useEffect, useRef, useState } from "react"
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
import { useNavigation } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { api } from "../../services/api"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import { isTabletWidth } from "../../theme/layoutBreakpoints"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { myRequestCopy, myRequestLine, toMyRequest, type MyRequest } from "./my-requests"

const KIND_ICON: Record<MyRequest["kind"], string> = {
  doctor: "person-add-outline",
  workplace: "business-outline",
  data: "create-outline",
  place: "storefront-outline",
  location: "location-outline",
  hours: "time-outline",
  route: "git-branch-outline",
}

/**
 * «Daha çox → Sorğularım» (owner 2026-12-28, mock `docs/mockups/mtm-requests`
 * of the CRM): every request the agent sent — a new doctor, a doctor's
 * workplace or data, a place, a pin, hours, a route change — and what the
 * manager answered, with the reason of a refusal. Before this a request left
 * the phone and was seen again only on the one card it was sent from.
 */
export default function MyRequestsScreen() {
  const { i18n } = useTranslation()
  const copy = myRequestCopy(i18n.language)
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const headerTop = useHeaderTop()
  const tablet = isTabletWidth(useWindowDimensions().width)
  const [tab, setTab] = useState<"waiting" | "decided">("waiting")
  const [waiting, setWaiting] = useState<MyRequest[]>([])
  const [decided, setDecided] = useState<MyRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)
  const ticket = useRef(0)

  const load = useCallback(async () => {
    const mine = ++ticket.current
    try {
      const response = await api.getMyRequests()
      if (mine !== ticket.current) return
      const data = response?.data ?? {}
      setWaiting((Array.isArray(data.waiting) ? data.waiting : []).map(toMyRequest).filter(Boolean) as MyRequest[])
      setDecided((Array.isArray(data.decided) ? data.decided : []).map(toMyRequest).filter(Boolean) as MyRequest[])
      setFailed(false)
    } catch {
      if (mine === ticket.current) setFailed(true)
    } finally {
      if (mine === ticket.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => { load().catch(() => {}) }, [load])

  const rows = tab === "waiting" ? waiting : decided
  const when = (value: string) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(i18n.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  }

  return (
    <View style={styles.screen}>
      <LightScreenStatusBar />
      <View style={[styles.header, { paddingTop: headerTop }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={copy.back} onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={22} color={fieldTheme.color.ink} />
        </Pressable>
        <Text style={styles.title}>{copy.title}</Text>
      </View>
      <View style={styles.segment} accessibilityRole="tablist">
        {(["waiting", "decided"] as const).map((value) => {
          const on = tab === value
          const count = value === "waiting" ? waiting.length : decided.length
          return (
            <Pressable
              key={value}
              testID={`my-requests-tab-${value}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setTab(value)}
              style={[styles.segmentItem, on && styles.segmentItemOn]}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{value === "waiting" ? copy.waiting : copy.decided} · {count}</Text>
            </Pressable>
          )
        })}
      </View>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load().catch(() => {}) }} colors={[fieldTheme.color.primary]} />}
        contentContainerStyle={[styles.content, tablet && styles.contentTablet, { paddingBottom: Math.max(insets.bottom, fieldTheme.space.xxl) }]}
      >
        {loading ? (
          <View style={styles.state}><ActivityIndicator color={fieldTheme.color.primary} /><Text style={styles.stateText}>{copy.loading}</Text></View>
        ) : failed ? (
          <View style={styles.state}>
            <Icon name="cloud-offline-outline" size={34} color={fieldTheme.color.amber} />
            <Text style={styles.stateText}>{copy.failed}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setLoading(true); load().catch(() => {}) }} style={styles.retry}><Text style={styles.retryText}>{copy.retry}</Text></Pressable>
          </View>
        ) : rows.length === 0 ? (
          <View style={styles.state}>
            <Icon name="checkmark-done-outline" size={36} color={fieldTheme.color.primary} />
            <Text style={styles.stateText}>{tab === "waiting" ? copy.emptyWaiting : copy.emptyDecided}</Text>
          </View>
        ) : rows.map((row) => {
          const line = myRequestLine(row, copy)
          const tone = row.status === "APPROVED" ? styles.chipSuccess : row.status === "REJECTED" ? styles.chipDanger : row.status === "NEEDS_INFO" ? styles.chipAmber : styles.chipMuted
          return (
            <View key={`${row.source}:${row.id}`} style={styles.card} testID={`my-request-${row.id}`}>
              <View style={styles.cardTop}>
                <View style={styles.kindIcon}><Icon name={KIND_ICON[row.kind]} size={22} color={fieldTheme.color.primaryStrong} /></View>
                <View style={styles.cardCopy}>
                  <Text style={styles.cardTitle}>{copy.kinds[row.kind]}: {row.subject}</Text>
                  {line ? <Text style={styles.cardLine}>{line}</Text> : null}
                  <Text style={styles.cardWhen}>{when(row.reviewedAt ?? row.submittedAt)}</Text>
                </View>
                <Text style={[styles.chip, tone]}>{copy.status[row.status] ?? row.status}</Text>
              </View>
              {row.decisionComment && row.status !== "SUBMITTED" ? (
                <View style={[styles.answer, row.status === "REJECTED" && styles.answerDanger]}>
                  <Text style={styles.answerLabel}>{copy.managerSaid}</Text>
                  <Text style={styles.answerText}>{row.decisionComment}</Text>
                </View>
              ) : null}
            </View>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  header: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.sm, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  backButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, borderWidth: 1, borderColor: fieldTheme.color.border },
  title: { flex: 1, color: fieldTheme.color.ink, fontSize: 21, lineHeight: 27, fontWeight: "900" },
  segment: { flexDirection: "row", gap: fieldTheme.space.xs, margin: fieldTheme.space.lg, marginBottom: 0, padding: 4, borderRadius: 14, backgroundColor: fieldTheme.color.surfaceStrong },
  segmentItem: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 11 },
  segmentItemOn: { backgroundColor: fieldTheme.color.surface },
  segmentText: { color: fieldTheme.color.inkMuted, fontSize: 14, fontWeight: "800" },
  segmentTextOn: { color: fieldTheme.color.ink },
  content: { width: "100%", maxWidth: 820, alignSelf: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.lg },
  contentTablet: { padding: fieldTheme.space.xl },
  state: { minHeight: 260, alignItems: "center", justifyContent: "center", gap: fieldTheme.space.md },
  stateText: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  retry: { minHeight: 44, justifyContent: "center", borderRadius: 14, backgroundColor: fieldTheme.color.primary, paddingHorizontal: fieldTheme.space.lg },
  retryText: { color: fieldTheme.color.onColor, fontSize: 14, fontWeight: "900" },
  card: { gap: fieldTheme.space.sm, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md },
  kindIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: fieldTheme.color.primarySoft },
  cardCopy: { flex: 1, gap: 2 },
  cardTitle: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "800" },
  cardLine: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18 },
  cardWhen: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16 },
  chip: { overflow: "hidden", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: "800" },
  chipSuccess: { backgroundColor: fieldTheme.color.successSoft, color: fieldTheme.color.success },
  chipDanger: { backgroundColor: fieldTheme.color.dangerSoft, color: fieldTheme.color.danger },
  chipAmber: { backgroundColor: fieldTheme.color.amberSoft, color: fieldTheme.color.amber },
  chipMuted: { backgroundColor: fieldTheme.color.surfaceStrong, color: fieldTheme.color.inkMuted },
  answer: { gap: 2, padding: fieldTheme.space.sm, borderRadius: 12, backgroundColor: fieldTheme.color.surfaceStrong },
  answerDanger: { backgroundColor: fieldTheme.color.dangerSoft },
  answerLabel: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "800" },
  answerText: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 20 },
}))
