import React, { useEffect, useMemo, useState } from "react"
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import PhotoCaptureModal from "../../components/PhotoCaptureModal"
import { useStorePlanograms } from "../../hooks/useStorePlanograms"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { api } from "../../services/api"
import { notify } from "../../services/app-feedback"
import { lastKnownPosition } from "../../services/location"
import { enqueueMediaUpload, photoIdentity } from "../../services/media-outbox"
import { runMobileSync } from "../../services/sync-engine"
import { readVisitPosition } from "../../services/visit-position"
import {
  enqueuePlanogramReport,
  keepShelfPhoto,
  pendingPlanogramReports,
  planogramPicture,
  planogramScore,
  workFor,
  workKey,
  type PhotoStage,
  type PlanogramItem,
  type PlanogramMark,
  type PlanogramShelf,
  type StorePlanogram,
} from "../../services/visit-planograms"
import { usePlanogramStore } from "../../store/planograms"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { isTwoPaneWidth } from "../../theme/layoutBreakpoints"

/**
 * The shelf of the store the agent is in (owner, 2026-12-13): photograph it as
 * it is, set it by the picture, mark what the store does not have, photograph
 * it again. Nothing is recognised by itself — what he marks is what the office
 * starts from.
 */

/** Coverage answers within this, or the agent is told it will go by itself. */
const SEND_WAIT_MS = 6_000

async function syncNow(): Promise<void> {
  // A sync already running was started before this was queued.
  await runMobileSync().catch(() => {})
  await runMobileSync().catch(() => {})
}

export default function VisitPlanogramsScreen() {
  const navigation = useNavigation()
  const { visitId, customerId, customerName } = useRoute<RouteProp<RootStackParamList, "VisitPlanograms">>().params
  const { t } = useTranslation()
  const headerTop = useHeaderTop()
  const insets = useSafeAreaInsets()
  const { planograms } = useStorePlanograms({ id: visitId, customer: { id: customerId } })
  const work = usePlanogramStore((state) => state.work)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = planograms.length === 1 ? planograms[0] : planograms.find((planogram) => planogram.id === openId) ?? null
  const back = () => (open && planograms.length > 1 ? setOpenId(null) : navigation.goBack())

  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <ScrollView key={open?.id ?? "list"} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, fieldTheme.space.xl) }}>
        <View style={[styles.top, { paddingTop: headerTop }]}>
          <Pressable testID="planogram-back" accessibilityRole="button" onPress={back} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Icon name="arrow-back" size={18} color={fieldTheme.color.primary} />
            <Text style={styles.backText}>{t(open && planograms.length > 1 ? "planogram.allShelves" : "planogram.backToVisit")}</Text>
          </Pressable>
          <Text style={styles.title}>{open ? open.section ?? open.name : t("planogram.title")}</Text>
          {customerName ? <Text style={styles.store}>{customerName}</Text> : null}
        </View>
        {open ? (
          <Shelf key={open.versionId} planogram={open} visitId={visitId} customer={{ id: customerId, name: customerName ?? "" }} onSent={() => (planograms.length > 1 ? setOpenId(null) : navigation.goBack())} />
        ) : (
          <View style={styles.body}>
            <Text style={styles.lead}>{t(planograms.length ? "planogram.pick" : "planogram.none")}</Text>
            {planograms.map((planogram) => {
              const own = workFor(planogram, work[workKey(visitId, planogram.id)])
              return (
                <Pressable key={planogram.id} accessibilityRole="button" onPress={() => setOpenId(planogram.id)} style={({ pressed }) => [styles.card, styles.pick, pressed && styles.pressed]}>
                  <View style={styles.pickCopy}>
                    <Text style={styles.pickTitle}>{planogram.section ?? planogram.name}</Text>
                    {planogram.section ? <Text style={styles.muted}>{planogram.name}</Text> : null}
                    {own.sentAt ? <Text style={styles.ready}>{t("planogram.ready", { percent: planogramScore(planogram, own.marks).percent })}</Text> : null}
                  </View>
                  <Icon name={own.sentAt ? "checkmark-circle" : "chevron-forward"} size={22} color={own.sentAt ? fieldTheme.color.success : fieldTheme.color.inkMuted} />
                </Pressable>
              )
            })}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

function Shelf({ planogram, visitId, customer, onSent }: { planogram: StorePlanogram; visitId: string; customer: { id: string; name: string }; onSent: () => void }) {
  const { t } = useTranslation()
  const { width: windowWidth } = useWindowDimensions()
  const twoPanes = isTwoPaneWidth(windowWidth)
  const saveWork = usePlanogramStore((state) => state.saveWork)
  const kept = usePlanogramStore((state) => state.work[workKey(visitId, planogram.id)])
  const work = useMemo(() => workFor(planogram, kept), [kept, planogram])
  const [picture, setPicture] = useState<string | null>(null)
  const [camera, setCamera] = useState<PhotoStage | null>(null)
  const [needsPhoto, setNeedsPhoto] = useState(false)
  const [sending, setSending] = useState(false)
  const { percent } = planogramScore(planogram, work.marks)
  const photos = work.photos.BEFORE + work.photos.AFTER

  useEffect(() => {
    let alive = true
    planogramPicture(planogram, (url) => api.authorizedDocumentSource(url)).then((path) => { if (alive && path) setPicture(`file://${path}`) }).catch(() => {})
    return () => { alive = false }
  }, [planogram])

  const save = (change: Partial<typeof work>) => saveWork(visitId, planogram.id, { ...workFor(planogram, usePlanogramStore.getState().work[workKey(visitId, planogram.id)]), ...change })
  const mark = (key: string, next: PlanogramMark | null) => {
    const { [key]: _old, ...rest } = work.marks
    save({ marks: next ? { ...rest, [key]: next } : rest, sentAt: null })
  }

  const takePhoto = async (path: string, stage: PhotoStage) => {
    const shot = photoIdentity()
    setNeedsPhoto(false)
    const taken = workFor(planogram, usePlanogramStore.getState().work[workKey(visitId, planogram.id)]).photos
    save({ photos: { ...taken, [stage]: taken[stage] + 1 } })
    const [filePath, position] = await Promise.all([keepShelfPhoto(path), readVisitPosition(10_000).catch(() => null)])
    await enqueueMediaUpload({
      filePath, visitId, category: "PLANOGRAM", latitude: position?.latitude, longitude: position?.longitude,
      ...shot, planogramId: planogram.id, planogramStage: stage,
    })
    await syncNow()
  }

  const send = async () => {
    if (!photos) return setNeedsPhoto(true)
    setSending(true)
    const madeAt = new Date().toISOString()
    try {
      await enqueuePlanogramReport({ visitId, planogramId: planogram.id, versionId: planogram.versionId, marks: work.marks, madeAt })
      save({ sentAt: madeAt })
      await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, SEND_WAIT_MS))])
      const waits = (await pendingPlanogramReports()).some((report) => report.visitId === visitId && report.planogramId === planogram.id)
      notify(waits
        ? { tone: "info", title: t("planogram.keptTitle"), message: t("planogram.keptBody") }
        : { tone: "success", title: t("planogram.sentTitle"), message: t("planogram.sentBody", { percent }) })
      onSent()
    } catch {
      notify({ tone: "error", title: t("common.error"), message: t("planogram.sendFailed") })
    } finally {
      setSending(false)
    }
  }

  const agent = api.currentAgent
  const photoStep = (stage: PhotoStage, title: string, hint: string) => (
    <View style={styles.card}>
      <Text style={styles.step}>{title}</Text>
      <Text style={styles.muted}>{hint}</Text>
      <Pressable testID={`planogram-photo-${stage.toLowerCase()}`} accessibilityRole="button" onPress={() => setCamera(stage)} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
        <Icon name="camera-outline" size={21} color={fieldTheme.color.primary} />
        <Text style={styles.outlineText}>{t(work.photos[stage] ? "planogram.oneMore" : "planogram.takePhoto")}</Text>
      </Pressable>
      {work.photos[stage] ? (
        <View style={styles.taken}>
          <Icon name="checkmark-circle" size={18} color={fieldTheme.color.success} />
          <Text style={styles.takenText}>{t("planogram.photosTaken", { count: work.photos[stage] })}</Text>
        </View>
      ) : null}
    </View>
  )

  const before = photoStep("BEFORE", t("planogram.step1"), t("planogram.step1Hint"))
  const shelves = (
    <View style={styles.card}>
      <Text style={styles.step}>{t("planogram.step2")}</Text>
      <Text style={styles.muted}>{t("planogram.step2Hint")}</Text>
      {picture ? null : <Text style={styles.muted}>{t("planogram.pictureLater")}</Text>}
      {planogram.shelves.map((shelf, index) => (
        <View key={index} style={styles.shelf}>
          <Text style={styles.shelfName}>{t("planogram.shelf", { number: index + 1 })}</Text>
          {picture ? <ShelfPicture uri={picture} ratio={planogram.picture.ratio} shelf={shelf} label={t("planogram.shelf", { number: index + 1 })} /> : null}
          {shelf.items.map((item) => <ItemRow key={item.key} item={item} mark={work.marks[item.key] ?? null} onMark={(next) => mark(item.key, next)} />)}
        </View>
      ))}
    </View>
  )
  const after = photoStep("AFTER", t("planogram.step3"), t("planogram.step3Hint"))
  const finish = (
    <View style={styles.finish}>
      <Text style={styles.percent}>{t("planogram.percent", { percent })}</Text>
      {needsPhoto ? <Text accessibilityLiveRegion="polite" style={styles.problem}>{t("planogram.needPhoto")}</Text> : null}
      <Pressable testID="planogram-send" accessibilityRole="button" disabled={sending} onPress={() => { send().catch(() => {}) }} style={({ pressed }) => [styles.primary, (pressed || sending) && styles.pressed]}>
        <Text style={styles.primaryText}>{t(sending ? "planogram.sending" : work.sentAt ? "planogram.sendAgain" : "planogram.done")}</Text>
      </Pressable>
    </View>
  )

  return (
    <View style={styles.body}>
      {twoPanes ? (
        <View style={styles.panes}>
          <View style={styles.sidePane}>{before}{after}{finish}</View>
          <View style={styles.mainPane}>{shelves}</View>
        </View>
      ) : <>{before}{shelves}{after}{finish}</>}
      <PhotoCaptureModal
        visible={camera !== null}
        onClose={() => setCamera(null)}
        onPhotoTaken={(path) => { if (camera) takePhoto(path, camera).catch(() => {}) }}
        watermark={agent ? {
          agent: { id: agent.id, name: agent.name, code: agent.code },
          visit: { id: visitId },
          customer,
          getLocation: () => readVisitPosition(10_000).catch(() => null),
          getLastKnownLocation: () => (lastKnownPosition ? { latitude: lastKnownPosition.latitude, longitude: lastKnownPosition.longitude, capturedAt: new Date(lastKnownPosition.timestamp) } : null),
        } : undefined}
      />
    </View>
  )
}

/** One shelf out of the planogram's picture, as wide as the screen: the whole rack would be too small to read. */
function ShelfPicture({ uri, ratio, shelf, label }: { uri: string; ratio: number; shelf: PlanogramShelf; label: string }) {
  const [width, setWidth] = useState(0)
  const height = width / ratio
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[styles.strip, { height: height * (shelf.bottom - shelf.top) }]}>
      {width ? <Image source={{ uri }} style={{ width, height, marginTop: -height * shelf.top }} /> : null}
    </View>
  )
}

function ItemRow({ item, mark, onMark }: { item: PlanogramItem; mark: PlanogramMark | null; onMark: (mark: PlanogramMark | null) => void }) {
  const { t } = useTranslation()
  const choice = (type: PlanogramMark["type"], label: string) => {
    const on = mark?.type === type
    return (
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${item.name}: ${label}`} accessibilityState={{ selected: on }}
        onPress={() => onMark(on ? null : { type, present: type === "MISSING" ? 0 : item.facings - 1 })}
        style={({ pressed }) => [styles.choice, on && styles.choiceOn, pressed && styles.pressed]}
      >
        <Text style={[styles.choiceText, on && styles.choiceOnText]}>{label}</Text>
      </Pressable>
    )
  }
  const step = (by: number, icon: string, label: string, may: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}: ${label}`} disabled={!may} onPress={() => onMark({ type: "FEW", present: mark!.present + by })} style={({ pressed }) => [styles.stepButton, !may && styles.off, pressed && styles.pressed]}>
      <Icon name={icon} size={20} color={fieldTheme.color.ink} />
    </Pressable>
  )
  return (
    <View style={styles.item}>
      <View style={styles.itemRow}>
        <View style={styles.itemCopy}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.muted}>{t("planogram.facings", { count: item.facings })}</Text>
        </View>
        {item.facings > 1 ? choice("FEW", t("planogram.few")) : null}
        {choice("MISSING", t("planogram.missing"))}
      </View>
      {mark?.type === "FEW" ? (
        <View style={styles.fewRow}>
          <Text style={styles.fewText}>{t("planogram.standing", { present: mark.present, facings: item.facings })}</Text>
          {/* Of two only one can be too few: nothing to choose. */}
          {item.facings > 2 ? step(-1, "remove", t("planogram.less"), mark.present > 1) : null}
          {item.facings > 2 ? step(1, "add", t("planogram.more"), mark.present < item.facings - 1) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  top: { backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.md, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border },
  back: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  backText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "700" },
  title: { color: fieldTheme.color.ink, fontSize: 24, lineHeight: 30, fontWeight: "700" },
  store: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 21, marginTop: 2 },
  body: { padding: fieldTheme.space.lg, gap: fieldTheme.space.md },
  lead: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  panes: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md },
  sidePane: { flex: 2, minWidth: 0, gap: fieldTheme.space.md },
  mainPane: { flex: 3, minWidth: 0 },
  card: { ...fieldTheme.card, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.lg, gap: fieldTheme.space.sm },
  pick: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  pickCopy: { flex: 1, minWidth: 0, gap: 2 },
  pickTitle: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20 },
  ready: { color: fieldTheme.color.success, fontSize: 14, lineHeight: 20, fontWeight: "700" },
  step: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  outline: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: fieldTheme.space.sm, borderWidth: 1, borderColor: fieldTheme.color.primary, borderRadius: fieldTheme.radius.md, paddingHorizontal: fieldTheme.space.lg, marginTop: fieldTheme.space.xs },
  outlineText: { color: fieldTheme.color.primary, fontSize: 16, fontWeight: "700" },
  taken: { flexDirection: "row", alignItems: "center", gap: 6 },
  takenText: { color: fieldTheme.color.success, fontSize: 14, fontWeight: "700" },
  shelf: { marginTop: fieldTheme.space.md, gap: fieldTheme.space.xs },
  shelfName: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 21, fontWeight: "700" },
  strip: { overflow: "hidden", borderRadius: fieldTheme.radius.sm, backgroundColor: fieldTheme.color.surfaceStrong },
  item: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fieldTheme.color.border, paddingVertical: fieldTheme.space.sm },
  itemRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  itemCopy: { flex: 1, minWidth: 0 },
  itemName: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "500" },
  choice: { minHeight: 48, justifyContent: "center", borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.sm, paddingHorizontal: fieldTheme.space.md },
  choiceOn: { borderColor: fieldTheme.color.danger, backgroundColor: fieldTheme.color.coralSoft },
  choiceText: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "500" },
  choiceOnText: { color: fieldTheme.color.danger, fontWeight: "700" },
  fewRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.xs },
  fewText: { flex: 1, color: fieldTheme.color.danger, fontSize: 14, fontWeight: "700" },
  stepButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.sm },
  off: { opacity: 0.35 },
  finish: { gap: fieldTheme.space.sm, marginTop: fieldTheme.space.xs },
  percent: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  problem: { color: fieldTheme.color.danger, fontSize: 15, lineHeight: 21, fontWeight: "700" },
  primary: { minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary, paddingHorizontal: fieldTheme.space.lg },
  primaryText: { color: fieldTheme.color.onColor, fontSize: 17, fontWeight: "700" },
  pressed: { opacity: 0.72 },
}))
