import { TimeText as Text } from "../../attendance/ui/TimeText"
import React, { useMemo, useState } from "react"
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context"
import { fieldTheme, themed, useFieldColorScheme } from "../../theme/fieldTheme"
import { LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"
import {
  countryOfNumber,
  flagOf,
  formatNational,
  nationalDigits,
  nationalExample,
  phoneCountry,
  phoneLang,
  searchCountries,
  type PhoneCountry,
  type PhoneValue,
} from "../../lib/phone-countries"

/**
 * The number of the sign-in and of the WhatsApp code (owner, 2026-12-22: «если по
 * номеру, то пусть будет списком стран с кодом выбора и потом только формат
 * номера — там 9 чисел бывает»). The country — flag and code, Azerbaijan unless
 * changed — is a button that opens the list; the field beside it takes only the
 * number's own digits, grouped as the number is said («50 123 45 67»), and counts
 * them against the country's length. A whole number pasted with its «+» picks its
 * country by itself.
 */
export default function PhoneNumberField({
  value,
  onChange,
  fieldId,
  label,
  invalid,
  problem,
  editable = true,
  autoFocus,
  returnKeyType,
  onSubmitEditing,
}: {
  value: PhoneValue
  onChange: (next: PhoneValue) => void
  /**
   * The test id of the number's own input; the country button is `<fieldId>-country`.
   * Not `testID`: on the component itself it would be found before the input.
   */
  fieldId: string
  label: string
  invalid?: boolean
  /** Said right under the field (a short number), not in a box the keyboard and the button push off the screen. */
  problem?: string | null
  editable?: boolean
  autoFocus?: boolean
  returnKeyType?: "go" | "send" | "next" | "done"
  onSubmitEditing?: () => void
}) {
  const { t, i18n } = useTranslation()
  const lang = phoneLang(i18n?.language)
  const country = phoneCountry(value.iso)
  const [picking, setPicking] = useState(false)
  const shown = formatNational(value.digits, country.iso)
  const complete = value.digits.length >= country.min

  const type = (raw: string) => {
    const pasted = raw.trim()
    if (pasted.startsWith("+") || (pasted.startsWith("00") && pasted.replace(/\D/g, "").length > country.max)) {
      const found = countryOfNumber(pasted.replace(/^00/, ""))
      if (found) {
        const iso = phoneCountry(value.iso).dial === found.dial ? value.iso : found.iso
        const digits = pasted.replace(/\D/g, "").replace(/^00/, "").slice(found.dial.length)
        onChange({ iso, digits: nationalDigits(digits, phoneCountry(iso)) })
        return
      }
    }
    let digits = nationalDigits(raw, country)
    // Backspace over a space between groups leaves the digits as they were:
    // take the digit before it, as the person meant.
    if (digits === value.digits && raw.length < shown.length) digits = digits.slice(0, -1)
    onChange({ iso: country.iso, digits })
  }

  return (
    <>
      <View style={[styles.wrap, (invalid || Boolean(problem)) && styles.wrapError]}>
        <Pressable
          testID={`${fieldId}-country`}
          accessibilityRole="button"
          accessibilityLabel={`${t("auth.country")}: ${country.names[lang]} +${country.dial}`}
          onPress={() => setPicking(true)}
          disabled={!editable}
          style={({ pressed }) => [styles.country, pressed && styles.pressed]}
        >
          <Text style={styles.flag}>{flagOf(country.iso)}</Text>
          <Text style={styles.dial}>+{country.dial}</Text>
          <Icon name="chevron-down" size={16} color={fieldTheme.color.inkMuted} />
        </Pressable>
        <View style={styles.divider} />
        <TextInput
          testID={fieldId}
          style={styles.input}
          value={shown}
          onChangeText={type}
          placeholder={nationalExample(country.iso)}
          placeholderTextColor="#81928B"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          autoFocus={autoFocus}
          editable={editable}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          accessibilityLabel={label}
        />
        {/* Empty, the example says the format; the count beside it only cut the example short (720 px). */}
        {value.digits ? (
        <View style={styles.count} accessibilityLabel={t("auth.phoneDigitsCount", { have: value.digits.length, need: country.min })}>
          {complete ? (
            <Icon testID={`${fieldId}-complete`} name="checkmark-circle" size={20} color={fieldTheme.color.success} />
          ) : (
            <Text testID={`${fieldId}-count`} style={styles.countText}>{value.digits.length}/{country.min}</Text>
          )}
        </View>
        ) : null}
      </View>
      {problem ? (
        <View style={styles.problem} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={17} color={fieldTheme.color.danger} />
          <Text testID={`${fieldId}-problem`} style={styles.problemText}>{problem}</Text>
        </View>
      ) : null}
      {picking ? (
        <CountryList
          listId={fieldId}
          chosen={country.iso}
          onPick={(picked) => {
            setPicking(false)
            onChange({ iso: picked.iso, digits: nationalDigits(value.digits, picked) })
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  )
}

/** Its own provider: inside a Modal the app's insets read 0 (the cross under the clock, 2026-12-21). */
function CountryList(props: { listId: string; chosen: string; onPick: (country: PhoneCountry) => void; onClose: () => void }) {
  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={props.onClose}>
      <SafeAreaProvider>
        <CountrySheet {...props} />
      </SafeAreaProvider>
    </Modal>
  )
}

function CountrySheet({ listId, chosen, onPick, onClose }: { listId: string; chosen: string; onPick: (country: PhoneCountry) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const lang = phoneLang(i18n?.language)
  const insets = useSafeAreaInsets()
  const colorScheme = useFieldColorScheme()
  const [query, setQuery] = useState("")
  const found = useMemo(() => searchCountries(query, lang), [query, lang])

  return (
    <View testID={`${listId}-country-list`} style={[styles.sheet, { paddingTop: insets.top + fieldTheme.space.md, paddingBottom: insets.bottom }]}>
      <View style={styles.sheetHead}>
        <Text style={styles.sheetTitle}>{t("auth.countryTitle")}</Text>
        <Pressable
          testID={`${listId}-country-close`}
          accessibilityRole="button"
          accessibilityLabel={t("auth.countryClose")}
          onPress={onClose}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Icon name="close" size={24} color={fieldTheme.color.ink} />
        </Pressable>
      </View>
      <View style={styles.search}>
        <Icon name="search" size={19} color={fieldTheme.color.inkMuted} />
        <TextInput
          testID={`${listId}-country-search`}
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder={t("auth.countrySearch")}
          placeholderTextColor="#81928B"
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel={t("auth.countrySearch")}
        />
      </View>
      <FlatList
        data={found}
        extraData={[colorScheme, chosen]}
        keyExtractor={(country) => country.iso}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={styles.none}>{t("auth.countryNone")}</Text>}
        renderItem={({ item }) => (
          <Pressable
            testID={`${listId}-country-${item.iso}`}
            accessibilityRole="button"
            accessibilityState={{ selected: item.iso === chosen }}
            onPress={() => onPick(item)}
            style={({ pressed }) => [styles.row, item.iso === chosen && styles.rowOn, pressed && styles.pressed]}
          >
            <Text style={styles.rowFlag}>{flagOf(item.iso)}</Text>
            <Text style={styles.rowName} numberOfLines={1}>{item.names[lang]}</Text>
            <Text style={styles.rowDial}>+{item.dial}</Text>
            {item.iso === chosen ? <Icon name="checkmark" size={20} color={fieldTheme.color.primary} /> : <View style={styles.rowTick} />}
          </Pressable>
        )}
      />
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  wrap: {
    minHeight: 56,
    borderWidth: 1.5,
    borderColor: fieldTheme.color.border,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.surface,
    flexDirection: "row",
    alignItems: "center",
  },
  wrapError: { borderColor: fieldTheme.color.danger },
  country: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: fieldTheme.space.md,
    paddingRight: fieldTheme.space.sm,
  },
  flag: { fontSize: 22 },
  dial: { color: fieldTheme.color.ink, fontSize: 16, fontWeight: "800" },
  divider: { width: 1, alignSelf: "stretch", marginVertical: 12, backgroundColor: fieldTheme.color.border },
  input: { flex: 1, minHeight: 54, paddingHorizontal: fieldTheme.space.md, color: fieldTheme.color.ink, fontSize: 17, letterSpacing: 0.5 },
  count: { minWidth: 44, alignItems: "center", justifyContent: "center", paddingRight: fieldTheme.space.md },
  problem: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  problemText: { flex: 1, color: fieldTheme.color.danger, fontSize: 13, fontWeight: "700" },
  countText: { color: fieldTheme.color.inkMuted, fontSize: 13, fontWeight: "800" },
  sheet: { flex: 1, backgroundColor: fieldTheme.color.canvas, paddingHorizontal: fieldTheme.space.lg },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: fieldTheme.space.md },
  sheetTitle: { color: fieldTheme.color.ink, fontSize: 22, fontWeight: "900" },
  close: { minWidth: LAYOUT_TOUCH_TARGETS.compact, minHeight: LAYOUT_TOUCH_TARGETS.compact, alignItems: "center", justifyContent: "center" },
  search: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.sm,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1.5,
    borderColor: fieldTheme.color.border,
    backgroundColor: fieldTheme.color.surface,
    paddingHorizontal: fieldTheme.space.md,
    marginBottom: fieldTheme.space.sm,
  },
  searchInput: { flex: 1, minHeight: 48, color: fieldTheme.color.ink, fontSize: 16 },
  none: { color: fieldTheme.color.inkMuted, fontSize: 14, textAlign: "center", marginTop: fieldTheme.space.xl },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.md,
    paddingHorizontal: fieldTheme.space.md,
    borderRadius: fieldTheme.radius.md,
  },
  rowOn: { backgroundColor: fieldTheme.color.primarySoft },
  rowFlag: { fontSize: 24 },
  rowName: { flex: 1, color: fieldTheme.color.ink, fontSize: 16, fontWeight: "700" },
  rowDial: { color: fieldTheme.color.inkMuted, fontSize: 15, fontWeight: "800" },
  rowTick: { width: 20 },
  pressed: { opacity: 0.72 },
}))
