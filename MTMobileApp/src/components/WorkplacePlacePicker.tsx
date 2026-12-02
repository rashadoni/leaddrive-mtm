import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { api } from "../services/api"
import { readLocationFix } from "../services/location-fix"
import PlacesMap from "./PlacesMap"
import {
  candidateDistanceMeters,
  HERE_POINT_MAX_AGE_MS,
  PLACE_ADDRESS_MAX,
  PLACE_NAME_MAX,
  toWorkplacePlaceCandidates,
  WORKPLACE_PLACE_OPTIONS,
  type WorkplacePlaceCandidate,
  type WorkplacePlaceChoice,
  type WorkplacePlaceOption,
} from "../services/workplace-place"
import { formatLocationFixDistance, type LocationFixReading } from "../screens/base/organization-location-fix-model"
import { fieldTheme, themed } from "../theme/fieldTheme"

/** Search from this many letters; fewer find half the base. */
const SEARCH_FROM = 2
/** The list is part of the page, not a frame of its own: a few rows, then a narrower search. */
const SHOWN_RESULTS = 8

const OPTION_COPY: Record<WorkplacePlaceOption, { title: string; hint: string; icon: string }> = {
  list: { title: "workplacePlace.listTitle", hint: "workplacePlace.listHint", icon: "list-outline" },
  address: { title: "workplacePlace.addressTitle", hint: "workplacePlace.addressHint", icon: "create-outline" },
  here: { title: "workplacePlace.hereTitle", hint: "workplacePlace.hereHint", icon: "locate-outline" },
}

/**
 * «Harada işləyir» / «Yeni iş yeri» (owner-approved mockup 2026-12-02): three
 * radio cards — a clinic of the base, a new place by its street, or the point
 * where the agent stands. The same on «İş yerini dəyiş» and «Yeni həkim».
 * The rules and what is sent live in services/workplace-place.ts; this draws
 * them and fetches what they need: the base's clinics and a GPS point.
 */
export default function WorkplacePlacePicker({ choice, onChange, rough, currentCustomerIds = [], addressHintManager = false }: {
  choice: WorkplacePlaceChoice
  onChange: (next: WorkplacePlaceChoice) => void
  /** Roughly where the phone is: the list says how far each clinic is. */
  rough: LocationFixReading | null
  /** The doctor's workplaces now: marked in the list. */
  currentCustomerIds?: readonly string[]
  /** «Adı və küçəsi; menecer bazaya əlavə edəcək» — on the doctor's move. */
  addressHintManager?: boolean
}) {
  const { t, i18n } = useTranslation()
  const latest = useRef({ choice, onChange })
  latest.current = { choice, onChange }
  const update = useCallback((patch: Partial<WorkplacePlaceChoice>) => {
    latest.current.onChange({ ...latest.current.choice, ...patch })
  }, [])

  const [query, setQuery] = useState("")
  const [results, setResults] = useState<WorkplacePlaceCandidate[]>([])
  const [searching, setSearching] = useState(false)
  const [searchFailed, setSearchFailed] = useState(false)
  const [searchRound, setSearchRound] = useState(0)
  const [locating, setLocating] = useState(false)
  const [locateFailed, setLocateFailed] = useState(false)

  const term = query.trim()
  useEffect(() => {
    if (choice.option !== "list" || term.length < SEARCH_FROM) {
      setResults([])
      setSearching(false)
      setSearchFailed(false)
      return
    }
    const controller = new AbortController()
    setSearching(true)
    setSearchFailed(false)
    const timer = setTimeout(() => {
      api.searchWorkplacePlaces(term, controller.signal)
        .then((response: any) => {
          if (controller.signal.aborted) return
          if (!response?.success) throw new Error("WORKPLACE_PLACES_NOT_READ")
          setResults(toWorkplacePlaceCandidates(response?.data?.organizations).slice(0, SHOWN_RESULTS))
        })
        .catch((error: any) => {
          if (controller.signal.aborted || error?.message === "ABORTED" || error?.message === "SESSION_EXPIRED") return
          setResults([])
          setSearchFailed(true)
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false)
        })
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [choice.option, term, searchRound])

  const locate = useCallback(async () => {
    setLocating(true)
    setLocateFailed(false)
    try {
      const reading = await readLocationFix()
      update({ herePoint: reading })
    } catch {
      setLocateFailed(true)
    } finally {
      setLocating(false)
    }
  }, [update])

  // «Buradayam» reads the point the moment it is chosen; a point grown old is read again.
  const herePoint = choice.herePoint
  useEffect(() => {
    if (choice.option !== "here" || locating) return
    if (herePoint && Date.now() - herePoint.timestamp <= HERE_POINT_MAX_AGE_MS) return
    if (locateFailed) return
    void locate()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per choosing «Buradayam»
  }, [choice.option])

  const units = { m: t("workplacePlace.unitM"), km: t("workplacePlace.unitKm") }
  const distance = (meters: number | null) => (meters === null ? undefined : formatLocationFixDistance(meters, i18n.language, units))
  const shown = choice.picked && !results.some((row) => row.id === choice.picked?.id) ? [choice.picked, ...results] : results
  const hereLabel = herePoint
    ? [t("workplacePlace.youAreHere"), typeof herePoint.accuracy === "number" ? t("workplacePlace.accuracy", { meters: Math.round(herePoint.accuracy) }) : null]
      .filter(Boolean).join(" · ")
    : ""

  return (
    <View style={styles.root} accessibilityRole="radiogroup">
      {WORKPLACE_PLACE_OPTIONS.map((option) => {
        const checked = choice.option === option
        const copy = OPTION_COPY[option]
        const hint = option === "address" && addressHintManager ? "workplacePlace.addressHintManager" : copy.hint
        return (
          <View key={option} style={[styles.option, checked && styles.optionChecked]} testID={`workplace-place-${option}`}>
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => { if (!checked) update({ option }) }}
              style={({ pressed }) => [styles.optionHead, pressed && styles.pressed]}
            >
              <View style={[styles.radio, checked && styles.radioChecked]}>{checked ? <View style={styles.radioDot} /> : null}</View>
              <View style={styles.flex}>
                <Text style={styles.optionTitle}>{t(copy.title)}</Text>
                <Text style={styles.optionHint}>{t(hint)}</Text>
              </View>
              <Icon name={copy.icon} size={20} color={checked ? fieldTheme.color.primaryStrong : fieldTheme.color.inkMuted} />
            </Pressable>

            {checked && option === "list" ? (
              <View style={styles.optionBody}>
                <View style={styles.searchBox}>
                  <Icon name="search-outline" size={18} color={fieldTheme.color.inkMuted} />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t("workplacePlace.search")}
                    placeholderTextColor={fieldTheme.color.inkMuted}
                    style={styles.searchInput}
                    autoCorrect={false}
                    testID="workplace-place-search"
                  />
                  {searching ? <ActivityIndicator size="small" color={fieldTheme.color.primaryStrong} /> : null}
                </View>
                {term.length < SEARCH_FROM && !choice.picked ? <Text style={styles.muted}>{t("workplacePlace.searchShort")}</Text> : null}
                {searchFailed ? (
                  <View style={styles.inlineRow}>
                    <Text style={[styles.muted, styles.flex]}>{t("workplacePlace.searchFailed")}</Text>
                    <Pressable accessibilityRole="button" onPress={() => setSearchRound((round) => round + 1)} style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}>
                      <Text style={styles.smallButtonText}>{t("workplacePlace.retry")}</Text>
                    </Pressable>
                  </View>
                ) : null}
                {!searching && !searchFailed && term.length >= SEARCH_FROM && results.length === 0 ? (
                  <Text style={styles.muted} testID="workplace-place-none">{t("workplacePlace.noResults")}</Text>
                ) : null}
                {shown.length > 0 ? (
                  <View style={styles.results} testID="workplace-place-results">
                    {shown.map((row, index) => {
                      const selected = choice.picked?.id === row.id
                      const current = currentCustomerIds.includes(row.id)
                      const meta = [row.area, row.address, distance(candidateDistanceMeters(row, rough))].filter(Boolean).join(" · ")
                      return (
                        <Pressable
                          key={row.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => update({ picked: row })}
                          style={({ pressed }) => [styles.result, index > 0 && styles.resultDivider, selected && styles.resultSelected, pressed && styles.pressed]}
                        >
                          <View style={styles.flex}>
                            <Text style={[styles.resultName, selected && styles.resultNameSelected]}>{row.name}</Text>
                            {meta ? <Text style={styles.resultMeta}>{meta}</Text> : null}
                            {current ? <Text style={styles.resultCurrent}>{t("workplacePlace.currentPlace")}</Text> : null}
                          </View>
                          {selected ? <Icon name="checkmark-circle" size={22} color={fieldTheme.color.primary} accessibilityLabel={t("workplacePlace.selected")} /> : null}
                        </Pressable>
                      )
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}

            {checked && option === "address" ? (
              <View style={styles.optionBody}>
                <View style={styles.field}>
                  <Text style={styles.label}>{t("workplacePlace.placeName")}</Text>
                  <TextInput
                    value={choice.name}
                    onChangeText={(name) => update({ name })}
                    maxLength={PLACE_NAME_MAX}
                    style={styles.input}
                    testID="workplace-place-name"
                  />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>{t("workplacePlace.street")}</Text>
                  <TextInput
                    value={choice.address}
                    onChangeText={(address) => update({ address })}
                    maxLength={PLACE_ADDRESS_MAX}
                    style={styles.input}
                    testID="workplace-place-street"
                  />
                </View>
              </View>
            ) : null}

            {checked && option === "here" ? (
              <View style={styles.optionBody}>
                <View style={styles.field}>
                  <Text style={styles.label}>{t("workplacePlace.placeName")}</Text>
                  <TextInput
                    value={choice.hereName}
                    onChangeText={(hereName) => update({ hereName })}
                    maxLength={PLACE_NAME_MAX}
                    style={styles.input}
                    testID="workplace-place-here-name"
                  />
                </View>
                {locating ? (
                  <View style={styles.inlineRow}>
                    <ActivityIndicator color={fieldTheme.color.primaryStrong} />
                    <Text style={styles.muted}>{t("workplacePlace.locating")}</Text>
                  </View>
                ) : null}
                {!locating && locateFailed ? <Text style={styles.warning}>{t("workplacePlace.locateFailed")}</Text> : null}
                {herePoint ? (
                  <PlacesMap
                    height={120}
                    testID="workplace-place-here-map"
                    points={[{ latitude: herePoint.latitude, longitude: herePoint.longitude, label: hereLabel, tone: "agent", accuracy: herePoint.accuracy }]}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={locating}
                  onPress={() => void locate()}
                  style={({ pressed }) => [styles.smallButton, styles.locateButton, pressed && styles.pressed, locating && styles.disabled]}
                  testID="workplace-place-locate"
                >
                  <Icon name="locate-outline" size={18} color={fieldTheme.color.primaryStrong} />
                  <Text style={styles.smallButtonText}>{t("workplacePlace.locateAgain")}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { gap: 10 },
  option: { borderRadius: 16, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface, overflow: "hidden" },
  optionChecked: { borderWidth: 2, borderColor: fieldTheme.color.primary },
  optionHead: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  optionTitle: { color: fieldTheme.color.ink, fontSize: 15, fontWeight: "900" },
  optionHint: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  optionBody: { gap: 10, paddingHorizontal: 14, paddingBottom: 14 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: fieldTheme.color.inkMuted, alignItems: "center", justifyContent: "center" },
  radioChecked: { borderColor: fieldTheme.color.primary },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: fieldTheme.color.primary },
  searchBox: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: fieldTheme.color.primary, borderRadius: 14, paddingHorizontal: 12, backgroundColor: fieldTheme.color.canvas },
  searchInput: { flex: 1, minHeight: 46, color: fieldTheme.color.ink, fontSize: 15 },
  results: { borderRadius: 12, borderWidth: 1, borderColor: fieldTheme.color.border, overflow: "hidden" },
  result: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: fieldTheme.color.surface },
  resultDivider: { borderTopWidth: 1, borderTopColor: fieldTheme.color.border },
  resultSelected: { backgroundColor: fieldTheme.color.primarySoft },
  resultName: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "700" },
  resultNameSelected: { color: fieldTheme.color.primaryStrong, fontWeight: "900" },
  resultMeta: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  resultCurrent: { color: fieldTheme.color.amber, fontSize: 12, fontWeight: "800", marginTop: 2 },
  field: { gap: 6 },
  label: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "800" },
  input: { minHeight: 48, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: 14, paddingHorizontal: 14, color: fieldTheme.color.ink, backgroundColor: fieldTheme.color.canvas, fontSize: 15 },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },
  warning: { color: fieldTheme.color.amber, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  smallButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  smallButtonText: { color: fieldTheme.color.primaryStrong, fontSize: 13, fontWeight: "900" },
  locateButton: { alignSelf: "flex-start" },
  flex: { flex: 1 },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
}))
