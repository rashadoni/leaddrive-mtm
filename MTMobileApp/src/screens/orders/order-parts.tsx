import React, { useEffect, useRef, useState, type ReactNode } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import type { OrderStatus } from "../../services/agent-orders"
import { fieldTheme, themed } from "../../theme/fieldTheme"

/** What the three order screens share: the head, the search field, the state of an order. */

export function OrderHead({ back, onBack, title, sub, children }: { back?: string; onBack?: () => void; title: string; sub?: string; children?: ReactNode }) {
  const top = useHeaderTop()
  return (
    <View style={[styles.head, { paddingTop: top }]}>
      {back ? (
        <Pressable testID="order-back" accessibilityRole="button" onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
          <Icon name="arrow-back" size={18} color={fieldTheme.color.primary} />
          <Text style={styles.backText}>{back}</Text>
        </Pressable>
      ) : null}
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      {children}
    </View>
  )
}

export function SearchField({ testID, label, value, onChange }: { testID: string; label: string; value: string; onChange: (text: string) => void }) {
  return (
    <View style={styles.search}>
      <Icon name="search-outline" size={20} color={fieldTheme.color.inkMuted} />
      <TextInput testID={testID} accessibilityLabel={label} placeholder={label} placeholderTextColor={fieldTheme.color.inkMuted} value={value} onChangeText={onChange}
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={styles.searchInput} />
    </View>
  )
}

const SEARCH_AFTER_MS = 300
/** The server's answer for what is typed; `rows` null and `offline` — it cannot be asked now, the screen shows what the phone kept. */
export function useServerSearch<T>(query: string, from: number, ask: (query: string, signal: AbortSignal) => Promise<T[]>) {
  const [found, setFound] = useState<{ query: string | null; rows: T[] | null }>({ query: null, rows: null })
  const asking = useRef(ask)
  asking.current = ask
  const term = query.trim()
  const asked = term.length >= from
  useEffect(() => {
    if (!asked) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      asking.current(term, controller.signal)
        .then((rows) => { if (!controller.signal.aborted) setFound({ query: term, rows }) })
        .catch(() => { if (!controller.signal.aborted) setFound({ query: term, rows: null }) })
    }, term ? SEARCH_AFTER_MS : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [asked, term])
  const answered = asked && found.query === term
  return { rows: answered ? found.rows : null, searching: asked && !answered, offline: answered && found.rows === null }
}

type State = OrderStatus | "waiting" | "problem"
const TONES: Record<State, "amber" | "danger" | "success" | "blue"> = { waiting: "amber", problem: "danger", review: "amber", confirmed: "blue", written: "success", rejected: "danger" }
export function StatePill({ state, label }: { state: State; label: string }) {
  const tone = TONES[state]
  return (
    <View style={[styles.pill, { backgroundColor: fieldTheme.color[`${tone}Soft`] }]}>
      <Text style={[styles.pillText, { color: fieldTheme.color[tone] }]}>{label}</Text>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  head: { backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.md, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border },
  back: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  backText: { color: fieldTheme.color.primary, fontSize: 15, fontWeight: "700" },
  title: { color: fieldTheme.color.ink, fontSize: 24, lineHeight: 30, fontWeight: "700" },
  sub: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 21, marginTop: 2 },
  search: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.md },
  searchInput: { flex: 1, minWidth: 0, color: fieldTheme.color.ink, fontSize: 16, paddingVertical: fieldTheme.space.sm },
  pill: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: fieldTheme.space.md, paddingVertical: 4 },
  pillText: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  pressed: { opacity: 0.72 },
}))
