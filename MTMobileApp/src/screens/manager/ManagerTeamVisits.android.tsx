import React, { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { formatGpsPointTime } from "../../services/gps-history"
import { formatDistance } from "../../services/manager-employee-day"
import { matchesAgentName } from "../../services/agent-search"
import {
  agentTeamLine,
  agentVisitsOfDay,
  checkedInAway,
  FEED_PREVIEW_ROWS,
  isShortVisit,
  visitDoctorLine,
  type ManagerVisitFeed,
  type ManagerVisitHead,
} from "../../services/manager-visits"
import type { ManagerAgentTruth, ManagerTeamAgent } from "../../services/manager-location-truth"
import { statusLabel } from "../../lib/status-labels"
import { AgentSearchNoMatch } from "../../components/AgentSearchField"
import { agentInitials } from "./agent-day-card"

/**
 * «Komanda» → «Bu gün · vizitlər» and the agent card under the team map
 * (owner, 2026-12-02, mockup screens 1 and 2: «не видно детальной
 * информации кто какой визит сделал»; «нет показа на карте где кто
 * находится»). Rows come from GET /mobile/manager/visits; a row opens the
 * visit screen (ManagerVisit).
 */

function useClock(timezone: string | null | undefined) {
  const { i18n } = useTranslation()
  return (value: string | null | undefined) => (value ? formatGpsPointTime(value, i18n.language, timezone) : "—")
}

/** One visit as a row: who, when and how long, with whom, where. */
export function VisitRow({ visit, timezone, onOpen, divider, showAgent = true }: {
  visit: ManagerVisitHead
  timezone: string | null | undefined
  onOpen: () => void
  divider: boolean
  /** Off on the agent's own card: his name is its title. */
  showAgent?: boolean
}) {
  const { t, i18n } = useTranslation()
  const clock = useClock(timezone)
  const short = isShortVisit(visit)
  const doctor = visitDoctorLine(visit)
  const away = checkedInAway(visit) ? formatDistance(visit.distanceMeters, i18n.language) : null
  const title = showAgent ? visit.agent.name : doctor ?? visit.customer.name
  return (
    <Pressable
      testID={`manager-visit-row-${visit.id}`}
      accessibilityRole="button"
      accessibilityLabel={t("teamVisits.openVisitA11y", { name: [visit.agent.name, doctor ?? visit.customer.name].join(", ") })}
      onPress={onOpen}
      style={({ pressed }) => [styles.row, divider && styles.rowDivider, pressed && styles.pressed]}
    >
      <View style={styles.avatar}><Text style={styles.avatarText}>{agentInitials(visit.agent.name)}</Text></View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowLine} numberOfLines={2}>
          <Text style={styles.rowName}>{title}</Text>
          {visit.open ? null : (
            <Text style={styles.rowMeta}>
              {` · ${clock(visit.checkInAt)}–${clock(visit.checkOutAt)} · `}
              <Text style={short ? styles.shortMinutes : styles.rowMeta}>{t("teamVisits.minutes", { value: visit.minutes })}</Text>
            </Text>
          )}
        </Text>
        {visit.open ? (
          <View style={styles.chipRow}>
            <View style={[styles.chip, styles.chipOpen]}>
              <Text style={[styles.chipText, styles.chipOpenText]}>{t("teamVisits.openVisit", { value: visit.minutes })}</Text>
            </View>
            <Text style={styles.rowMeta}>{clock(visit.checkInAt)}</Text>
          </View>
        ) : null}
        {showAgent && doctor ? <Text style={styles.rowMeta} numberOfLines={1}>{doctor}</Text> : null}
        <Text style={styles.rowMeta} numberOfLines={1}>{visit.customer.name}</Text>
        {away ? (
          <View style={styles.chipRow}>
            <View style={[styles.chip, styles.chipAway]} testID={`manager-visit-away-${visit.id}`}>
              <Icon name="locate-outline" size={13} color={fieldTheme.color.coral} />
              <Text style={[styles.chipText, styles.chipAwayText]}>{t("teamVisits.awayFromClinic", { distance: away })}</Text>
            </View>
          </View>
        ) : null}
      </View>
      <Icon name="chevron-forward" size={18} color={fieldTheme.color.inkMuted} />
    </Pressable>
  )
}

/**
 * The day's visits of the team, the open ones first, as the server sorts
 * them. The search narrows it to the agents whose name answers; the first
 * rows stand on the page and «Hamısı» opens the rest in place — no frame of
 * its own to scroll.
 */
export function TeamVisitFeed({ feed, query, timezone, onOpen }: {
  feed: ManagerVisitFeed
  query: string
  timezone: string | null | undefined
  onOpen: (visit: ManagerVisitHead) => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const visits = feed.visits.filter((visit) => matchesAgentName(visit.agent.name, query))
  const shown = expanded ? visits : visits.slice(0, FEED_PREVIEW_ROWS)
  const more = visits.length > FEED_PREVIEW_ROWS
  return (
    <View style={styles.section} testID="manager-visit-feed">
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>{t("teamVisits.feedTitle")}</Text>
        {more ? (
          <Pressable
            accessibilityRole="button"
            testID="manager-visit-feed-all"
            onPress={() => setExpanded((value) => !value)}
            style={({ pressed }) => [styles.allButton, pressed && styles.pressed]}
          >
            <Text style={styles.allText}>{expanded ? t("teamVisits.showFewer") : t("teamVisits.showAll", { value: visits.length })}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.card}>
        {feed.visits.length === 0 ? (
          <Text style={styles.empty}>{t("teamVisits.feedEmpty")}</Text>
        ) : visits.length === 0 ? (
          <AgentSearchNoMatch testID="manager-visit-feed-no-match" />
        ) : shown.map((visit, index) => (
          <VisitRow key={visit.id} visit={visit} timezone={timezone} divider={index > 0} onOpen={() => onOpen(visit)} />
        ))}
      </View>
    </View>
  )
}

/**
 * The agent a pin of the team map was tapped for (mockup screen 2): who he
 * is, where he was last seen, today's visits, «Günü aç» and «Yaz».
 */
export function MapAgentCard({ agent, truth, feed, timezone, onOpenDay, onWrite, onOpenVisit, onClose }: {
  agent: ManagerTeamAgent
  truth: ManagerAgentTruth
  /** Null while the server has no day's feed: the visit lines are left out. */
  feed: ManagerVisitFeed | null
  timezone: string | null | undefined
  onOpenDay: () => void
  onWrite: () => void
  onOpenVisit: (visit: ManagerVisitHead) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const clock = useClock(timezone)
  const current = truth.isOnline && truth.gpsFreshness === "FRESH"
  const lastPointAt = truth.location?.recordedAt ?? null
  const day = agentVisitsOfDay(feed, agent.id)
  const ownVisits = (feed?.visits ?? []).filter((visit) => visit.agent.id === agent.id)
  const teamLine = agentTeamLine(agent) ?? statusLabel(t, "role", agent.role)
  return (
    <View style={styles.mapCard} testID={`manager-map-card-${agent.id}`}>
      <View style={styles.mapCardHeader}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{agentInitials(agent.name)}</Text></View>
        <View style={styles.rowCopy}>
          <Text style={styles.mapCardName} numberOfLines={2}>{agent.name}</Text>
          <Text style={styles.rowMeta} numberOfLines={1}>{teamLine}</Text>
        </View>
        <View style={[styles.chip, current ? styles.chipHere : styles.chipKnown]} testID="manager-map-card-status">
          <Text style={[styles.chipText, current ? styles.chipHereText : styles.chipKnownText]}>
            {current
              ? t("teamVisits.cardHere")
              : lastPointAt ? t("teamVisits.cardLastKnown", { time: clock(lastPointAt) }) : t("teamVisits.cardLastKnownNoTime")}
          </Text>
        </View>
      </View>
      {feed ? (
        <View style={styles.kv}>
          <View style={styles.kvCell}>
            <Text style={styles.kvValue}>{day.count}</Text>
            <Text style={styles.kvLabel}>{t("teamVisits.cardVisitsToday")}</Text>
          </View>
          <View style={styles.kvCell}>
            <Text style={styles.kvValue}>
              {day.latest ? `${clock(day.latest.checkInAt)}–${day.latest.open ? "…" : clock(day.latest.checkOutAt)}` : "—"}
            </Text>
            <Text style={styles.kvLabel}>{t("teamVisits.cardLastVisit")}</Text>
          </View>
        </View>
      ) : null}
      {ownVisits.length > 0 ? (
        <View style={styles.cardVisits}>
          <Text style={styles.cardVisitsTitle}>{t("teamVisits.cardVisitsTitle")}</Text>
          {ownVisits.map((visit, index) => (
            <VisitRow key={visit.id} visit={visit} timezone={timezone} divider={index > 0} showAgent={false} onOpen={() => onOpenVisit(visit)} />
          ))}
        </View>
      ) : null}
      <View style={styles.cardButtons}>
        <Pressable accessibilityRole="button" testID="manager-map-card-open-day" onPress={onOpenDay} style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}>
          <Text style={styles.outlineButtonText}>{t("teamVisits.openDay")}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" testID="manager-map-card-write" onPress={onWrite} style={({ pressed }) => [styles.fillButton, pressed && styles.pressed]}>
          <Text style={styles.fillButtonText}>{t("teamVisits.write")}</Text>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" testID="manager-map-card-close" onPress={onClose} style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
        <Text style={styles.closeText}>{t("teamVisits.close")}</Text>
      </Pressable>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  section: { gap: fieldTheme.space.sm },
  sectionHeading: { minHeight: 32, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: fieldTheme.space.sm, paddingHorizontal: 4 },
  sectionTitle: { flexShrink: 1, color: fieldTheme.color.ink, fontSize: 16, fontWeight: "600" },
  allButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: fieldTheme.space.sm },
  allText: { color: fieldTheme.color.primary, fontSize: 14, fontWeight: "600" },
  card: { paddingHorizontal: fieldTheme.space.md, paddingVertical: 4, ...fieldTheme.card, borderRadius: fieldTheme.radius.lg },
  empty: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, paddingVertical: fieldTheme.space.md },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, paddingVertical: fieldTheme.space.md },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fieldTheme.color.border },
  avatar: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: fieldTheme.color.surfaceStrong },
  avatarText: { color: fieldTheme.color.primaryStrong, fontSize: 14, fontWeight: "700" },
  rowCopy: { flex: 1, gap: 2 },
  rowLine: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19 },
  rowName: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "700" },
  rowMeta: { color: fieldTheme.color.inkMuted, fontSize: 12.5, lineHeight: 17 },
  shortMinutes: { color: fieldTheme.color.coral, fontSize: 12.5, lineHeight: 17, fontWeight: "700" },
  chipRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: fieldTheme.space.sm, marginTop: 2 },
  chip: { minHeight: 24, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, borderRadius: fieldTheme.radius.pill },
  chipText: { fontSize: 11.5, fontWeight: "600" },
  chipOpen: { backgroundColor: fieldTheme.color.primarySoft },
  chipOpenText: { color: fieldTheme.color.primaryStrong },
  chipAway: { backgroundColor: fieldTheme.color.coralSoft },
  chipAwayText: { color: fieldTheme.color.coral },
  chipHere: { backgroundColor: fieldTheme.color.successSoft },
  chipHereText: { color: fieldTheme.color.success },
  chipKnown: { backgroundColor: fieldTheme.color.blueSoft },
  chipKnownText: { color: fieldTheme.color.blue },
  pressed: { opacity: 0.72 },
  mapCard: { gap: fieldTheme.space.md, padding: fieldTheme.space.lg, ...fieldTheme.card, borderRadius: fieldTheme.radius.lg },
  mapCardHeader: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  mapCardName: { color: fieldTheme.color.ink, fontSize: 16, fontWeight: "700" },
  kv: { flexDirection: "row", gap: fieldTheme.space.sm },
  kvCell: { flex: 1, gap: 2, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.canvas },
  kvValue: { color: fieldTheme.color.ink, fontSize: 17, fontWeight: "700" },
  kvLabel: { color: fieldTheme.color.inkMuted, fontSize: 12 },
  cardVisits: { gap: 2 },
  cardVisitsTitle: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "600", letterSpacing: 0.4 },
  cardButtons: { flexDirection: "row", gap: fieldTheme.space.sm },
  outlineButton: { flex: 1, minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, borderWidth: 2, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.surface },
  outlineButtonText: { color: fieldTheme.color.primaryStrong, fontSize: 15, fontWeight: "600" },
  fillButton: { flex: 1, minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, borderWidth: 2, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.primary },
  fillButtonText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "600" },
  closeButton: { minHeight: 40, alignSelf: "center", justifyContent: "center", paddingHorizontal: fieldTheme.space.lg },
  closeText: { color: fieldTheme.color.inkMuted, fontSize: 14, fontWeight: "500" },
}))
