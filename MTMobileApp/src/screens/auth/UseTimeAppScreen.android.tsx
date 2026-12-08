import { TimeText as Text } from "../../attendance/ui/TimeText"
import React from "react"
import { Linking, Pressable, StatusBar, StyleSheet, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useAuthStore } from "../../store/auth"
import { TIME_APP_STORE_URL } from "../../services/time-app-update-policy"
import { fieldTheme, themed } from "../../theme/fieldTheme"

/**
 * Route Field is for the field: routes, visits, the team (owner, 2026-12-08:
 * «он так и должен работать»). An office employee who signs in here used to
 * get LeadDrive Time's screens inside Route Field — the same app twice. Now
 * the app says where his workday lives and opens it.
 */
export default function UseTimeAppScreen() {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const logout = useAuthStore((state) => state.logout)

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, fieldTheme.space.xl) }]}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.card}>
        <View style={styles.icon}>
          <Icon name="time-outline" size={30} color={fieldTheme.color.primaryStrong} />
        </View>
        <Text style={styles.title}>{t("useTimeApp.title")}</Text>
        <Text style={styles.body}>{t("useTimeApp.body")}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("useTimeApp.open")}
          onPress={() => { Linking.openURL(TIME_APP_STORE_URL).catch(() => {}) }}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>{t("useTimeApp.open")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("routeFieldAccess.signOut")}
          onPress={() => logout().catch(() => {})}
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryButtonText}>{t("routeFieldAccess.signOut")}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: fieldTheme.space.xl,
    backgroundColor: fieldTheme.color.canvas,
  },
  card: {
    width: "100%",
    maxWidth: 520,
    alignItems: "center",
    gap: fieldTheme.space.md,
    padding: fieldTheme.space.xxl,
    borderRadius: fieldTheme.radius.lg,
    borderWidth: 1,
    borderColor: fieldTheme.color.border,
    backgroundColor: fieldTheme.color.surface,
  },
  icon: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: fieldTheme.radius.pill,
    backgroundColor: fieldTheme.color.primarySoft,
  },
  title: {
    color: fieldTheme.color.ink,
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
  },
  body: {
    color: fieldTheme.color.inkMuted,
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
  },
  button: {
    minHeight: 48,
    marginTop: fieldTheme.space.sm,
    justifyContent: "center",
    paddingHorizontal: fieldTheme.space.xl,
    borderRadius: fieldTheme.radius.pill,
    backgroundColor: fieldTheme.color.primaryStrong,
  },
  buttonText: {
    color: fieldTheme.color.onColor,
    fontSize: 14,
    fontWeight: "800",
  },
  secondaryButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: fieldTheme.space.lg,
    borderRadius: fieldTheme.radius.pill,
  },
  secondaryButtonText: {
    color: fieldTheme.color.primaryStrong,
    fontSize: 14,
    fontWeight: "800",
  },
  pressed: { opacity: 0.8 },
}))
