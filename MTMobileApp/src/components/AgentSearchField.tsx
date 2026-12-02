import React from "react"
import { StyleSheet, Text, TextInput, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { fieldTheme, themed } from "../theme/fieldTheme"

/**
 * «Agent axtar…» (owner, 2026-12-02): one field for every list where a
 * manager picks or sees his team. The match itself is
 * `services/agent-search.ts` — case and Azerbaijani letters do not matter.
 */
export default function AgentSearchField({ value, onChangeText, testID, compact = false }: {
  value: string
  onChangeText: (value: string) => void
  testID?: string
  /** Inside a sheet or a picker: less space around it. */
  compact?: boolean
}) {
  const { t } = useTranslation()
  return (
    <View style={[styles.box, compact && styles.boxCompact, value.trim() ? styles.boxFilled : null]}>
      <Icon name="search" size={18} color={fieldTheme.color.inkMuted} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={t("agentSearch.placeholder")}
        placeholderTextColor={fieldTheme.color.inkMuted}
        accessibilityLabel={t("agentSearch.label")}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={styles.input}
      />
    </View>
  )
}

/** Said under a list the query emptied: «Bu adla agent yoxdur». */
export function AgentSearchNoMatch({ testID }: { testID?: string }) {
  const { t } = useTranslation()
  return <Text style={styles.noMatch} testID={testID}>{t("agentSearch.noMatch")}</Text>
}

const styles = themed(() => StyleSheet.create({
  box: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    paddingHorizontal: fieldTheme.space.md,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    backgroundColor: fieldTheme.color.surface,
  },
  boxCompact: { minHeight: 44 },
  boxFilled: { borderColor: fieldTheme.color.primary },
  input: { flex: 1, minHeight: 44, paddingVertical: 0, color: fieldTheme.color.ink, fontSize: 15 },
  noMatch: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 19, paddingHorizontal: 4, paddingVertical: fieldTheme.space.sm },
}))
