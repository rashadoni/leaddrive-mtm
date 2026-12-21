import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import { api } from "../../services/api"
import { ask } from "../../services/app-feedback"
import { readRoughLocation } from "../../services/location-fix"
import { toRouteContactDetail, type RouteContactDetail } from "../../services/route-contact-detail"
import { toRouteContactChangeOffer } from "../../services/route-contact-change"
import {
  currentWorkplace,
  EMPTY_WORKPLACE_PLACE_CHOICE,
  endsOldByDefault,
  latestReading,
  requesterPointOf,
  workplaceMoveBody,
  workplaceMoveProblem,
  workplaceRequestFailure,
  WORKPLACE_MOVE_REASON_MAX,
  type RequesterPoint,
  type WorkplacePlaceChoice,
} from "../../services/workplace-place"
import type { LocationFixReading } from "./organization-location-fix-model"
import WorkplacePlacePicker from "../../components/WorkplacePlacePicker"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import HowToButton from "../../components/how-to/HowToButton"
import { isTabletWidth } from "../../theme/layoutBreakpoints"

function newKey(): string {
  return `workplace-move-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * «İş yerini dəyiş» (owner 2026-12-02, mockup approved): the doctor left the
 * place he worked at, and the agent names the new one — a clinic of the base,
 * a new place by its street, or the point where he stands — and says whether
 * the doctor still works at the old one. An agent never changes a client: the
 * request (`WORKPLACE_UPSERT`) waits for a manager, who sees «Köhnə → Yeni»
 * and how far the agent's phone was from the new place.
 *
 * The card is read again when the screen opens, so the request names the
 * workplace rows and the version the manager will approve against.
 */
export default function RouteContactWorkplaceMoveScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const route = useRoute<RouteProp<RootStackParamList, "ContactWorkplaceMove">>()
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const tablet = isTabletWidth(width)
  const headerTop = useHeaderTop()
  const { id, name } = route.params
  const idempotencyKey = useRef(newKey())
  // The agent's point goes with the request as it was first sent: a repeat
  // after a lost answer must be the same request, not a new one.
  const sentRequester = useRef<RequesterPoint | null | undefined>(undefined)
  const [detail, setDetail] = useState<RouteContactDetail | null>(null)
  const [allowed, setAllowed] = useState(true)
  const [choice, setChoice] = useState<WorkplacePlaceChoice>(EMPTY_WORKPLACE_PLACE_CHOICE)
  const [endOld, setEndOld] = useState(false)
  const [reason, setReason] = useState("")
  const [rough, setRough] = useState<LocationFixReading | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const response = await api.getRouteContactDetail(id)
      if (!response?.success || !response.data?.contact) throw new Error("CONTACT_NOT_FOUND")
      const loaded = toRouteContactDetail(response.data.contact)
      setDetail(loaded)
      setAllowed(toRouteContactChangeOffer(response.data.changeRequest).workplaceAllowed)
      setEndOld(endsOldByDefault(loaded))
    } catch (loadError: any) {
      if (loadError?.message === "SESSION_EXPIRED") return
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { void load() }, [load])
  useEffect(() => { setReason((current) => current || t("workplaceMove.defaultReason")) }, [t])

  // Roughly where the phone is, without waking the GPS: the list says how far each clinic is.
  useEffect(() => {
    let alive = true
    void readRoughLocation().then((reading) => { if (alive && reading) setRough(reading) })
    return () => { alive = false }
  }, [])

  const old = detail ? currentWorkplace(detail) : null

  const submit = async () => {
    if (!detail || saving) return
    const now = Date.now()
    const problem = workplaceMoveProblem(detail, choice, reason, now)
    if (problem) {
      setError(problem in { samePlace: 1, reason: 1, notStored: 1 }
        ? t(`workplaceMove.problems.${problem}`)
        : t(`workplacePlace.problems.${problem}`))
      return
    }
    setSaving(true)
    setError("")
    // Any recent fix of the phone, «Buradayam» included, tells the manager where the agent stood.
    const reading = latestReading(choice.option === "here" ? choice.herePoint : null, rough)
    if (sentRequester.current === undefined) sentRequester.current = requesterPointOf(reading, now)
    try {
      const response = await api.submitContactWorkplaceRequest(id, workplaceMoveBody({
        idempotencyKey: idempotencyKey.current,
        detail,
        choice,
        endOld,
        reason,
        requester: sentRequester.current,
      }))
      if (!response?.success) throw new Error("WORKPLACE_REQUEST_NOT_STORED")
    } catch (submitError: any) {
      setSaving(false)
      if (submitError?.message === "SESSION_EXPIRED") return
      const failure = workplaceRequestFailure(submitError)
      // A refusal stored nothing under this key; a lost answer may have, and
      // then the same key must carry the same request again.
      if (failure !== "offline") {
        idempotencyKey.current = newKey()
        sentRequester.current = undefined
      }
      setError(t(`workplaceMove.failures.${failure}`))
      return
    }
    setSaving(false)
    await ask({
      title: t("workplaceMove.sent"),
      message: t("workplaceMove.sentBody"),
      tone: "success",
      buttons: [{ text: "OK", value: true }],
      dismissValue: true,
    })
    navigation.goBack()
  }

  return (
    <KeyboardAvoidingView style={styles.root}>
      <View style={[styles.header, { paddingTop: headerTop }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("workplaceMove.back")}
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Icon name="arrow-back" size={21} color={fieldTheme.color.onColor} />
          <Text style={styles.backText}>{t("workplaceMove.back")}</Text>
        </Pressable>
        <View style={styles.titleRow}>
          <Text style={[styles.title, styles.titleText]} numberOfLines={2}>{t("workplaceMove.title")}</Text>
          <HowToButton film="moved" onDark />
        </View>
      </View>

      {loading ? (
        <View style={styles.state}>
          <ActivityIndicator size="large" color={fieldTheme.color.primaryStrong} />
          <Text style={styles.stateText}>{t("workplaceMove.loading")}</Text>
        </View>
      ) : loadFailed || !detail ? (
        <View style={styles.state}>
          <Icon name="cloud-offline-outline" size={34} color={fieldTheme.color.inkMuted} />
          <Text style={styles.stateText}>{t("workplaceMove.loadFailed")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void load()} style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
            <Text style={styles.retryText}>{t("workplaceMove.retry")}</Text>
          </Pressable>
        </View>
      ) : !allowed ? (
        <View style={styles.state}>
          <Icon name="lock-closed-outline" size={34} color={fieldTheme.color.inkMuted} />
          <Text style={styles.stateText} testID="workplace-move-disabled">{t("workplaceMove.disabled")}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, tablet && styles.contentTablet]} keyboardShouldPersistTaps="handled">
          <View style={styles.doctorCard} testID="workplace-move-doctor">
            <Text style={styles.doctorName}>
              {detail.name || name || ""}
              {detail.specialty ? <Text style={styles.doctorSpecialty}> · {detail.specialty}</Text> : null}
            </Text>
            <Text style={styles.muted}>{old ? t("workplaceMove.now", { place: old.name }) : t("workplaceMove.nowNone")}</Text>
          </View>

          <Text style={styles.section}>{t("workplaceMove.section")}</Text>
          <WorkplacePlacePicker
            choice={choice}
            onChange={setChoice}
            rough={rough}
            currentCustomerIds={detail.workplaces.flatMap((workplace) => (workplace.customerId ? [workplace.customerId] : []))}
            addressHintManager
          />

          {old ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: endOld }}
              onPress={() => setEndOld((value) => !value)}
              style={({ pressed }) => [styles.check, pressed && styles.pressed]}
              testID="workplace-move-end-old"
            >
              <View style={[styles.box, endOld && styles.boxChecked]}>
                {endOld ? <Icon name="checkmark" size={16} color={fieldTheme.color.onColor} /> : null}
              </View>
              <Text style={styles.checkText}>{t("workplaceMove.endOld")}</Text>
            </Pressable>
          ) : null}

          <View style={styles.field}>
            <Text style={styles.label}>{t("workplaceMove.reason")}</Text>
            <Text style={styles.muted}>{t("workplaceMove.reasonHint")}</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              multiline
              maxLength={WORKPLACE_MOVE_REASON_MAX}
              style={[styles.input, styles.multiline]}
              testID="workplace-move-reason"
            />
          </View>

          <View style={styles.notice}>
            <Icon name="shield-checkmark-outline" size={20} color={fieldTheme.color.primaryStrong} />
            <Text style={styles.noticeText}>{t("workplaceMove.notice")}</Text>
          </View>

          {error ? <Text style={styles.error} accessibilityLiveRegion="polite" testID="workplace-move-error">{error}</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void submit()}
            style={({ pressed }) => [styles.submit, pressed && styles.pressed, saving && styles.disabled]}
            testID="workplace-move-submit"
          >
            {saving ? <ActivityIndicator color={fieldTheme.color.onColor} /> : <Icon name="send-outline" size={20} color={fieldTheme.color.onColor} />}
            <Text style={styles.submitText}>{t("workplaceMove.submit")}</Text>
          </Pressable>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  header: { paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.lg, backgroundColor: fieldTheme.color.primaryStrong },
  backButton: { alignSelf: "flex-start", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, paddingRight: fieldTheme.space.md },
  backText: { color: fieldTheme.color.onColor, fontSize: 14, fontWeight: "800" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.sm },
  titleText: { flex: 1 },
  title: { color: fieldTheme.color.onColor, fontSize: 23, lineHeight: 29, fontWeight: "900" },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 },
  stateText: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 21, fontWeight: "700", textAlign: "center" },
  retry: { minHeight: 44, justifyContent: "center", paddingHorizontal: 18, borderRadius: 14, backgroundColor: fieldTheme.color.primary },
  retryText: { color: fieldTheme.color.onColor, fontWeight: "900" },
  content: { width: "100%", maxWidth: 760, alignSelf: "center", padding: 16, paddingBottom: 40, gap: 12 },
  contentTablet: { padding: 24 },
  doctorCard: { gap: 4, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  doctorName: { color: fieldTheme.color.ink, fontSize: 16, fontWeight: "900" },
  doctorSpecialty: { color: fieldTheme.color.inkMuted, fontSize: 14, fontWeight: "600" },
  section: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "900", letterSpacing: 0.6, marginTop: 4 },
  check: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: fieldTheme.color.inkMuted, alignItems: "center", justifyContent: "center" },
  boxChecked: { borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.primary },
  checkText: { flex: 1, color: fieldTheme.color.ink, fontSize: 14, fontWeight: "700" },
  field: { gap: 6 },
  label: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "800" },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },
  input: { minHeight: 48, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: 14, paddingHorizontal: 14, color: fieldTheme.color.ink, backgroundColor: fieldTheme.color.surface, fontSize: 15 },
  multiline: { minHeight: 80, paddingTop: 13, textAlignVertical: "top" },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 14, backgroundColor: fieldTheme.color.primarySoft },
  noticeText: { flex: 1, color: fieldTheme.color.ink, fontSize: 13, lineHeight: 19 },
  error: { color: fieldTheme.color.danger, fontSize: 13, lineHeight: 18 },
  submit: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, borderRadius: 15, backgroundColor: fieldTheme.color.primary },
  submitText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "900" },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
}))
