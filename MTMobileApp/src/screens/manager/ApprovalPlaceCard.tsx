import React from "react"
import { StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { useTranslation } from "react-i18next"
import GuideSpot from "../../components/guide/GuideSpot"
import PlacesMap from "../../components/PlacesMap"
import { formatLocalizedDateTime } from "../../lib/format-localized-date"
import { approvalDistanceTone, type ApprovalItem, type ApprovalPlace, type ApprovalPlaceMove } from "../../services/manager-approvals"
import type { PlacesMapPoint } from "../maps/places-map"
import { formatLocationFixDistance } from "../base/organization-location-fix-model"
import { fieldTheme, themed } from "../../theme/fieldTheme"

function located(place: ApprovalPlace | null): place is ApprovalPlace & { latitude: number; longitude: number } {
  return !!place && place.latitude !== null && place.longitude !== null
}

/** The points of the card's map: the old place, the new one and the agent's phone. */
export function approvalMapPoints(move: ApprovalPlaceMove, labels: { old: string; new: string; agent: string }): PlacesMapPoint[] {
  const points: PlacesMapPoint[] = []
  if (located(move.from)) points.push({ latitude: move.from.latitude, longitude: move.from.longitude, label: labels.old, tone: "old" })
  if (located(move.to)) points.push({ latitude: move.to.latitude, longitude: move.to.longitude, label: labels.new, tone: "new" })
  // The agent's point alone, without a place to measure it against, says nothing.
  if (move.requester && points.length > 0) {
    points.push({ latitude: move.requester.latitude, longitude: move.requester.longitude, label: labels.agent, tone: "agent" })
  }
  return points
}

/**
 * «Təsdiqlər» (owner-approved mockup 2026-12-02, «было → стало»): a doctor's
 * workplace request shows where the doctor was («Köhnə», closing with the
 * decision) and where he goes («Yeni», marked when the place is not in the
 * base yet); a new doctor's request names the clinic of the base or the new
 * place. Both show the places on a small map and how far the agent's phone
 * was from the new place when he sent the request. The decision buttons are
 * the queue's own.
 */
export default function ApprovalPlaceCard({ item, move, busy, onApprove, onReject, approveLabel, spot = false }: {
  item: ApprovalItem
  move: ApprovalPlaceMove
  busy: boolean
  onApprove?: (id: string) => void
  onReject?: (id: string) => void
  approveLabel?: string
  spot?: boolean
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const units = { m: t("workplaceApproval.unitM"), km: t("workplaceApproval.unitKm") }
  const distance = move.requesterMeters === null ? null : formatLocationFixDistance(move.requesterMeters, language, units)
  const tone = move.requesterMeters === null ? null : approvalDistanceTone(move.requesterMeters)
  const points = approvalMapPoints(move, {
    old: t("workplaceApproval.mapOld"),
    new: t("workplaceApproval.mapNew"),
    agent: distance ? t("workplaceApproval.mapAgent", { distance }) : t("workplaceApproval.mapAgentPlain"),
  })
  const title = move.kind === "workplace" ? t("workplaceApproval.moveTitle") : t("workplaceApproval.newDoctorTitle")
  const who = move.kind === "workplace" ? item.subject ?? item.primary : item.primary
  const placeLine = move.kind === "newDoctor" && move.to
    ? t(move.to.isNew ? "workplaceApproval.newPlaceLine" : "workplaceApproval.basePlaceLine", {
        place: [
          move.to.name,
          move.to.address,
          move.to.isNew && !move.to.address && located(move.to) ? t("workplaceApproval.byPoint") : null,
        ].filter(Boolean).join(" · "),
      })
    : null

  return (
    <View style={styles.card} testID={`approval-place-${item.id}`}>
      {spot ? <GuideSpot id="approvals.first" /> : null}
      <View style={styles.titleRow}>
        <Text style={styles.title}>{title}</Text>
        {item.submittedAt ? <Text style={styles.time}>{formatLocalizedDateTime(item.submittedAt, language)}</Text> : null}
      </View>
      <Text style={styles.who}>
        {who}
        {item.agentName ? <Text style={styles.muted}> · {item.agentName}</Text> : null}
      </Text>
      {item.reason ? <Text style={styles.muted}>{item.reason}</Text> : null}

      {move.kind === "workplace" ? (
        <View style={styles.sides}>
          {move.from ? (
            <View style={[styles.side, styles.sideOld]} testID="approval-place-old">
              <Text style={styles.sideLabel}>{t("workplaceApproval.old")}</Text>
              <Text style={styles.sideName}>{move.from.name}</Text>
              <Text style={styles.sideNote}>{t("workplaceApproval.closes")}</Text>
            </View>
          ) : null}
          {move.from && move.to ? <Text style={styles.arrow}>→</Text> : null}
          {move.to ? (
            <View style={[styles.side, styles.sideNew]} testID="approval-place-new">
              <Text style={styles.sideLabel}>{t("workplaceApproval.new")}</Text>
              <Text style={styles.sideName}>{move.to.name}</Text>
              {move.to.address ? <Text style={styles.sideNote}>{move.to.address}</Text> : null}
              {move.to.isNew ? <Text style={styles.newMark}>{t("workplaceApproval.newPlace")}</Text> : null}
            </View>
          ) : null}
        </View>
      ) : placeLine ? (
        <Text style={styles.placeLine} testID="approval-place-line">{placeLine}</Text>
      ) : null}

      {points.length > 0 ? <PlacesMap points={points} height={140} testID="approval-place-map" /> : null}

      {distance && tone ? (
        <Text style={[styles.distance, tone === "near" ? styles.distanceNear : styles.distanceFar]} testID="approval-place-distance">
          {t("workplaceApproval.distance", { distance })}
        </Text>
      ) : null}

      {onApprove ? (
        <View style={styles.buttons}>
          {onReject ? (
            <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.reject, busy && styles.busy]} disabled={busy} onPress={() => onReject(item.id)}>
              <Text style={styles.rejectText}>{t("managerShell.reject")}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.approve, busy && styles.busy]} disabled={busy} onPress={() => onApprove(item.id)}>
            <Text style={styles.approveText}>{approveLabel ?? t("managerShell.approve")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  card: { gap: fieldTheme.space.sm, backgroundColor: fieldTheme.color.surface, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.md, borderWidth: 1, borderColor: fieldTheme.color.border },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: fieldTheme.space.sm },
  title: { flex: 1, fontSize: 14, fontWeight: "700", color: fieldTheme.color.ink },
  time: { fontSize: 11, fontWeight: "700", color: fieldTheme.color.blue, backgroundColor: fieldTheme.color.blueSoft, borderRadius: fieldTheme.radius.pill, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  who: { fontSize: 14, fontWeight: "700", color: fieldTheme.color.ink },
  muted: { fontSize: 12, lineHeight: 17, fontWeight: "400", color: fieldTheme.color.inkMuted },
  sides: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.xs },
  side: { flex: 1, gap: 2, borderRadius: fieldTheme.radius.sm, padding: fieldTheme.space.sm },
  sideOld: { backgroundColor: fieldTheme.color.coralSoft },
  sideNew: { backgroundColor: fieldTheme.color.successSoft },
  sideLabel: { fontSize: 11, color: fieldTheme.color.inkMuted },
  sideName: { fontSize: 13, lineHeight: 18, fontWeight: "600", color: fieldTheme.color.ink },
  sideNote: { fontSize: 12, lineHeight: 16, color: fieldTheme.color.inkMuted },
  newMark: { alignSelf: "flex-start", fontSize: 11, fontWeight: "700", color: fieldTheme.color.success, borderWidth: 1, borderColor: fieldTheme.color.success, borderRadius: fieldTheme.radius.pill, paddingHorizontal: 6, marginTop: 2 },
  arrow: { fontSize: 16, color: fieldTheme.color.inkMuted },
  placeLine: { fontSize: 12, lineHeight: 17, color: fieldTheme.color.ink },
  distance: { fontSize: 12, lineHeight: 17, borderRadius: fieldTheme.radius.sm, padding: fieldTheme.space.sm, overflow: "hidden" },
  distanceNear: { color: fieldTheme.color.success, backgroundColor: fieldTheme.color.successSoft },
  distanceFar: { color: fieldTheme.color.amber, backgroundColor: fieldTheme.color.amberSoft },
  buttons: { flexDirection: "row", gap: fieldTheme.space.sm },
  button: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.sm, paddingHorizontal: 12 },
  reject: { borderWidth: 1, borderColor: fieldTheme.color.danger },
  rejectText: { color: fieldTheme.color.danger, fontSize: 13, fontWeight: "700" },
  approve: { backgroundColor: fieldTheme.color.successFill },
  approveText: { color: fieldTheme.color.onColor, fontSize: 13, fontWeight: "700" },
  busy: { opacity: 0.5 },
}))
