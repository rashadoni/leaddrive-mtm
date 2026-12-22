import { TimeText as Text } from "../../attendance/ui/TimeText"
import React, { useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useAuthStore } from "../../store/auth"
import { api, REVOKED_REASON } from "../../services/api"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import { isTabletWidth, LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"
import LoginCodeFlow from "./LoginCodeFlow"
import PhoneNumberField from "../../components/auth/PhoneNumberField"
import { DEFAULT_PHONE_COUNTRY, isPhoneComplete, phoneCountry, phoneE164, phoneValueOf, type PhoneValue } from "../../lib/phone-countries"

interface Props {
  serverDomain: string
  companyName: string
  onSwitchServer: () => void
  productName?: string
}

export default function LoginScreen({ serverDomain, companyName, onSwitchServer, productName = "LeadDrive Field" }: Props) {
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const tablet = isTabletWidth(width)
  // A WhatsApp number or an email (owner, 2026-10-15: HR adds employees by number),
  // chosen, not guessed (owner, 2026-12-22: «выбор вход по емеилу или по номеру
  // телефона, если по номеру — список стран с кодом и потом только формат номера»).
  // The number by default: that is how the company adds its people.
  const [method, setMethod] = useState<"phone" | "email">("phone")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState<PhoneValue>({ iso: DEFAULT_PHONE_COUNTRY, digits: "" })
  const [phoneProblem, setPhoneProblem] = useState<string | null>(null)
  // Owner, 2026-10-17: «регистрация или вход» — two tabs, so the WhatsApp way
  // in is no longer below the fold. A phone that remembers a number opens on
  // «Вход»; a new one on «Первый вход».
  const [tab, setTab] = useState<"signin" | "first">("signin")
  const tabTouched = useRef(false)
  // «Забыли пароль?»: the same code, then a new password with its repeat.
  const [resetting, setResetting] = useState(false)
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const login = useAuthStore((state) => state.login)
  const revokedReason = useAuthStore((state) => state.revokedReason)
  const clearRevokedReason = useAuthStore((state) => state.clearRevokedReason)

  useEffect(() => {
    api.getSavedCredentials().then((credentials) => {
      if (!credentials) {
        if (!tabTouched.current) setTab("first")
        return
      }
      if (credentials.email.includes("@")) {
        setMethod("email")
        setEmail(credentials.email)
      } else {
        setMethod("phone")
        setPhone(phoneValueOf(credentials.email))
      }
      // Passwords are never persisted. Only the email convenience field is
      // restored; every new session still requires the user's password.
      setPassword("")
      setRememberMe(true)
    }).catch(() => {})
  }, [])

  const openTab = (next: "signin" | "first") => {
    tabTouched.current = true
    setTab(next)
    setError(null)
    clearRevokedReason()
  }
  const openMethod = (next: "phone" | "email") => {
    setMethod(next)
    setError(null)
    setPhoneProblem(null)
    clearRevokedReason()
  }
  const codePhone = phoneE164(phone)

  const handleLogin = async () => {
    if (loading) return
    if (method === "phone" && phone.digits && !isPhoneComplete(phone)) {
      setError(null)
      setPhoneProblem(t("auth.phoneShort", { need: phoneCountry(phone.iso).min, have: phone.digits.length }))
      return
    }
    const identifier = method === "email" ? email.trim().toLowerCase() : phoneE164(phone)
    if (!identifier || !password) {
      setError(t(method === "email" ? "auth.validationMissingEmail" : "auth.validationMissingPhone"))
      return
    }

    clearRevokedReason()
    setError(null)
    setLoading(true)
    try {
      await login(identifier, password)
      if (rememberMe) await api.saveCredentials(identifier)
      else await api.clearCredentials()
    } catch (e: any) {
      console.warn("[LoginScreen] login failed:", e?.message ?? e)
      setError(t(method === "email" ? "auth.invalidEmailHelp" : "auth.invalidPhoneHelp"))
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* A light screen: the app-wide light-content icons were white on it
          (clock on the Redmi Pad SE, 2026-09-14). Not a tab, so no focus
          juggling: the bar returns to light-content when this unmounts. */}
      <StatusBar barStyle="dark-content" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        // Android 16 draws the app under the status bar (edge-to-edge is
        // enforced), and the green header sat under the clock (2026-09-14).
        contentContainerStyle={[styles.scrollContent, { paddingTop: fieldTheme.space.xl + insets.top }]}
      >
        <View style={[styles.shell, tablet && styles.shellTablet]}>
          <View style={[styles.intro, tablet && styles.introTablet]}>
            <View style={[styles.brandRow, tablet && styles.brandRowTablet]}>
              <View style={[styles.brandMark, tablet && styles.brandMarkTablet]}>
                <Icon name="navigate" size={tablet ? 30 : 22} color={fieldTheme.color.onColor} />
              </View>
              <Text style={styles.brand}>{productName}</Text>
            </View>
            {tablet ? <Text style={styles.introTitle}>{t("auth.welcomeTitle")}</Text> : null}
            {tablet ? <Text style={styles.introBody}>{t("auth.welcomeBody")}</Text> : null}

            {tablet ? (
            <View style={styles.steps}>
              <View style={styles.step}>
                <View style={[styles.stepNumber, styles.stepNumberDone]}>
                  <Icon name="checkmark" size={18} color={fieldTheme.color.primaryStrong} />
                </View>
                <View style={styles.stepCopy}>
                  <Text style={styles.stepTitleMuted}>{t("server.stepCompany")}</Text>
                  <Text style={styles.stepBody} numberOfLines={2}>{companyName || serverDomain}</Text>
                </View>
              </View>
              <View style={[styles.step, styles.stepActive]}>
                <View style={[styles.stepNumber, styles.stepNumberActive]}>
                  <Text style={styles.stepNumberTextActive}>2</Text>
                </View>
                <View style={styles.stepCopy}>
                  <Text style={styles.stepTitle}>{t("server.stepAccount")}</Text>
                  <Text style={styles.stepBody}>{t("server.stepAccountBody")}</Text>
                </View>
              </View>
            </View>
            ) : null}
          </View>

          <View style={[styles.formPanel, tablet && styles.formPanelTablet]}>
            <View style={styles.progressRow}>
              <Text style={styles.progressText}>{t("auth.stepProgress")}</Text>
              <View style={styles.progressTrack}>
                <View style={styles.progressValue} />
              </View>
            </View>

            <View style={styles.companyCard}>
              <View style={styles.companyIcon}>
                <Icon name="business" size={21} color={fieldTheme.color.primary} />
              </View>
              <View style={styles.companyCopy}>
                <Text style={styles.companyCaption}>{t("auth.selectedCompany")}</Text>
                <Text style={styles.companyName} numberOfLines={1}>{companyName || serverDomain}</Text>
                <Text style={styles.companyDomain} numberOfLines={1}>{serverDomain}</Text>
              </View>
              <Pressable
                testID="switch-tenant"
                accessibilityRole="button"
                accessibilityLabel={t("auth.changeCompany")}
                onPress={onSwitchServer}
                style={({ pressed }) => [styles.changeButton, pressed && styles.pressed]}
              >
                <Icon name="swap-horizontal" size={18} color={fieldTheme.color.primary} />
                <Text style={styles.changeText}>{t("common.change")}</Text>
              </Pressable>
            </View>

            {resetting ? (
              <LoginCodeFlow purpose="reset" initialPhone={codePhone} onCancel={() => setResetting(false)} />
            ) : (
              <>
              <Text style={styles.formTitle}>{t("auth.signInTitle")}</Text>

              {revokedReason === REVOKED_REASON && (
                <View style={styles.revokedBanner} accessibilityLiveRegion="polite" testID="login-revoked">
                  <Icon name="lock-closed" size={21} color={fieldTheme.color.danger} />
                  <View style={styles.errorCopy}>
                    <Text style={styles.errorTitle}>{t("auth.accessRevokedTitle")}</Text>
                    <Text style={styles.errorText}>{t("auth.accessRevokedBody")}</Text>
                  </View>
                </View>
              )}

              <View style={styles.tabs} accessibilityRole="tablist">
                {(["signin", "first"] as const).map((key) => (
                  <Pressable
                    key={key}
                    testID={`login-tab-${key}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: tab === key }}
                    onPress={() => openTab(key)}
                    disabled={loading}
                    style={[styles.tab, tab === key && styles.tabOn]}
                  >
                    <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{t(key === "signin" ? "auth.tabSignIn" : "auth.tabFirst")}</Text>
                  </Pressable>
                ))}
              </View>

              {tab === "first" ? (
                <LoginCodeFlow purpose="first" initialPhone={codePhone} onCancel={() => openTab("signin")} />
              ) : (
              <>
              <View style={styles.methods} accessibilityRole="radiogroup">
                {(["phone", "email"] as const).map((key) => (
                  <Pressable
                    key={key}
                    testID={`login-method-${key}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: method === key }}
                    onPress={() => openMethod(key)}
                    disabled={loading}
                    style={({ pressed }) => [styles.method, method === key && styles.methodOn, pressed && styles.pressed]}
                  >
                    <Icon
                      name={key === "phone" ? "call-outline" : "mail-outline"}
                      size={18}
                      color={method === key ? fieldTheme.color.primary : fieldTheme.color.inkMuted}
                    />
                    <Text style={[styles.methodText, method === key && styles.methodTextOn]}>{t(key === "phone" ? "auth.methodPhone" : "auth.methodEmail")}</Text>
                  </Pressable>
                ))}
              </View>

              {/* The chosen way names the field: no second label over it (the button stays above the fold). */}
              {method === "phone" ? (
              <>
              <PhoneNumberField
                fieldId="login-phone"
                label={t("auth.phoneLabel")}
                value={phone}
                onChange={(next) => {
                  setPhone(next)
                  setPhoneProblem(null)
                  if (error) setError(null)
                  if (revokedReason) clearRevokedReason()
                }}
                invalid={Boolean(error) && !isPhoneComplete(phone)}
                problem={phoneProblem}
                editable={!loading}
                autoFocus
                returnKeyType="next"
              />
              </>
              ) : (
              <>
              <View style={[styles.inputWrap, error && !email.trim() && styles.inputWrapError]}>
                <Icon name="mail-outline" size={21} color={fieldTheme.color.inkMuted} />
                <TextInput
                  testID="login-email"
                  style={styles.input}
                  value={email}
                  onChangeText={(value) => {
                    setEmail(value)
                    if (error) setError(null)
                    if (revokedReason) clearRevokedReason()
                  }}
                  placeholder={t("auth.emailPlaceholder")}
                  placeholderTextColor="#81928B"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoCorrect={false}
                  autoComplete="username"
                  autoFocus
                  returnKeyType="next"
                  editable={!loading}
                  accessibilityLabel={t("auth.email")}
                />
              </View>

              </>
              )}

              <Text style={styles.label}>{t("auth.password")}</Text>
              <View style={[styles.inputWrap, error && !password && styles.inputWrapError]}>
                <Icon name="key-outline" size={21} color={fieldTheme.color.inkMuted} />
                <TextInput
                  testID="login-password"
                  style={styles.input}
                  value={password}
                  onChangeText={(value) => {
                    setPassword(value)
                    if (error) setError(null)
                    if (revokedReason) clearRevokedReason()
                  }}
                  placeholder={t("auth.passwordPlaceholder")}
                  placeholderTextColor="#81928B"
                  secureTextEntry={!showPassword}
                  autoComplete="current-password"
                  returnKeyType="go"
                  editable={!loading}
                  onSubmitEditing={() => { handleLogin().catch(() => {}) }}
                  accessibilityLabel={t("auth.password")}
                />
                <Pressable
                  testID="toggle-password"
                  accessibilityRole="button"
                  accessibilityLabel={t(showPassword ? "auth.hidePassword" : "auth.showPassword")}
                  accessibilityState={{ expanded: showPassword }}
                  onPress={() => setShowPassword((current) => !current)}
                  style={({ pressed }) => [styles.eyeButton, pressed && styles.pressed]}
                >
                  <Icon
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={23}
                    color={fieldTheme.color.inkMuted}
                  />
                </Pressable>
              </View>

              <Pressable
                testID="login-forgot"
                accessibilityRole="button"
                accessibilityLabel={t("auth.forgotPassword")}
                onPress={() => { clearRevokedReason(); setError(null); setResetting(true) }}
                disabled={loading}
                style={({ pressed }) => [styles.forgot, pressed && styles.pressed]}
              >
                <Icon name="logo-whatsapp" size={18} color={fieldTheme.color.primary} />
                <Text style={styles.forgotText}>{t("auth.forgotPassword")}</Text>
              </Pressable>

              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: rememberMe }}
                accessibilityLabel={t("auth.rememberMe")}
                onPress={() => setRememberMe((current) => !current)}
                style={({ pressed }) => [styles.rememberRow, pressed && styles.pressed]}
              >
                <View style={[styles.checkbox, rememberMe && styles.checkboxChecked]}>
                  {rememberMe && <Icon name="checkmark" size={17} color={fieldTheme.color.onColor} />}
                </View>
                <View style={styles.rememberCopy}>
                  <Text style={styles.rememberText}>{t("auth.rememberMe")}</Text>
                  <Text style={styles.rememberHint}>{t("auth.rememberHint")}</Text>
                </View>
              </Pressable>

              {error && (
                <View style={styles.errorBox} accessibilityLiveRegion="polite">
                  <Icon name="alert-circle" size={21} color={fieldTheme.color.danger} />
                  <View style={styles.errorCopy}>
                    <Text style={styles.errorTitle}>{t("auth.loginFailedTitle")}</Text>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                </View>
              )}

              <Pressable
                testID="login-submit"
                accessibilityRole="button"
                accessibilityLabel={t("auth.signIn")}
                accessibilityState={{ disabled: loading }}
                onPress={() => { handleLogin().catch(() => {}) }}
                disabled={loading}
                style={({ pressed }) => [
                  styles.primaryButton,
                  loading && styles.disabled,
                  pressed && !loading && styles.primaryPressed,
                ]}
              >
                {loading ? (
                  <>
                    <ActivityIndicator color={fieldTheme.color.onColor} />
                    <Text style={styles.primaryText}>{t("auth.signingIn")}</Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.primaryText}>{t("auth.signIn")}</Text>
                    <Icon name="arrow-forward" size={21} color={fieldTheme.color.onColor} />
                  </>
                )}
              </Pressable>

              <Text style={styles.helpText}>{t("auth.loginHelp")}</Text>
              </>
              )}
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: fieldTheme.space.lg,
    paddingVertical: fieldTheme.space.xl,
  },
  shell: {
    width: "100%",
    maxWidth: 1040,
    alignSelf: "center",
    backgroundColor: fieldTheme.color.surface,
    borderRadius: fieldTheme.radius.lg,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    overflow: "hidden",
  },
  shellTablet: { flexDirection: "row", minHeight: 670 },
  intro: { padding: fieldTheme.space.lg, backgroundColor: fieldTheme.color.primaryStrong },
  introTablet: { width: "39%", padding: fieldTheme.space.xxl, justifyContent: "center" },
  brandMarkTablet: { width: 58, height: 58, borderRadius: 18, marginBottom: fieldTheme.space.md },
  brandRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md },
  brandRowTablet: { flexDirection: "column", alignItems: "flex-start", gap: 0 },
  brandMark: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: fieldTheme.color.primary,
  },
  brand: { color: fieldTheme.color.onColor, fontSize: 17, fontWeight: "800", letterSpacing: 0.2 },
  introTitle: { color: fieldTheme.color.onColor, fontSize: 30, lineHeight: 36, fontWeight: "900", marginTop: fieldTheme.space.xl },
  introBody: { color: "#D8E9E2", fontSize: 16, lineHeight: 23, marginTop: fieldTheme.space.sm },
  steps: { gap: fieldTheme.space.md, marginTop: fieldTheme.space.xl },
  step: { flexDirection: "row", alignItems: "flex-start", opacity: 0.8 },
  stepActive: { opacity: 1 },
  stepNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#7E9F94",
  },
  stepNumberDone: { backgroundColor: fieldTheme.color.onColor, borderColor: fieldTheme.color.onColor },
  stepNumberActive: { backgroundColor: fieldTheme.color.coralFill, borderColor: fieldTheme.color.coralFill },
  stepNumberTextActive: { color: fieldTheme.color.onColor, fontWeight: "900" },
  stepCopy: { flex: 1, marginLeft: fieldTheme.space.md },
  stepTitle: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "800" },
  stepTitleMuted: { color: "#D8E9E2", fontSize: 15, fontWeight: "700" },
  stepBody: { color: "#BAD0C7", fontSize: 13, lineHeight: 18, marginTop: 2 },
  formPanel: { padding: fieldTheme.space.xl },
  formPanelTablet: { flex: 1, padding: 40, justifyContent: "center" },
  progressRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, marginBottom: fieldTheme.space.lg },
  progressText: { color: fieldTheme.color.primary, fontSize: 13, fontWeight: "800" },
  progressTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: fieldTheme.color.surfaceStrong, overflow: "hidden" },
  progressValue: { width: "100%", height: "100%", backgroundColor: fieldTheme.color.primary, borderRadius: 3 },
  companyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: fieldTheme.space.md,
    backgroundColor: fieldTheme.color.primarySoft,
    borderRadius: fieldTheme.radius.md,
    padding: fieldTheme.space.md,
    marginBottom: fieldTheme.space.lg,
  },
  companyIcon: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: fieldTheme.color.surface },
  companyCopy: { flex: 1 },
  companyCaption: { color: fieldTheme.color.inkMuted, fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
  companyName: { color: fieldTheme.color.ink, fontSize: 15, fontWeight: "900", marginTop: 1 },
  companyDomain: { color: fieldTheme.color.inkMuted, fontSize: 12, marginTop: 1 },
  changeButton: {
    minHeight: LAYOUT_TOUCH_TARGETS.compact,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: fieldTheme.space.sm,
    borderRadius: fieldTheme.radius.sm,
  },
  changeText: { color: fieldTheme.color.primary, fontSize: 13, fontWeight: "900" },
  formTitle: { color: fieldTheme.color.ink, fontSize: 27, lineHeight: 33, fontWeight: "900" },
  label: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "800", marginTop: fieldTheme.space.md, marginBottom: fieldTheme.space.sm },
  inputWrap: {
    minHeight: 56,
    borderWidth: 1.5,
    borderColor: fieldTheme.color.border,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.surface,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: fieldTheme.space.lg,
  },
  inputWrapError: { borderColor: fieldTheme.color.danger },
  input: { flex: 1, minHeight: 54, paddingHorizontal: fieldTheme.space.md, color: fieldTheme.color.ink, fontSize: 16 },
  eyeButton: { minWidth: LAYOUT_TOUCH_TARGETS.compact, minHeight: LAYOUT_TOUCH_TARGETS.compact, alignItems: "center", justifyContent: "center" },
  rememberRow: { minHeight: 54, flexDirection: "row", alignItems: "center", marginTop: fieldTheme.space.md },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: fieldTheme.color.border,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: { backgroundColor: fieldTheme.color.primary, borderColor: fieldTheme.color.primary },
  rememberCopy: { flex: 1, marginLeft: fieldTheme.space.md },
  rememberText: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "800" },
  rememberHint: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16, marginTop: 1 },
  revokedBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.sm,
    backgroundColor: fieldTheme.color.dangerSoft,
    borderRadius: fieldTheme.radius.md,
    padding: fieldTheme.space.md,
    marginBottom: fieldTheme.space.md,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: fieldTheme.space.sm,
    backgroundColor: fieldTheme.color.dangerSoft,
    borderRadius: fieldTheme.radius.md,
    padding: fieldTheme.space.md,
    marginTop: fieldTheme.space.md,
  },
  errorCopy: { flex: 1 },
  errorTitle: { color: fieldTheme.color.danger, fontSize: 14, fontWeight: "900" },
  errorText: { color: fieldTheme.color.onDangerSoft, fontSize: 13, lineHeight: 18, marginTop: 2 },
  primaryButton: {
    minHeight: 56,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.coralFill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: fieldTheme.space.sm,
    marginTop: fieldTheme.space.lg,
    paddingHorizontal: fieldTheme.space.lg,
  },
  primaryPressed: { backgroundColor: "#842F1E", transform: [{ scale: 0.99 }] },
  primaryText: { color: fieldTheme.color.onColor, fontSize: 16, fontWeight: "900" },
  disabled: { opacity: 0.65 },
  tabs: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    borderRadius: fieldTheme.radius.md,
    backgroundColor: fieldTheme.color.surfaceStrong,
    marginTop: fieldTheme.space.md,
    marginBottom: fieldTheme.space.md,
  },
  tab: { flex: 1, minHeight: LAYOUT_TOUCH_TARGETS.compact, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: fieldTheme.space.sm },
  tabOn: { backgroundColor: fieldTheme.color.surface, shadowColor: fieldTheme.color.ink, shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  tabText: { color: fieldTheme.color.inkMuted, fontSize: 15, fontWeight: "800" },
  tabTextOn: { color: fieldTheme.color.ink },
  methods: { flexDirection: "row", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.xs, marginBottom: fieldTheme.space.md },
  method: {
    flex: 1,
    minHeight: LAYOUT_TOUCH_TARGETS.compact,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1.5,
    borderColor: fieldTheme.color.border,
    paddingHorizontal: fieldTheme.space.sm,
  },
  methodOn: { borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.primarySoft },
  methodText: { color: fieldTheme.color.inkMuted, fontSize: 15, fontWeight: "800" },
  methodTextOn: { color: fieldTheme.color.primary },
  forgot: { minHeight: LAYOUT_TOUCH_TARGETS.compact, flexDirection: "row", alignItems: "center", alignSelf: "flex-end", gap: 6, marginTop: 4 },
  forgotText: { color: fieldTheme.color.primary, fontSize: 14, fontWeight: "800" },
  helpText: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, textAlign: "center", marginTop: fieldTheme.space.md },
  pressed: { opacity: 0.72 },
}))
