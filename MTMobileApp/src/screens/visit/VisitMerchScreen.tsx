import React, { useState } from "react"
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import PhotoCaptureModal from "../../components/PhotoCaptureModal"
import { useVisitMerch } from "../../hooks/useVisitMerch"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { notify } from "../../services/app-feedback"
import { enqueueMediaUpload, photoIdentity } from "../../services/media-outbox"
import { runMobileSync } from "../../services/sync-engine"
import {
  MAX_QUANTITY, MAX_VINYLS, STAND_STATES, VINYL_CONDITIONS, countedProducts, enqueueMerchReport, isPartDone, isStandAnswered, isVinylAnswered, newWork, pendingMerchReports, reportOf,
  type MerchPart, type MerchStore, type MerchWork, type StandAnswer, type StandState, type VinylCondition,
} from "../../services/visit-merch"
import { keepShelfPhoto } from "../../services/visit-planograms"
import { visitPhotoWatermark } from "../../services/visit-photo-watermark"
import { readVisitPosition } from "../../services/visit-position"
import { useMerchStore } from "../../store/merch"
import { fieldTheme, themed } from "../../theme/fieldTheme"

/**
 * «Merçendayzinq» in a visit to a pharmacy (mockup approved by the owner,
 * 2026-12-28): one button in the visit, and inside it a widget for each thing
 * the company checks, with this pharmacy's own numbers on it. What is typed is
 * kept at once; leaving a part sends it even when «Yadda saxla» was forgotten.
 */

const PACKS = [require("../../assets/merch/pack0.png"), require("../../assets/merch/pack1.png"), require("../../assets/merch/pack2.png"), require("../../assets/merch/pack3.png"), require("../../assets/merch/pack4.png")]
const STANDS: Record<StandState, number> = { OK: require("../../assets/merch/stand.png"), BROKEN: require("../../assets/merch/stand_broken.png"), MISSING: require("../../assets/merch/stand_missing.png") }
const VINYL = require("../../assets/merch/vinyl.png")
const VINYL_WORN = require("../../assets/merch/vinyl_worn.png")
const EMPTY = newWork()
const NO_ANSWER: StandAnswer = { state: null, clientPhotoId: null }
/** Coverage answers within this, or the agent is told it will go by itself. */
const SEND_WAIT_MS = 6_000

async function syncNow(): Promise<void> {
  // A sync already running was started before this was queued.
  await runMobileSync().catch(() => {})
  await runMobileSync().catch(() => {})
}

/** Hand a part over to be sent; false — there is nothing the office could read yet. */
async function handOver(visitId: string, part: MerchPart): Promise<boolean> {
  const { work, markSent } = useMerchStore.getState()
  const madeAt = new Date().toISOString()
  const report = reportOf(part, visitId, work[visitId] ?? newWork(), madeAt)
  if (!report) return false
  await enqueueMerchReport(report)
  markSent(visitId, part, madeAt)
  return true
}

type Tone = "good" | "warn" | "bad"
const toneOf: Record<StandState | VinylCondition, Tone> = { OK: "good", GOOD: "good", BROKEN: "warn", WORN: "warn", MISSING: "bad", REPLACE: "bad" }

export default function VisitMerchScreen() {
  const navigation = useNavigation()
  const { visitId, customerId, customerName } = useRoute<RouteProp<RootStackParamList, "VisitMerch">>().params
  const { t } = useTranslation()
  const headerTop = useHeaderTop()
  const insets = useSafeAreaInsets()
  const { parts } = useVisitMerch({ id: visitId, customer: { id: customerId } })
  const merch = useMerchStore((state) => state.merch)
  const work = useMerchStore((state) => state.work[visitId]) ?? EMPTY
  const [open, setOpen] = useState<MerchPart | null>(null)
  const [saving, setSaving] = useState(false)
  const store = merch.stores.find((row) => row.id === customerId) ?? { id: customerId, stands: [], last: {} }

  const leave = () => {
    if (!open) return navigation.goBack()
    const part = open
    setOpen(null)
    // Forgotten «Yadda saxla»: what he typed goes all the same.
    if (!work.sent[part]) handOver(visitId, part).then((sent) => (sent ? syncNow() : undefined)).catch(() => {})
  }
  const save = async (part: MerchPart) => {
    setSaving(true)
    try {
      await handOver(visitId, part)
      setOpen(null)
      await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, SEND_WAIT_MS))])
      const waits = (await pendingMerchReports()).some((report) => report.visitId === visitId && report.part === part)
      const left = part === "stock" ? merch.products.length - countedProducts(merch, useMerchStore.getState().work[visitId] ?? EMPTY) : 0
      const message = left ? t("merch.stockLeft", { count: left }) : waits ? t("merch.keptBody") : undefined
      notify({ tone: waits ? "info" : "success", title: t(waits ? "merch.keptTitle" : "merch.savedTitle"), message })
    } catch {
      notify({ tone: "error", title: t("common.error"), message: t("merch.saveFailed") })
    } finally {
      setSaving(false)
    }
  }
  const body = { visitId, work, store, saving, customer: { id: customerId, name: customerName ?? "" }, onSave: save }

  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <ScrollView key={open ?? "widgets"} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, fieldTheme.space.xl) }}>
        <View style={[styles.top, { paddingTop: headerTop }]}>
          <Pressable testID="merch-back" accessibilityRole="button" onPress={leave} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Icon name="arrow-back" size={18} color={fieldTheme.color.primary} />
            <Text style={styles.backText}>{t(open ? "merch.title" : "merch.backToVisit")}</Text>
          </Pressable>
          <Text style={styles.title}>{t(open ? `merch.${open}` : "merch.title")}</Text>
          {customerName ? <Text style={styles.store}>{customerName}</Text> : null}
        </View>
        {open === "stock" ? <Stock {...body} /> : open === "stands" ? <Stands {...body} /> : open === "vinyl" ? <Vinyl {...body} />
          : <Widgets parts={parts} work={work} store={store} onOpen={setOpen} onVisit={() => navigation.goBack()} />}
      </ScrollView>
    </View>
  )
}

/* ---- the widgets ---- */

function Widgets({ parts, work, store, onOpen, onVisit }: { parts: MerchPart[]; work: MerchWork; store: MerchStore; onOpen: (part: MerchPart) => void; onVisit: () => void }) {
  const { t } = useTranslation()
  const merch = useMerchStore((state) => state.merch)
  const done = (part: MerchPart) => isPartDone(part, merch, store.id, work)
  const left = parts.filter((part) => !done(part))
  const ranOut = merch.products.filter((product) => work.stock[product.id] === 0).length
  const answered = store.stands.filter((stand) => isStandAnswered(work.stands[stand.id])).length
  const words: Record<MerchPart, string> = {
    stock: [t("merch.counted", { done: countedProducts(merch, work), total: merch.products.length }), ...(ranOut ? [t("merch.ranOut", { count: ranOut })] : [])].join(", "),
    stands: t("merch.standsDone", { done: answered, total: store.stands.length }),
    vinyl: work.vinyl.quantity === null ? t("merch.vinylHint") : [t("merch.vinylCount", { count: work.vinyl.quantity }), ...(work.vinyl.condition ? [t(`merch.${work.vinyl.condition}`)] : [])].join(", "),
  }
  const art: Record<MerchPart, React.ReactNode> = {
    stock: (
      <View style={[styles.art, styles.artStock]}>
        {merch.products.slice(0, 5).map((product, index) => {
          const count = work.stock[product.id]
          return (
            <View key={product.id}>
              <Image source={PACKS[index]} style={styles.pack} />
              <View style={[styles.count, count === 0 && styles.countNone]}><Text style={[styles.countText, count === 0 && styles.countNoneText]}>{count ?? "?"}</Text></View>
            </View>
          )
        })}
      </View>
    ),
    stands: <View style={[styles.art, styles.artStands]}>{store.stands.slice(0, 3).map((stand) => <Image key={stand.id} source={STANDS[work.stands[stand.id]?.state ?? "OK"]} style={[styles.stand, !work.stands[stand.id]?.state && styles.unknown]} />)}</View>,
    vinyl: <View style={styles.art}><Image source={work.vinyl.condition && work.vinyl.condition !== "GOOD" ? VINYL_WORN : VINYL} resizeMode="cover" style={styles.vinyl} /></View>,
  }
  if (!parts.length) return <View style={styles.body}><Text style={styles.lead}>{t("merch.nothing")}</Text></View>
  const next = left[0]
  return (
    <View style={styles.body}>
      <View style={styles.hero}>
        <View style={styles.heroCount}><Text style={styles.heroCountText}>{parts.length - left.length}/{parts.length}</Text></View>
        <View style={styles.flex}>
          <Text style={styles.heroTitle}>{next ? t("merch.left", { count: left.length }) : t("merch.allDone")}</Text>
          {next ? <Text style={styles.heroText}>{t("merch.next", { part: t(`merch.${next}`) })}</Text> : null}
        </View>
      </View>
      <View style={styles.widgets}>
        {parts.map((part) => (
          <Pressable key={part} testID={`merch-open-${part}`} accessibilityRole="button" accessibilityLabel={`${t(`merch.${part}`)}. ${words[part]}`} onPress={() => onOpen(part)}
            style={({ pressed }) => [styles.widget, part === "stock" || parts.length < 3 ? styles.wide : styles.half, pressed && styles.pressed]}>
            {art[part]}
            <View style={styles.widgetCopy}>
              <Text style={styles.widgetTitle}>{t(`merch.${part}`)}</Text>
              <Text style={styles.muted}>{words[part]}</Text>
              {done(part) ? <Tag tone="good" text={t("merch.ready")} icon="checkmark" /> : merch.levels[part] === "required" ? <Tag tone="warn" text={t("merch.required")} /> : null}
            </View>
          </Pressable>
        ))}
      </View>
      <Primary testID="merch-next" text={next ? t(`merch.${next}`) : t("merch.toVisit")} onPress={() => (next ? onOpen(next) : onVisit())} />
    </View>
  )
}

type Part = { visitId: string; work: MerchWork; store: MerchStore; saving: boolean; customer: { id: string; name: string }; onSave: (part: MerchPart) => Promise<void> }

/* ---- stock ---- */

function Stock({ visitId, work, store, saving, onSave }: Part) {
  const { t } = useTranslation()
  const { merch, change } = useMerchStore()
  const brands = [...new Set(merch.products.map((product) => product.brand))]
  const counted = (brand: string) => merch.products.filter((product) => product.brand === brand && work.stock[product.id] !== undefined).length
  const total = (brand: string) => merch.products.filter((product) => product.brand === brand).length
  const [brand, setBrand] = useState(() => brands.find((name) => counted(name) < total(name)) ?? brands[0])
  const put = (id: string, quantity: number | null) => change(visitId, "stock", ({ stock }) => {
    const { [id]: _old, ...rest } = stock
    return { stock: quantity === null ? rest : { ...rest, [id]: Math.min(MAX_QUANTITY, Math.max(0, quantity)) } }
  })
  const next = counted(brand) === total(brand) ? brands.find((name) => counted(name) < total(name)) : undefined
  return (
    <View style={styles.body}>
      <View style={styles.brands}>
        {brands.map((name) => (
          <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: name === brand }} onPress={() => setBrand(name)} style={({ pressed }) => [styles.brand, name === brand && styles.brandOn, pressed && styles.pressed]}>
            <Text style={styles.brandText}>{name}</Text>
            <Text style={styles.muted}>{counted(name)} / {total(name)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.card}>
        {merch.products.map((product, index) => ({ product, index })).filter((row) => row.product.brand === brand).map(({ product, index }) => {
          const count = work.stock[product.id]
          const before = store.last[product.id]
          return (
            <View key={product.id} style={styles.product}>
              <Image source={PACKS[index % PACKS.length]} style={styles.packSmall} />
              <View style={styles.flex}>
                <Text style={styles.productName}>{product.name}</Text>
                {before === undefined ? null : <Text style={styles.muted}>{t("merch.before", { count: before })}</Text>}
                <View style={styles.row}>
                  <Counter id={product.id} name={product.name} value={count ?? null} onChange={(value) => put(product.id, value)} />
                  <Choice text={t("merch.none")} label={`${product.name}: ${t("merch.none")}`} on={count === 0} tone="bad" onPress={() => put(product.id, count === 0 ? null : 0)} />
                </View>
              </View>
            </View>
          )
        })}
      </View>
      {next ? <Primary testID="merch-next-brand" text={t("merch.nextBrand", { brand: next })} onPress={() => setBrand(next)} />
        : <Primary testID="merch-save" text={t(saving ? "merch.saving" : "merch.save")} disabled={saving} onPress={() => { onSave("stock").catch(() => {}) }} />}
    </View>
  )
}

/* ---- photos of a stand or of the vinyls ---- */

function usePartPhoto(visitId: string, customer: { id: string; name: string }, category: "merch_stand" | "merch_vinyl", onTaken: (clientPhotoId: string, path: string) => void) {
  const [visible, setVisible] = useState(false)
  const taken = async (path: string) => {
    const shot = photoIdentity()
    // Tied by the phone's own id: the answer may reach the office before the picture.
    onTaken(shot.clientPhotoId, path)
    const [filePath, position] = await Promise.all([keepShelfPhoto(path), readVisitPosition(10_000).catch(() => null)])
    await enqueueMediaUpload({ filePath, visitId, category, latitude: position?.latitude, longitude: position?.longitude, ...shot })
    await syncNow()
  }
  return {
    open: () => setVisible(true),
    camera: <PhotoCaptureModal visible={visible} onClose={() => setVisible(false)} onPhotoTaken={(path) => { taken(path).catch(() => {}) }} watermark={visitPhotoWatermark({ id: visitId, customer })} />,
  }
}
const asUri = (path: string) => (path.startsWith("file://") ? path : `file://${path}`)

/* ---- stands ---- */

function Stands({ visitId, work, store, saving, customer, onSave }: Part) {
  const { t } = useTranslation()
  const change = useMerchStore((state) => state.change)
  const [asked, setAsked] = useState(false)
  const all = store.stands.every((stand) => isStandAnswered(work.stands[stand.id]))
  return (
    <View style={styles.body}>
      {store.stands.map((stand) => (
        <StandCard key={stand.id} stand={stand} answer={work.stands[stand.id]} visitId={visitId} customer={customer}
          onAnswer={(next) => change(visitId, "stands", ({ stands }) => ({ stands: { ...stands, [stand.id]: { ...(stands[stand.id] ?? NO_ANSWER), ...next } } }))} />
      ))}
      <Text accessibilityLiveRegion="polite" style={asked && !all ? styles.problem : styles.muted}>{all ? "" : t("merch.standHint")}</Text>
      <Primary testID="merch-save" text={t(saving ? "merch.saving" : "merch.save")} disabled={saving} onPress={() => { if (all) onSave("stands").catch(() => {}); else setAsked(true) }} />
    </View>
  )
}

function StandCard({ stand, answer, visitId, customer, onAnswer }: { stand: MerchStore["stands"][number]; answer?: StandAnswer; visitId: string; customer: { id: string; name: string }; onAnswer: (next: Partial<StandAnswer>) => void }) {
  const { t } = useTranslation()
  const [shot, setShot] = useState<string | null>(null)
  const { open, camera } = usePartPhoto(visitId, customer, "merch_stand", (clientPhotoId, path) => { setShot(path); onAnswer({ clientPhotoId }) })
  return (
    <View style={styles.card}>
      <View style={styles.standHead}>
        <View style={styles.standArt}>{shot ? <Image source={{ uri: asUri(shot) }} resizeMode="cover" style={styles.shot} /> : <Image source={STANDS[answer?.state ?? "OK"]} style={[styles.stand, !answer?.state && styles.unknown]} />}</View>
        <View style={styles.flex}>
          <Text style={styles.widgetTitle}>{stand.name}</Text>
          {stand.givenOn ? <Text style={styles.muted}>{t("merch.given", { date: stand.givenOn.split("-").reverse().join(".") })}</Text> : null}
          <PhotoButton label={`${stand.name}: ${t(answer?.clientPhotoId ? "merch.retake" : "merch.takePhoto")}`} taken={Boolean(answer?.clientPhotoId)} onPress={open} />
        </View>
      </View>
      <View style={styles.choices}>
        {STAND_STATES.map((state) => <Choice key={state} grow text={t(`merch.${state}`)} label={`${stand.name}: ${t(`merch.${state}`)}`} on={answer?.state === state} tone={toneOf[state]} onPress={() => onAnswer({ state })} />)}
      </View>
      {camera}
    </View>
  )
}

/* ---- vinyls ---- */

function Vinyl({ visitId, work, saving, customer, onSave }: Part) {
  const { t } = useTranslation()
  const change = useMerchStore((state) => state.change)
  const [asked, setAsked] = useState(false)
  const [shot, setShot] = useState<string | null>(null)
  const { vinyl } = work
  const put = (next: Partial<MerchWork["vinyl"]>) => change(visitId, "vinyl", (before) => ({ vinyl: { ...before.vinyl, ...next } }))
  const { open, camera } = usePartPhoto(visitId, customer, "merch_vinyl", (clientPhotoId, path) => { setShot(path); put({ clientPhotoId }) })
  const ready = isVinylAnswered(work)
  return (
    <View style={styles.body}>
      <View style={styles.vinylArt}><Image source={shot ? { uri: asUri(shot) } : vinyl.condition && vinyl.condition !== "GOOD" ? VINYL_WORN : VINYL} resizeMode="cover" style={styles.shot} /></View>
      <PhotoButton label={t(vinyl.clientPhotoId ? "merch.retake" : "merch.takePhoto")} taken={Boolean(vinyl.clientPhotoId)} onPress={open} />
      <View style={styles.card}>
        <Text style={styles.question}>{t("merch.howMany")}</Text>
        <View style={styles.row}>
          <Counter id="vinyl" name={t("merch.vinyl")} value={vinyl.quantity} onChange={(value) => put({ quantity: value === null ? null : Math.min(MAX_VINYLS, value) })} />
          <Choice text={t("merch.none")} label={`${t("merch.vinyl")}: ${t("merch.none")}`} on={vinyl.quantity === 0} tone="bad" onPress={() => put({ quantity: vinyl.quantity === 0 ? null : 0 })} />
        </View>
      </View>
      {vinyl.quantity === 0 ? null : (
        <View style={styles.card}>
          <Text style={styles.question}>{t("merch.condition")}</Text>
          <View style={styles.choices}>{VINYL_CONDITIONS.map((condition) => <Choice key={condition} grow text={t(`merch.${condition}`)} on={vinyl.condition === condition} tone={toneOf[condition]} onPress={() => put({ condition })} />)}</View>
        </View>
      )}
      <View style={styles.card}>
        <Text style={styles.question}>{t("merch.comment")}</Text>
        <TextInput testID="merch-comment" accessibilityLabel={t("merch.comment")} multiline maxLength={500} value={vinyl.comment} onChangeText={(comment) => put({ comment })} placeholder={t("merch.commentHint")} placeholderTextColor={fieldTheme.color.inkMuted} style={styles.comment} />
      </View>
      {asked && !ready ? <Text accessibilityLiveRegion="polite" style={styles.problem}>{t("merch.needVinyl")}</Text> : null}
      <Primary testID="merch-save" text={t(saving ? "merch.saving" : "merch.save")} disabled={saving} onPress={() => { if (ready) onSave("vinyl").catch(() => {}); else setAsked(true) }} />
      {camera}
    </View>
  )
}

/* ---- small parts ---- */

function Counter({ id, name, value, onChange }: { id: string; name: string; value: number | null; onChange: (value: number | null) => void }) {
  const { t } = useTranslation()
  const step = (by: -1 | 1, icon: string, label: string) => (
    <Pressable testID={`merch-${by > 0 ? "more" : "less"}-${id}`} accessibilityRole="button" accessibilityLabel={`${name}: ${label}`} disabled={by < 0 && !value} onPress={() => onChange((value ?? 0) + by)} style={({ pressed }) => [styles.step, by < 0 && !value && styles.off, pressed && styles.pressed]}>
      <Icon name={icon} size={22} color={fieldTheme.color.primary} />
    </Pressable>
  )
  return (
    <View style={styles.counter}>
      {step(-1, "remove", t("merch.less"))}
      <TextInput testID={`merch-count-${id}`} accessibilityLabel={`${name}: ${t("merch.quantity")}`} value={value === null ? "" : String(value)} placeholder="—" placeholderTextColor={fieldTheme.color.inkMuted} keyboardType="number-pad" selectTextOnFocus maxLength={6}
        onChangeText={(typed) => { const digits = typed.replace(/\D/g, ""); onChange(digits ? Number(digits) : null) }} style={styles.counterInput} />
      {step(1, "add", t("merch.more"))}
    </View>
  )
}

function Choice({ text, label, on, tone, grow = false, onPress }: { text: string; label?: string; on: boolean; tone: Tone; grow?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? text} accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => [styles.choice, grow && styles.grow, on && (tone === "good" ? styles.good : tone === "warn" ? styles.warn : styles.bad), pressed && styles.pressed]}>
      <Text style={[styles.choiceText, on && styles.onText]}>{text}</Text>
    </Pressable>
  )
}

function PhotoButton({ label, taken, onPress }: { label: string; taken: boolean; onPress: () => void }) {
  const { t } = useTranslation()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
      <Icon name={taken ? "checkmark-circle" : "camera-outline"} size={21} color={taken ? fieldTheme.color.success : fieldTheme.color.primary} />
      <Text style={styles.outlineText}>{t(taken ? "merch.retake" : "merch.takePhoto")}</Text>
    </Pressable>
  )
}

function Tag({ tone, text, icon }: { tone: "good" | "warn"; text: string; icon?: string }) {
  const color = tone === "good" ? fieldTheme.color.success : fieldTheme.color.amber
  return <View style={[styles.tag, { backgroundColor: tone === "good" ? fieldTheme.color.successSoft : fieldTheme.color.amberSoft }]}>{icon ? <Icon name={icon} size={14} color={color} /> : null}<Text style={[styles.tagText, { color }]}>{text}</Text></View>
}

function Primary({ testID, text, disabled = false, onPress }: { testID: string; text: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable testID={testID} accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.primary, (pressed || disabled) && styles.pressed]}><Text style={styles.primaryText}>{text}</Text></Pressable>
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  flex: { flex: 1, minWidth: 0 },
  top: { backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.md, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border },
  back: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  backText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "700" },
  title: { color: fieldTheme.color.ink, fontSize: 24, lineHeight: 30, fontWeight: "700" },
  store: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 21, marginTop: 2 },
  body: { padding: fieldTheme.space.lg, gap: fieldTheme.space.md, width: "100%", maxWidth: 720, alignSelf: "center" },
  lead: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20 },
  hero: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.lg, backgroundColor: fieldTheme.color.primaryStrong, borderRadius: 22, padding: fieldTheme.space.lg },
  heroCount: { width: 64, height: 64, borderRadius: 32, borderWidth: 6, borderColor: "rgba(255,255,255,0.35)", alignItems: "center", justifyContent: "center" },
  heroCountText: { color: fieldTheme.color.onColor, fontSize: 17, fontWeight: "800" },
  heroTitle: { color: fieldTheme.color.onColor, fontSize: 18, lineHeight: 24, fontWeight: "800" },
  heroText: { color: fieldTheme.color.onColor, fontSize: 14, lineHeight: 20, opacity: 0.85 },
  widgets: { flexDirection: "row", flexWrap: "wrap", gap: fieldTheme.space.md },
  widget: { ...fieldTheme.card, borderRadius: 22, overflow: "hidden" },
  wide: { width: "100%" },
  half: { flexGrow: 1, flexBasis: "44%" },
  widgetCopy: { padding: fieldTheme.space.md, gap: 4, alignItems: "flex-start" },
  widgetTitle: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  // The pictures keep their own light ground at night too: they are pictures, not surfaces.
  art: { height: 124, flexDirection: "row", alignItems: "flex-end", justifyContent: "center", backgroundColor: "#CFE3E0", overflow: "hidden" },
  artStock: { backgroundColor: "#FFE3CC", gap: 16 },
  artStands: { backgroundColor: "#FBE8B4", gap: 6 },
  pack: { width: 46, height: 87 },
  packSmall: { width: 34, height: 65 },
  count: { position: "absolute", right: -9, top: 2, minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  countText: { color: "#13231F", fontSize: 14, fontWeight: "800" },
  countNone: { backgroundColor: "#B3261E" },
  countNoneText: { color: "#FFFFFF" },
  stand: { width: 66, height: 111 },
  unknown: { opacity: 0.45 },
  vinyl: { width: "100%", height: "100%" },
  tag: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3, marginTop: 2 },
  tagText: { fontSize: 13, fontWeight: "700" },
  brands: { flexDirection: "row", flexWrap: "wrap", gap: fieldTheme.space.sm },
  brand: { ...fieldTheme.card, minHeight: 60, minWidth: 96, flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 2, borderColor: "transparent" },
  brandOn: { borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.primarySoft },
  brandText: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 21, fontWeight: "700" },
  card: { ...fieldTheme.card, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.lg, gap: fieldTheme.space.md },
  product: { flexDirection: "row", gap: fieldTheme.space.md, alignItems: "center" },
  productName: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: fieldTheme.space.sm, marginTop: 6 },
  counter: { flexDirection: "row", borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.sm, overflow: "hidden" },
  step: { width: 48, height: 48, alignItems: "center", justifyContent: "center", backgroundColor: fieldTheme.color.surfaceStrong },
  counterInput: { width: 72, height: 48, padding: 0, textAlign: "center", color: fieldTheme.color.ink, fontSize: 18, fontWeight: "800" },
  off: { opacity: 0.35 },
  choices: { flexDirection: "row", gap: fieldTheme.space.sm },
  choice: { minHeight: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.sm, paddingHorizontal: fieldTheme.space.sm },
  grow: { flex: 1 },
  choiceText: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 18, fontWeight: "700", textAlign: "center" },
  good: { backgroundColor: fieldTheme.color.successFill, borderColor: fieldTheme.color.successFill },
  warn: { backgroundColor: fieldTheme.color.amberFill, borderColor: fieldTheme.color.amberFill },
  bad: { backgroundColor: fieldTheme.color.danger, borderColor: fieldTheme.color.danger },
  onText: { color: fieldTheme.color.onColor },
  standHead: { flexDirection: "row", gap: fieldTheme.space.md, alignItems: "center" },
  standArt: { width: 88, height: 122, borderRadius: fieldTheme.radius.sm, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: "#FBE8B4" },
  shot: { width: "100%", height: "100%" },
  vinylArt: { height: 190, borderRadius: fieldTheme.radius.md, overflow: "hidden", backgroundColor: "#CFE3E0" },
  question: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  comment: { minHeight: 88, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.sm, padding: fieldTheme.space.md, color: fieldTheme.color.ink, fontSize: 16, textAlignVertical: "top" },
  problem: { color: fieldTheme.color.danger, fontSize: 15, lineHeight: 21, fontWeight: "700" },
  outline: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: fieldTheme.space.sm, borderWidth: 1, borderColor: fieldTheme.color.primary, borderRadius: fieldTheme.radius.sm, paddingHorizontal: fieldTheme.space.md, marginTop: 6 },
  outlineText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "700" },
  primary: { minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary, paddingHorizontal: fieldTheme.space.lg },
  primaryText: { color: fieldTheme.color.onColor, fontSize: 17, fontWeight: "700" },
  pressed: { opacity: 0.72 },
}))
