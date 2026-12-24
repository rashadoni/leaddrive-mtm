import React, { useCallback, useState } from "react"
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native"
import { useTranslation } from "react-i18next"
import { useNavigation } from "@react-navigation/native"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import ConfirmSheet from "../../components/ConfirmSheet"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import { useAutoRefresh } from "../../hooks/useAutoRefresh"
import { formatLocalizedDateTime } from "../../lib/format-localized-date"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import { deleteWaitingOrder, orderMoney, orderTotal, retryOrder } from "../../services/agent-orders"
import { runMobileSync } from "../../services/sync-engine"
import { ordersOfMine, useOrdersStore } from "../../store/orders"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { OrderHead, StatePill } from "./order-parts"

/** «Sifarişlər»: what this agent wrote — first what is still in the phone, then what the office has and how it decided. */
export default function AgentOrdersScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const mine = useOrdersStore(ordersOfMine)
  const { page, waiting, seen, refresh } = useOrdersStore()
  const [open, setOpen] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [pulled, setPulled] = useState(false)
  useAutoRefresh(useCallback(() => { refresh().catch(() => {}) }, [refresh]), 2 * 60_000)
  const pull = async () => {
    setPulled(true)
    await runMobileSync().catch(() => {})
    await refresh(true).catch(() => {})
    setPulled(false)
  }
  const again = async (clientOrderId: string) => {
    await retryOrder(clientOrderId)
    await runMobileSync().catch(() => {})
  }
  const money = (amount: string, currency: string | null) => orderMoney(amount, currency, i18n.language)
  const kept = mine ? [...waiting].reverse() : []
  // The list is asked again after an order leaves; between the two answers it must not show twice.
  const keptIds = new Set(kept.map((order) => order.clientOrderId))
  const sent = mine ? page.orders.filter((order) => !keptIds.has(order.clientOrderId)) : []

  return (
    <View style={styles.root}>
      <LightScreenStatusBar />
      <OrderHead back={t("orders.backToMore")} onBack={() => navigation.goBack()} title={t("orders.title")} />
      <ScrollView style={styles.list} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => { pull().catch(() => {}) }} />}>
        {kept.map((order) => {
          const state = order.problem ? "problem" as const : "waiting" as const
          return (
            <View key={order.clientOrderId} style={styles.card}>
              <View style={styles.sum}>
                <Text style={styles.client}>{order.client.name}</Text>
                <Text style={styles.total}>{money(orderTotal(order.lines), seen.currency)}</Text>
              </View>
              <StatePill state={state} label={t(`orders.status.${state}`)} />
              <Text style={styles.muted}>{formatLocalizedDateTime(order.takenAt, i18n.language)}</Text>
              {order.problem ? (
                <>
                  <Text style={styles.problem}>{t(`orders.problem.${order.problem}`)}</Text>
                  <View style={styles.actions}>
                    <Pressable accessibilityRole="button" onPress={() => { again(order.clientOrderId).catch(() => {}) }} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
                      <Text style={styles.outlineText}>{t("orders.again")}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => setRemoving(order.clientOrderId)} style={({ pressed }) => [styles.outline, styles.remove, pressed && styles.pressed]}>
                      <Text style={[styles.outlineText, styles.removeText]}>{t("orders.remove")}</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}
            </View>
          )
        })}
        {sent.map((order) => (
          <Pressable key={order.id} testID={`order-${order.label}`} accessibilityRole="button" accessibilityState={{ expanded: open === order.id }} onPress={() => setOpen(open === order.id ? null : order.id)}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
            <View style={styles.sum}>
              <Text style={styles.client}>{order.client}</Text>
              <Text style={styles.total}>{money(order.total, order.currency)}</Text>
            </View>
            <StatePill state={order.status} label={t(`orders.status.${order.status}`)} />
            <Text style={styles.muted}>{`${order.label} · ${formatLocalizedDateTime(order.takenAt, i18n.language)}`}</Text>
            {order.rejectReason ? <Text style={styles.problem}>{order.rejectReason}</Text> : null}
            {open === order.id ? order.lines.map((line, index) => (
              <View key={index} style={styles.line}>
                <Text style={styles.lineName}>{line.name}</Text>
                <Text style={styles.lineAmount}>{`${line.quantity}${line.total ? ` · ${money(line.total, order.currency)}` : ""}`}</Text>
              </View>
            )) : null}
          </Pressable>
        ))}
        {kept.length || sent.length ? null : <Text style={styles.muted}>{t("orders.noOrders")}</Text>}
      </ScrollView>
      {mine && page.enabled ? (
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, fieldTheme.space.md) }]}>
          {page.rules.atClient === "required" ? (
            // The company takes orders at the client only (CRM «Sifariş qaydaları»): they are written in a visit.
            <Text testID="order-in-visit-only" style={styles.muted}>{t("orders.rules.inVisitOnly")}</Text>
          ) : (
            <Pressable testID="order-new" accessibilityRole="button" onPress={() => navigation.navigate("Order")} style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
              <Text style={styles.primaryText}>{t("orders.new")}</Text>
            </Pressable>
          )}
        </View>
      ) : null}
      <ConfirmSheet visible={removing !== null} iconColor={fieldTheme.color.danger} title={t("orders.removeTitle")} message={t("orders.removeBody")} confirmText={t("orders.remove")} cancelText={t("common.cancel")} destructive
        onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) deleteWaitingOrder(removing).catch(() => {}); setRemoving(null) }} />
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  list: { flex: 1 },
  body: { padding: fieldTheme.space.lg, gap: fieldTheme.space.md },
  card: { ...fieldTheme.card, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.lg, gap: fieldTheme.space.sm },
  sum: { flexDirection: "row", justifyContent: "space-between", gap: fieldTheme.space.md },
  client: { flex: 1, minWidth: 0, color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  total: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20 },
  problem: { color: fieldTheme.color.danger, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: fieldTheme.space.sm },
  outline: { minHeight: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: fieldTheme.color.primary, borderRadius: fieldTheme.radius.md, paddingHorizontal: fieldTheme.space.lg },
  outlineText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "700" },
  remove: { borderColor: fieldTheme.color.border },
  removeText: { color: fieldTheme.color.danger },
  line: { flexDirection: "row", justifyContent: "space-between", gap: fieldTheme.space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fieldTheme.color.border, paddingTop: fieldTheme.space.sm },
  lineName: { flex: 1, minWidth: 0, color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20 },
  lineAmount: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 20 },
  foot: { backgroundColor: fieldTheme.color.surface, borderTopWidth: 1, borderTopColor: fieldTheme.color.border, paddingHorizontal: fieldTheme.space.lg, paddingTop: fieldTheme.space.md },
  primary: { minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary, paddingHorizontal: fieldTheme.space.lg },
  primaryText: { color: fieldTheme.color.onColor, fontSize: 17, fontWeight: "700" },
  pressed: { opacity: 0.72 },
}))
