import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import ConfirmSheet from "../../components/ConfirmSheet"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import {
  draftKey,
  enqueueOrder,
  findKept,
  newOrderId,
  orderMoney,
  orderReminder,
  orderTotal,
  overStock,
  type OrderClient,
  type OrderPoint,
  type OrderReminder,
  type OrderDraft,
  type OrderLine,
  type OrderProduct,
} from "../../services/agent-orders"
import { api } from "../../services/api"
import { notify } from "../../services/app-feedback"
import { readRoughLocation } from "../../services/location-fix"
import { recentVisitFix } from "../../services/visit-position"
import { runMobileSync } from "../../services/sync-engine"
import { ordersOfMine, useOrdersStore } from "../../store/orders"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { OrderHead, SearchField, StatePill, useServerSearch } from "./order-parts"

/**
 * A client's order (owner, 2026-12-14): who orders, what and how much, sent to
 * the office. From a visit the client is the one the last order of this store
 * was written for; otherwise the agent picks him. What is typed is kept until
 * it is sent, and it is sent without coverage too — it waits in the phone.
 */

/** Coverage answers within this, or the agent is told the order will go by itself. */
const SEND_WAIT_MS = 8_000
const MAX_QUANTITY = 100_000
const MAX_LINES = 100
const EMPTY: OrderDraft = { client: null, lines: [] }

async function syncNow(): Promise<void> {
  // A sync already running was started before this was queued.
  await runMobileSync().catch(() => {})
  await runMobileSync().catch(() => {})
}

type Sent = { clientOrderId: string; client: string; total: string }

/** A fix worse than this does not say where the agent stood. */
const POINT_MAX_ACCURACY_M = 100
/** Asking the phone where it is does not hold «Göndər» longer than this. */
const POINT_WAIT_MS = 3_000

/**
 * Where the phone stands at «Göndər», for a company whose order rules want the order written at the client
 * (CRM «Sifariş qaydaları»): the warm visit fix if there is one, else what the system knew lately. Nothing is
 * asked of the GPS for a company that did not ask for it.
 */
async function wherePhoneIs(): Promise<OrderPoint | null> {
  const fix = recentVisitFix() ?? await Promise.race([readRoughLocation(), new Promise<null>((resolve) => setTimeout(() => resolve(null), POINT_WAIT_MS))])
  if (!fix || (fix.accuracy != null && fix.accuracy > POINT_MAX_ACCURACY_M)) return null
  return { latitude: fix.latitude, longitude: fix.longitude, accuracyMeters: fix.accuracy ?? null }
}

export default function OrderScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const visit = useRoute<RouteProp<RootStackParamList, "Order">>().params
  const { t } = useTranslation()
  const mine = useOrdersStore(ordersOfMine)
  const { page, drafts, seen, refresh, setDraft } = useOrdersStore()
  const key = draftKey(visit?.visitId)
  const draft = (mine && drafts[key]) || EMPTY
  const client = draft.client ?? (mine && visit ? page.storeClients[visit.customerId] : null) ?? null
  const [picking, setPicking] = useState(false)
  const [sent, setSent] = useState<Sent | null>(null)
  // «Sifariş qaydaları»: the reminder on screen, and those the agent passed for this order.
  const [reminder, setReminder] = useState<OrderReminder | null>(null)
  const passed = useRef(new Set<OrderReminder["kind"]>())
  useEffect(() => { refresh().catch(() => {}) }, [refresh])

  if (sent) return <SentOrder sent={sent} inVisit={Boolean(visit)} currency={seen.currency} onClose={() => (visit ? navigation.goBack() : navigation.popTo("AgentOrders"))} />
  if (!client || picking) {
    return (
      <ClientPicker store={visit?.customerName}
        back={picking && client ? t("orders.new") : t(visit ? "orders.backToVisit" : "orders.title")}
        onBack={() => (picking && client ? setPicking(false) : navigation.goBack())}
        onPick={(next) => { setDraft(key, { ...draft, client: next }); setPicking(false) }} />
    )
  }
  const sendOrder = async () => {
    const point = page.rules.atClient !== "off" ? await wherePhoneIs() : null
    const order = { clientOrderId: newOrderId(), client, visitId: visit?.visitId ?? null, takenAt: new Date().toISOString(), lines: draft.lines, point }
    await enqueueOrder(order)
    // From here the order is in the phone's queue: the same one must not be written twice.
    setDraft(key, null)
    await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, SEND_WAIT_MS))])
    await useOrdersStore.getState().readWaiting()
    setSent({ clientOrderId: order.clientOrderId, client: client.name, total: orderTotal(order.lines) })
  }
  const words = reminder ? `orders.rules.${reminder.kind}.${reminder.blocking ? "required" : "ask"}` : ""
  // «Məcburi» photo: the main button takes him to the visit's camera. «Var» photo: the main button sends
  // without one, the other takes him to the camera — so a tap beside the sheet never sends an order.
  const toCamera = () => { setReminder(null); navigation.goBack() }
  return (
    <>
      <Products client={client} draft={draft} inVisit={Boolean(visit)}
        onBack={() => (visit ? navigation.goBack() : setPicking(true))} onChangeClient={() => setPicking(true)}
        onLines={(lines) => setDraft(key, { client, lines })}
        onSend={async () => {
          const next = orderReminder(page.rules, { inVisit: Boolean(visit), photoCount: visit?.photoCount ?? null }, passed.current)
          if (!next) return sendOrder()
          // The order waits on the screen until the agent chooses.
          setReminder(next)
          return "held"
        }} />
      <ConfirmSheet
        visible={Boolean(reminder)}
        icon={reminder?.kind === "photo" ? "camera-outline" : "location-outline"}
        title={reminder ? t(`${words}.title`) : ""}
        message={reminder ? t(`${words}.body`) : ""}
        hideCancel={reminder?.kind === "noVisit" && reminder.blocking}
        confirmText={reminder ? t(`${words}.confirm`) : ""}
        cancelText={reminder ? t(`${words}.cancel`, { defaultValue: t("common.cancel") }) : ""}
        onCancel={() => {
          if (reminder?.kind === "photo" && !reminder.blocking) toCamera()
          else setReminder(null)
        }}
        onConfirm={() => {
          const shown = reminder
          if (!shown) return
          if (shown.kind === "photo" && shown.blocking) { toCamera(); return }
          setReminder(null)
          if (shown.blocking) return
          passed.current.add(shown.kind)
          sendOrder().catch(() => notify({ tone: "error", title: t("common.error"), message: t("orders.sendFailed") }))
        }} />
    </>
  )
}

/* ---- who orders ---- */

function ClientPicker({ store, back, onBack, onPick }: { store?: string; back: string; onBack: () => void; onPick: (client: OrderClient) => void }) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const [query, setQuery] = useState("")
  const kept = useOrdersStore((state) => state.seen.clients)
  const remember = useOrdersStore((state) => state.remember)
  const ask = useCallback(async (text: string, signal: AbortSignal) => {
    // Nothing typed in a shop: clients named like the shop come first.
    const lists = await Promise.all([!text && store ? api.findOrderClients(store, signal) : [], api.findOrderClients(text, signal)])
    const ids = new Set<string>()
    const clients = lists.flat().filter((row) => !ids.has(row.id) && ids.add(row.id))
    remember({ clients })
    return clients
  }, [remember, store])
  const { rows, searching, offline } = useServerSearch(query, 0, ask)
  const shown = rows ?? findKept(kept, query).slice(0, 30)
  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <OrderHead back={back} onBack={onBack} title={t("orders.who")} sub={store} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.body, { paddingBottom: Math.max(insets.bottom, fieldTheme.space.xl) }]}>
        <SearchField testID="order-client-search" label={t("orders.clientSearch")} value={query} onChange={setQuery} />
        {offline ? <Text style={styles.muted}>{t("orders.offline")}</Text> : null}
        {shown.map((row) => (
          <Pressable key={row.id} testID={`order-client-${row.id}`} accessibilityRole="button" onPress={() => onPick(row)} style={({ pressed }) => [styles.card, styles.row, pressed && styles.pressed]}>
            <View style={styles.copy}>
              <Text style={styles.name}>{row.name}</Text>
              {row.address ? <Text style={styles.muted}>{row.address}</Text> : null}
            </View>
            <Icon name="chevron-forward" size={22} color={fieldTheme.color.inkMuted} />
          </Pressable>
        ))}
        {shown.length ? null : <Text style={styles.muted}>{t(searching ? "orders.searching" : "orders.noClients")}</Text>}
      </ScrollView>
    </View>
  )
}

/* ---- what and how much ---- */

function Products({ client, draft, inVisit, onBack, onChangeClient, onLines, onSend }: {
  client: OrderClient; draft: OrderDraft; inVisit: boolean
  onBack: () => void; onChangeClient: () => void; onLines: (lines: OrderLine[]) => void
  /** «held» — a reminder of the order rules is on the screen: the order has not gone yet. */
  onSend: () => Promise<void | "held">
}) {
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const [query, setQuery] = useState("")
  const [sending, setSending] = useState(false)
  const usual = useOrdersStore((state) => state.page.products)
  const kept = useOrdersStore((state) => state.seen.products)
  const currency = useOrdersStore((state) => state.seen.currency)
  const remember = useOrdersStore((state) => state.remember)
  const { lines } = draft
  const ask = useCallback(async (text: string, signal: AbortSignal) => {
    const found = await api.findOrderProducts(text, signal)
    remember(found)
    return found.products
  }, [remember])
  const { rows, searching, offline } = useServerSearch(query, 2, ask)

  // Nothing typed: what is in the order, then what he usually writes. The list is set when the search
  // is cleared and not on every press: a row must not run away from under the finger.
  const current = useRef(lines)
  current.current = lines
  const typed = query.trim().length >= 2
  const own = useMemo(() => {
    const chosen = typed ? [] : current.current.map((line) => line.product)
    const ids = new Set(chosen.map((product) => product.id))
    return [...chosen, ...usual.filter((product) => !ids.has(product.id))]
  }, [typed, usual])
  const shown = typed ? rows ?? (offline ? findKept(kept, query).slice(0, 30) : []) : own

  const quantityOf = (id: string) => lines.find((line) => line.product.id === id)?.quantity ?? 0
  const setQuantity = (product: OrderProduct, asked: number) => {
    const quantity = Math.min(MAX_QUANTITY, Math.max(0, asked))
    const at = lines.findIndex((line) => line.product.id === product.id)
    if (!quantity) onLines(lines.filter((_line, index) => index !== at))
    else if (at >= 0) onLines(lines.map((line, index) => (index === at ? { product, quantity } : line)))
    else if (lines.length < MAX_LINES) onLines([...lines, { product, quantity }])
  }
  const send = async () => {
    setSending(true)
    try {
      if ((await onSend()) === "held") setSending(false)
    } catch {
      setSending(false)
      notify({ tone: "error", title: t("common.error"), message: t("orders.sendFailed") })
    }
  }

  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <OrderHead back={t(inVisit ? "orders.backToVisit" : "orders.pickClient")} onBack={onBack} title={client.name} sub={t("orders.new")}>
        {inVisit ? (
          <Pressable testID="order-change-client" accessibilityRole="button" accessibilityLabel={`${client.name}: ${t("orders.change")}`} onPress={onChangeClient} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <Text style={styles.linkText}>{t("orders.change")}</Text>
          </Pressable>
        ) : null}
      </OrderHead>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.list} contentContainerStyle={styles.body}>
        <SearchField testID="order-product-search" label={t("orders.productSearch")} value={query} onChange={setQuery} />
        {typed && offline ? <Text style={styles.muted}>{t("orders.offline")}</Text> : null}
        {shown.map((product) => <ProductRow key={product.id} product={product} quantity={quantityOf(product.id)} currency={currency} onQuantity={(quantity) => setQuantity(product, quantity)} />)}
        {shown.length ? null : <Text style={styles.muted}>{t(!typed ? "orders.startTyping" : searching ? "orders.searching" : "orders.noProducts")}</Text>}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, fieldTheme.space.md) }]}>
        <View style={styles.sum}>
          <Text style={styles.sumText}>{t("orders.products", { count: lines.length })}</Text>
          <Text testID="order-total" style={styles.sumText}>{orderMoney(orderTotal(lines), currency, i18n.language)}</Text>
        </View>
        <Pressable testID="order-send" accessibilityRole="button" accessibilityState={{ disabled: sending || !lines.length }} disabled={sending || !lines.length} onPress={() => { send().catch(() => {}) }}
          style={({ pressed }) => [styles.primary, (pressed || sending || !lines.length) && styles.pressed]}>
          <Text style={styles.primaryText}>{t(sending ? "orders.sending" : "orders.send")}</Text>
        </Pressable>
      </View>
    </View>
  )
}

function ProductRow({ product, quantity, currency, onQuantity }: { product: OrderProduct; quantity: number; currency: string | null; onQuantity: (quantity: number) => void }) {
  const { t, i18n } = useTranslation()
  const { stock } = product
  const short = overStock({ product, quantity })
  const step = (by: number, icon: string, label: string) => (
    <Pressable testID={`order-${by > 0 ? "more" : "less"}-${product.id}`} accessibilityRole="button" accessibilityLabel={`${product.name}: ${label}`} disabled={by < 0 && !quantity}
      onPress={() => onQuantity(quantity + by)} style={({ pressed }) => [styles.step, by < 0 && !quantity && styles.off, pressed && styles.pressed]}>
      <Icon name={icon} size={20} color={fieldTheme.color.ink} />
    </Pressable>
  )
  return (
    <View style={[styles.card, styles.row]}>
      <View style={styles.copy}>
        <Text style={styles.name}>{product.name}</Text>
        <Text style={styles.muted}>
          {product.price ? orderMoney(product.price, currency, i18n.language) : t("orders.noPrice")}
          {stock ? " · " : ""}
          {stock ? <Text style={short && styles.short}>{t(short ? "orders.onlyInStock" : "orders.inStock", { left: `${stock.quantity}${stock.orMore ? "+" : ""}` })}</Text> : null}
        </Text>
      </View>
      {step(-1, "remove", t("orders.less"))}
      <TextInput testID={`order-quantity-${product.id}`} accessibilityLabel={`${product.name}: ${t("orders.amount")}`} value={String(quantity)} keyboardType="number-pad" selectTextOnFocus maxLength={6}
        onChangeText={(text) => onQuantity(Number(text.replace(/\D/g, "")) || 0)} style={styles.quantity} />
      {step(1, "add", t("orders.more"))}
    </View>
  )
}

/* ---- it is sent, or it waits ---- */

function SentOrder({ sent, inVisit, currency, onClose }: { sent: Sent; inVisit: boolean; currency: string | null; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  // Read live: an order that waited may leave while this is on the screen.
  const waits = useOrdersStore((state) => state.waiting.find((order) => order.clientOrderId === sent.clientOrderId))
  const state = waits?.problem ? "problem" as const : waits ? "waiting" as const : "review" as const
  const title = state === "problem" ? "orders.problemTitle" : waits ? "orders.keptTitle" : "orders.sentTitle"
  const body = waits?.problem ? `orders.problem.${waits.problem}` : waits ? "orders.keptBody" : "orders.sentBody"
  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <OrderHead title={t(title)} sub={sent.client} />
      <View style={styles.body}>
        <View style={styles.card}>
          <View style={styles.sum}>
            <Text style={styles.sumText}>{t("orders.total")}</Text>
            <Text style={styles.sumText}>{orderMoney(sent.total, currency, i18n.language)}</Text>
          </View>
          <StatePill state={state} label={t(`orders.status.${state}`)} />
          <Text style={styles.lead}>{t(body)}</Text>
        </View>
        <Pressable testID="order-close" accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
          <Text style={styles.primaryText}>{t(inVisit ? "orders.backToVisit" : "orders.backToOrders")}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  list: { flex: 1 },
  body: { padding: fieldTheme.space.lg, gap: fieldTheme.space.md },
  card: { ...fieldTheme.card, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.md, gap: fieldTheme.space.sm },
  row: { minHeight: 72, flexDirection: "row", alignItems: "center" },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: fieldTheme.color.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20 },
  short: { color: fieldTheme.color.danger, fontWeight: "700" },
  lead: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 21 },
  link: { minHeight: 40, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "700" },
  step: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.sm },
  quantity: { minWidth: 44, height: 44, padding: 0, textAlign: "center", color: fieldTheme.color.ink, fontSize: 17, fontWeight: "700" },
  off: { opacity: 0.35 },
  foot: { backgroundColor: fieldTheme.color.surface, borderTopWidth: 1, borderTopColor: fieldTheme.color.border, paddingHorizontal: fieldTheme.space.lg, paddingTop: fieldTheme.space.md, gap: fieldTheme.space.sm },
  sum: { flexDirection: "row", justifyContent: "space-between", gap: fieldTheme.space.md },
  sumText: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  primary: { minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary, paddingHorizontal: fieldTheme.space.lg },
  primaryText: { color: fieldTheme.color.onColor, fontSize: 17, fontWeight: "700" },
  pressed: { opacity: 0.72 },
}))
