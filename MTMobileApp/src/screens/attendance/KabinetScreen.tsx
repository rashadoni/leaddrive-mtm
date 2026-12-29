import { TimeText as Text } from "../../attendance/ui/TimeText"
import { TimeHeader, timeColor, timeStyles } from "../../attendance/ui/TimeUI"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useTranslation } from "react-i18next"
import { useNavigation, type NavigationProp } from "@react-navigation/native"
import type { KabinetParamList } from "../../navigation/attendance-routes"
import { useAuthStore } from "../../store/auth"
import { useBootstrapStore } from "../../store/bootstrap"
import { hasOfficeAttendanceAccess } from "../../services/attendance-access"
import { officeAttendanceScope } from "../../services/attendance-session-guard"
import { attendanceAccessDenied } from "../../services/attendance-requests"
import { kabinetWall, readKabinetPanel, type KabinetPanel, type KabinetTile, type KabinetWords } from "../../services/kabinet"
import { forgetKabinetFiles } from "../../services/kabinet-files"
import { monthTitle } from "../../services/kabinet-papers"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { useAutoRefresh } from "../../hooks/useAutoRefresh"
import { useHeaderTop, useTabBarPadding } from "../../hooks/useTabBarHeight"
import { themed } from "../../theme/fieldTheme"

/** A value named `date` is a day key (`2027-01-11`), one named `month` a month key: both are read out in the app's language. */
export function useKabinetWords() {
  const { t, i18n } = useTranslation()
  const day = useCallback((value: string) => formatLocalizedDate(`${value}T12:00:00.000Z`, i18n.language, { day: "numeric", month: "long", timeZone: "UTC" }), [i18n.language])
  /** A birthday, a document's last day, the day a contract was signed: without its year such a date says nothing. */
  const fullDay = useCallback((value: string) => formatLocalizedDate(`${value}T12:00:00.000Z`, i18n.language, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), [i18n.language])
  const say = useCallback((words: KabinetWords) => {
    const values = Object.fromEntries(Object.entries(words.values ?? {}).map(([name, value]) => [name, typeof value !== "string" ? value : name === "date" ? day(value) : name === "month" ? monthTitle(value, i18n.language) : value]))
    return String(t(words.key, values))
  }, [t, day, i18n.language])
  return { t, say, day, fullDay, language: i18n.language }
}

/**
 * «Kabinetim» — Time's first screen (the approved mockup's «Ana ekran»): the same blocks the employee sees on a
 * computer at /kabinet. A tile shows its live figure; tapping it opens the section, or Time's own tab for the day and
 * for requests.
 */
export default function KabinetScreen() {
  const { t, say } = useKabinetWords(), top = useHeaderTop(), bottom = useTabBarPadding()
  const navigation = useNavigation<NavigationProp<KabinetParamList>>()
  const agent = useAuthStore(state => state.agent), bootstrap = useBootstrapStore(state => state.data)
  const allowed = hasOfficeAttendanceAccess(bootstrap, agent)
  const requestsAllowed = bootstrap?.policies.agentPermissions?.attendanceRequests === true
  const [panel, setPanel] = useState<KabinetPanel | null>(null), [loading, setLoading] = useState(false)
  const [error, setError] = useState(false), [denied, setDenied] = useState(false)
  const epoch = useRef(0), mounted = useRef(true)
  const load = useCallback(async (quiet = false) => {
    if (!allowed) return
    const ticket = ++epoch.current
    if (!quiet) setLoading(true)
    try {
      const next = await readKabinetPanel(officeAttendanceScope())
      if (ticket === epoch.current && mounted.current) { setPanel(next); setError(false); setDenied(false) }
    } catch (failure) {
      if (ticket === epoch.current && mounted.current) { if (attendanceAccessDenied(failure)) setDenied(true); else setError(true) }
    } finally { if (ticket === epoch.current && mounted.current) setLoading(false) }
  }, [allowed])
  useEffect(() => { mounted.current = true; epoch.current += 1; setPanel(null); setDenied(false); return () => { mounted.current = false; epoch.current += 1 } }, [allowed, agent?.id, agent?.organizationId])
  useAutoRefresh(() => { void load(panel !== null) })
  // A payslip opened by the person before does not stay for the next one (services/kabinet-files.ts).
  useEffect(() => { void forgetKabinetFiles(); return () => { void forgetKabinetFiles() } }, [agent?.id, agent?.organizationId])

  const open = (tile: KabinetTile) => {
    if ("tab" in tile.go) navigation.navigate(tile.go.tab)
    else navigation.navigate("KabinetSection", { section: tile.go.section })
  }
  const blocks = panel ? kabinetWall(panel, { requestsAllowed }) : []
  return <View style={timeStyles.screen}>
    <LightScreenStatusBar />
    <View style={[styles.header, { paddingTop: top }]}>
      <TimeHeader title={t("kabinet.pageTitle")} subtitle={panel ? `${panel.company.name}` : undefined} />
    </View>
    <ScrollView testID="kabinet-wall" contentContainerStyle={[timeStyles.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
      {!allowed || denied ? <Text testID="kabinet-unavailable" style={timeStyles.body}>{t("kabinet.errors.KABINET_NOT_FOR_YOU")}</Text> : <>
        {loading && !panel && <ActivityIndicator color={timeColor.accent} />}
        {error && !panel && <View style={styles.problem}>
          <Text accessibilityRole="alert" style={styles.error}>{t("kabinet.loadFailed")}</Text>
          <Pressable testID="kabinet-retry" accessibilityRole="button" onPress={() => void load()} style={timeStyles.action}><Text style={timeStyles.actionText}>{t("kabinet.retry")}</Text></Pressable>
        </View>}
        {panel && <Text testID="kabinet-hello" style={styles.hello}>{t("kabinet.hello", { name: panel.person.name.split(/\s+/)[0] })}</Text>}
        {blocks.map(block => <View key={block.id} testID={`kabinet-block-${block.id}`} style={styles.block}>
          <Text accessibilityRole="header" style={styles.blockTitle}>{say(block.title)}</Text>
          {block.tiles.map(tile => <Pressable key={tile.id} testID={`kabinet-tile-${tile.id}`} accessibilityRole="button" accessibilityLabel={`${say(tile.title)}. ${say(tile.desc)}`}
            onPress={() => open(tile)} style={({ pressed }) => [styles.tile, tile.hot && styles.hot, pressed && styles.pressed]}>
            <View style={[styles.icon, tile.hot && styles.iconHot]}><Icon name={tile.icon} size={24} color={tile.hot ? timeColor.amber : timeColor.accent} /></View>
            <View style={styles.copy}>
              <Text style={styles.name}>{say(tile.title)}</Text>
              <Text testID={`kabinet-tile-${tile.id}-desc`} style={styles.desc} numberOfLines={2}>{say(tile.desc)}</Text>
            </View>
            {tile.action ? <View style={styles.go}><Text style={styles.goText}>{say(tile.action)}</Text></View>
              : <Icon name="chevron-forward" size={18} color={timeColor.muted} />}
          </Pressable>)}
        </View>)}
      </>}
    </ScrollView>
  </View>
}

const styles = themed(() => StyleSheet.create({
  header: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 20 },
  hello: { color: timeColor.ink, fontSize: 17, lineHeight: 24, fontWeight: "600" },
  problem: { gap: 12 },
  error: { color: timeColor.danger, fontSize: 15, lineHeight: 22 },
  block: { backgroundColor: timeColor.surface, borderRadius: 20, padding: 12, gap: 8, borderWidth: 1, borderColor: timeColor.line },
  blockTitle: { ...timeStyles.sectionTitle, fontSize: 17, lineHeight: 23, paddingHorizontal: 4, paddingTop: 2 },
  tile: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 16, backgroundColor: timeColor.canvas },
  hot: { backgroundColor: timeColor.amberSoft },
  pressed: { opacity: 0.85 },
  icon: { width: 44, height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: timeColor.soft },
  iconHot: { backgroundColor: timeColor.surface },
  copy: { flex: 1, gap: 2 },
  name: { color: timeColor.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  desc: { color: timeColor.muted, fontSize: 14, lineHeight: 19 },
  go: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: timeColor.fill },
  goText: { color: timeColor.onFill, fontSize: 14, lineHeight: 19, fontWeight: "700" },
}))
