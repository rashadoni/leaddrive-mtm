import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import { api } from "../../services/api"
import { toRouteContactListItem, type RouteContactListItem } from "../../services/route-contact-list"
import {
  DOCTOR_REQUEST_COPY,
  doctorRequestLanguage,
  doctorRequestTone,
  toDoctorCreateRequestItem,
  visibleDoctorRequests,
  type DoctorCreateRequestItem,
} from "../../services/doctor-create-requests"
import { useTabBarPadding } from "../../hooks/useTabBarHeight"
import { fieldTheme, themed, useFieldColorScheme } from "../../theme/fieldTheme"
import { isTabletWidth, LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"
import { upperInitial } from "../../lib/upper"
import { contactClassColors } from "../../lib/contact-classes"
import { agentMay } from "../../lib/agent-permissions"
import { useBootstrapStore } from "../../store/bootstrap"

type Language = "ru" | "az" | "en"
type ContactTypeFilter = "ALL" | "DOCTOR" | "PHARMACIST" | "OTHER"

const COPY = {
  ru: {
    scope: "Показаны только активные контакты и места работы, доступные для вашего маршрута.",
    loading: "Загружаем доступные контакты…",
    empty: "Доступных контактов пока нет.",
    emptySearch: "По этому запросу ничего не найдено.",
    error: "Не удалось загрузить контакты.",
    addDoctor: "Добавить врача",
    filterLabel: "Категория клиента",
    all: "Все",
  },
  az: {
    scope: "Yalnız marşrutunuz üçün əlçatan aktiv kontaktlar və iş yerləri göstərilir.",
    loading: "Əlçatan kontaktlar yüklənir…",
    empty: "Hələ əlçatan kontakt yoxdur.",
    emptySearch: "Bu sorğu üzrə nəticə tapılmadı.",
    error: "Kontaktları yükləmək alınmadı.",
    addDoctor: "Həkim əlavə et",
    filterLabel: "Müştəri kateqoriyası",
    all: "Hamısı",
  },
  en: {
    scope: "Only active contacts and workplaces available to your route are shown.",
    loading: "Loading available contacts…",
    empty: "There are no available contacts yet.",
    emptySearch: "No contacts match this search.",
    error: "We could not load contacts.",
    addDoctor: "Add doctor",
    filterLabel: "Client category",
    all: "All",
  },
} as const

const REQUEST_TONE = themed(() => ({
  waiting: { color: fieldTheme.color.inkMuted, background: fieldTheme.color.surfaceStrong },
  attention: { color: fieldTheme.color.amber, background: fieldTheme.color.amberSoft },
  done: { color: fieldTheme.color.success, background: fieldTheme.color.successSoft },
  refused: { color: fieldTheme.color.danger, background: fieldTheme.color.dangerSoft },
} as const))

const TYPE_KEY: Record<string, string> = {
  DOCTOR: "contacts.typeDoctor",
  PHARMACIST: "contacts.typePharmacist",
  OTHER: "contacts.typeOther",
}

function languageFor(value: string): Language {
  if (value.toLowerCase().startsWith("az")) return "az"
  if (value.toLowerCase().startsWith("en")) return "en"
  return "ru"
}

function mergeUnique(current: RouteContactListItem[], next: RouteContactListItem[]) {
  const byId = new Map(current.map((item) => [item.id, item]))
  for (const item of next) byId.set(item.id, item)
  return [...byId.values()]
}

/**
 * Route Field catalog: v2-only, read/search only, and server-scoped to this AGENT.
 *
 * `header` is the customer base's header on a short window (a phone on its
 * side): it and the search become the list's first rows so they scroll away.
 * They are elements, not components, so the search keeps focus while typing.
 */
export default function RouteContactsList({ header }: { header?: React.ReactNode }) {
  const colorScheme = useFieldColorScheme()
  const { t, i18n } = useTranslation()
  const copy = COPY[languageFor(i18n.language)]
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const { width } = useWindowDimensions()
  const tablet = isTabletWidth(width)
  const tabBarPadding = useTabBarPadding()
  // The organization can switch the request for a new client off. Then there
  // is no button; requests already sent stay listed with their outcome.
  const canRequestDoctor = useBootstrapStore((state) => agentMay(state.data?.policies, "contactCreateRequest"))
  const [rows, setRows] = useState<RouteContactListItem[]>([])
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState<ContactTypeFilter>("ALL")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [nextPage, setNextPage] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [requests, setRequests] = useState<DoctorCreateRequestItem[]>([])
  const requestId = useRef(0)
  const requestsTicket = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350)
    return () => clearTimeout(timer)
  }, [search])

  const loadRows = useCallback(async (term: string, page: string | null = null, append = false) => {
    const currentRequest = ++requestId.current
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    if (append) setLoadingMore(true)
    else {
      setLoading(true)
      setRows([])
      setNextPage(null)
    }

    try {
      const response = await api.getRouteContacts({
        search: term || undefined,
        page: page || undefined,
        limit: 25,
        type: typeFilter === "ALL" ? undefined : typeFilter,
      }, controller.signal)
      if (currentRequest !== requestId.current) return
      if (!response?.success) throw new Error("ROUTE_CONTACTS_REQUEST_FAILED")
      const rawRows: unknown[] = Array.isArray(response?.data?.contacts) ? response.data.contacts : []
      const nextRows = rawRows.map(toRouteContactListItem).filter((item) => Boolean(item.id))
      setRows((current) => append ? mergeUnique(current, nextRows) : nextRows)
      setNextPage(typeof response?.data?.nextPage === "string" ? response.data.nextPage : null)
      setLoadError(false)
    } catch (error: any) {
      if (currentRequest !== requestId.current || error?.name === "AbortError") return
      if (error?.message === "SESSION_EXPIRED") return
      if (!append) {
        setRows([])
        setNextPage(null)
      }
      setLoadError(true)
    } finally {
      if (currentRequest === requestId.current) {
        controllerRef.current = null
        setLoading(false)
        setLoadingMore(false)
        setRefreshing(false)
      }
    }
  }, [typeFilter])

  /**
   * The agent's own requests, read beside the list itself. A failure here is
   * silent on purpose: not knowing the status of a request must never stop
   * the screen that shows the clients.
   */
  const loadRequests = useCallback(async () => {
    // Latest read wins. On a weak line the read sent when the tab came into
    // view can answer after the one a pull sent later — and put «Menecer
    // gözləyir» back over the manager's approval (2026-10-17).
    const ticket = ++requestsTicket.current
    try {
      const response = await api.getDoctorCreateRequests(20)
      if (ticket !== requestsTicket.current) return
      const raw: unknown[] = Array.isArray(response?.data?.requests) ? response.data.requests : []
      const mapped = raw
        .map(toDoctorCreateRequestItem)
        .filter((item): item is DoctorCreateRequestItem => item !== null)
      setRequests(mapped)
    } catch {
      if (ticket === requestsTicket.current) setRequests([])
    }
  }, [])

  useEffect(() => {
    void loadRows(debouncedSearch)
  }, [debouncedSearch, loadRows])

  useEffect(() => {
    void loadRequests()
  }, [loadRequests])

  /**
   * The screen keeps its rows while the agent is elsewhere in the app, so a
   * client unassigned in the office stayed in this list until the app
   * rebuilt the screen — pulling to refresh on Today did not touch it. The
   * same visit brings back the status of the agent's own requests: a manager
   * approving a doctor while the agent walks to the next clinic is news worth
   * having on return. The first mount is already covered above, so a fresh
   * open does not fetch twice.
   */
  const focusedOnce = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true
        return
      }
      void loadRequests()
      void loadRows(debouncedSearch)
    }, [debouncedSearch, loadRequests, loadRows]),
  )

  useEffect(() => () => {
    requestId.current += 1
    controllerRef.current?.abort()
  }, [])

  const refresh = () => {
    setRefreshing(true)
    void Promise.all([loadRequests(), loadRows(debouncedSearch)])
  }

  const loadMore = () => {
    if (loading || loadingMore || !nextPage) return
    void loadRows(debouncedSearch, nextPage, true)
  }

  const requestCopy = DOCTOR_REQUEST_COPY[doctorRequestLanguage(i18n.language)]
  const shownRequests = visibleDoctorRequests(requests)

  const topArea = (
    <View style={styles.topArea}>
      <View style={styles.scopeNote} accessibilityLiveRegion="polite">
        <Icon name="shield-checkmark-outline" size={19} color={fieldTheme.color.primaryStrong} />
        <Text style={styles.scopeText}>{copy.scope}</Text>
      </View>
      {canRequestDoctor ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate("DoctorCreateRequest")}
          style={({ pressed }) => [styles.addDoctorButton, pressed && styles.pressed]}
        >
          <Icon name="person-add-outline" size={20} color={fieldTheme.color.onColor} />
          <Text style={styles.addDoctorText}>{copy.addDoctor}</Text>
        </Pressable>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}
        accessibilityRole="tablist"
        accessibilityLabel={copy.filterLabel}
      >
        {(["ALL", "DOCTOR", "PHARMACIST", "OTHER"] as ContactTypeFilter[]).map((value) => {
          const selected = typeFilter === value
          const label = value === "ALL" ? copy.all : t(TYPE_KEY[value])
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setTypeFilter(value)}
              style={({ pressed }) => [styles.filterChip, selected && styles.filterChipActive, pressed && styles.pressed]}
            >
              <Text style={[styles.filterText, selected && styles.filterTextActive]}>{label}</Text>
            </Pressable>
          )
        })}
      </ScrollView>
      <View style={styles.searchBox}>
        <Icon name="search" size={21} color={fieldTheme.color.inkMuted} />
        <TextInput
          testID="route-contacts-search"
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t("contacts.searchPlaceholder")}
          placeholderTextColor={fieldTheme.color.inkMuted}
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={t("contacts.searchPlaceholder")}
        />
        {search ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("common.clear")} onPress={() => setSearch("")} style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
            <Icon name="close-circle" size={22} color={fieldTheme.color.inkMuted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  )

  /**
   * The agent's own requests scroll with the list, so pulling down on them
   * asks the server again. Pinned above the list they could not be pulled:
   * 2026-10-17, «Menecer gözləyir» stayed after the manager had approved, and
   * pulling on the card did nothing.
   */
  const requestsCard = shownRequests.length > 0 ? (
    <View style={[styles.requestsCard, styles.requestsInList]}>
      <Text style={styles.requestsTitle}>{requestCopy.title}</Text>
      {shownRequests.map((item) => {
        const tone = doctorRequestTone(item.status)
        const visual = REQUEST_TONE[tone]
        return (
          <View key={item.id} style={styles.requestRow}>
            <View style={[styles.requestDot, { backgroundColor: visual.color }]} />
            <View style={styles.requestCopy}>
              <Text style={styles.requestName} numberOfLines={1}>{item.displayName}</Text>
              <Text style={styles.requestMeta} numberOfLines={1}>
                {[item.clinicName, item.specialtyName].filter(Boolean).join(" · ")}
              </Text>
              {item.decisionComment ? (
                <Text style={styles.requestComment} numberOfLines={2}>{item.decisionComment}</Text>
              ) : null}
            </View>
            <View style={[styles.requestPill, { backgroundColor: visual.background }]}>
              <Text style={[styles.requestPillText, { color: visual.color }]} numberOfLines={2}>
                {requestCopy[item.status]}
              </Text>
            </View>
          </View>
        )
      })}
    </View>
  ) : null

  return (
    <View style={styles.root}>
      {header ? null : topArea}

      <FlatList
        // Rows are drawn again when the phone switches day and night.
        extraData={colorScheme}
        key={tablet ? "route-contacts-tablet" : "route-contacts-phone"}
        data={rows}
        numColumns={tablet ? 2 : 1}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: tabBarPadding }]}
        columnWrapperStyle={tablet ? styles.tabletRow : undefined}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header ? <><View style={styles.headerInList}>{header}{topArea}</View>{requestsCard}</> : requestsCard}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[fieldTheme.color.primary]} tintColor={fieldTheme.color.primary} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.35}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={fieldTheme.color.primary} style={styles.footerLoader} /> : null}
        ListEmptyComponent={
          <View style={styles.empty} accessibilityLiveRegion="polite">
            {loading ? <ActivityIndicator size="large" color={fieldTheme.color.primary} /> : <Icon name={loadError ? "cloud-offline-outline" : "people-outline"} size={34} color={loadError ? fieldTheme.color.amber : fieldTheme.color.primary} />}
            <Text style={styles.emptyTitle}>{loading ? copy.loading : loadError ? copy.error : debouncedSearch ? copy.emptySearch : copy.empty}</Text>
            {loadError ? (
              <Pressable accessibilityRole="button" onPress={refresh} style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}>
                <Icon name="refresh" size={18} color={fieldTheme.color.onColor} />
                <Text style={styles.retryText}>{t("common.retry")}</Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const category = contactClassColors(item.category)
          const typeLabel = item.type ? t(TYPE_KEY[item.type] ?? "contacts.typeOther") : t("contacts.typeOther")
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.name}. ${item.specialty || typeLabel}`}
              accessibilityHint={t("common.openDetails")}
              onPress={() => navigation.navigate("ContactDetail", { id: item.id, name: item.name })}
              style={({ pressed }) => [styles.card, tablet && styles.cardTablet, pressed && styles.pressed]}
            >
              <View style={styles.avatar}><Text style={styles.avatarText}>{upperInitial(item.name)}</Text></View>
              <View style={styles.cardContent}>
                <View style={styles.nameRow}>
                  <View style={styles.nameCopy}>
                    <Text style={styles.cardName} numberOfLines={2}>{item.name}</Text>
                    <Text style={styles.cardSub} numberOfLines={1}>{item.specialty || typeLabel}</Text>
                    {item.waiting ? (
                      <View style={styles.waitingRow} testID={`route-contact-waiting-${item.id}`}>
                        <View style={styles.waitingDot} />
                        <Text style={styles.waitingText}>{t("contacts.waiting")}</Text>
                      </View>
                    ) : null}
                  </View>
                  {item.category ? <View style={[styles.categoryBadge, { backgroundColor: category.soft }]}><Text style={[styles.categoryText, { color: category.strong }]}>{item.category}</Text></View> : null}
                </View>
                {item.workplace ? <View style={styles.detailRow}><Icon name="business-outline" size={16} color={fieldTheme.color.inkMuted} /><Text style={styles.detailText} numberOfLines={1}>{item.workplace}</Text></View> : null}
                {item.phone ? <View style={styles.detailRow}><Icon name="call-outline" size={16} color={fieldTheme.color.inkMuted} /><Text style={styles.detailText} numberOfLines={1}>{item.phone}</Text></View> : null}
                <View style={styles.cardFooter}><View style={styles.typeChip}><Text style={styles.typeText}>{typeLabel}</Text></View><Icon name="chevron-forward" size={20} color={fieldTheme.color.inkMuted} /></View>
              </View>
            </Pressable>
          )
        }}
      />
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  topArea: { width: "100%", maxWidth: 1100, alignSelf: "center", paddingHorizontal: fieldTheme.space.lg, paddingTop: fieldTheme.space.lg, gap: fieldTheme.space.md },
  requestsInList: { marginBottom: fieldTheme.space.md },
  waitingRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  waitingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: fieldTheme.color.amber },
  waitingText: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16, fontWeight: "800" },
  requestsCard: { borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.surface, paddingHorizontal: fieldTheme.space.md, paddingVertical: fieldTheme.space.sm, gap: fieldTheme.space.xs },
  requestsTitle: { color: fieldTheme.color.inkMuted, fontSize: 11, lineHeight: 15, fontWeight: "900", letterSpacing: 0.4 },
  requestRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, paddingVertical: fieldTheme.space.xs },
  requestDot: { width: 8, height: 8, borderRadius: 4 },
  requestCopy: { flex: 1, minWidth: 0 },
  requestName: { color: fieldTheme.color.ink, fontSize: 14, lineHeight: 19, fontWeight: "800" },
  requestMeta: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16 },
  requestComment: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16, fontStyle: "italic", marginTop: 2 },
  requestPill: { maxWidth: 132, borderRadius: fieldTheme.radius.pill, paddingHorizontal: fieldTheme.space.sm, paddingVertical: 3 },
  requestPillText: { fontSize: 11, lineHeight: 15, fontWeight: "900", textAlign: "center" },
  addDoctorButton: { minHeight: LAYOUT_TOUCH_TARGETS.expandedTablet, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: fieldTheme.space.sm, borderRadius: fieldTheme.radius.md, paddingHorizontal: fieldTheme.space.lg, backgroundColor: fieldTheme.color.primary },
  addDoctorText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "800" },
  filters: { gap: fieldTheme.space.sm, paddingRight: fieldTheme.space.lg },
  filterChip: { minHeight: LAYOUT_TOUCH_TARGETS.compact, justifyContent: "center", borderRadius: fieldTheme.radius.pill, paddingHorizontal: fieldTheme.space.lg, backgroundColor: fieldTheme.color.surface, borderWidth: 1, borderColor: fieldTheme.color.border },
  filterChipActive: { backgroundColor: fieldTheme.color.primaryStrong, borderColor: fieldTheme.color.primaryStrong },
  filterText: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "800" },
  filterTextActive: { color: fieldTheme.color.onColor },
  scopeNote: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.sm, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primarySoft },
  scopeText: { flex: 1, color: fieldTheme.color.ink, fontSize: 13, lineHeight: 19, fontWeight: "700" },
  searchBox: { minHeight: 54, flexDirection: "row", alignItems: "center", backgroundColor: fieldTheme.color.surface, borderRadius: fieldTheme.radius.md, paddingLeft: fieldTheme.space.lg, borderWidth: 1, borderColor: fieldTheme.color.border },
  searchInput: { flex: 1, minHeight: 52, fontSize: 15, color: fieldTheme.color.ink, paddingHorizontal: fieldTheme.space.md },
  clearButton: { minWidth: LAYOUT_TOUCH_TARGETS.compact, minHeight: LAYOUT_TOUCH_TARGETS.compact, alignItems: "center", justifyContent: "center" },
  listContent: { width: "100%", maxWidth: 1100, alignSelf: "center", paddingHorizontal: fieldTheme.space.lg, paddingTop: fieldTheme.space.md, flexGrow: 1 },
  // Header and search inside listContent: full bleed over its padding, and the
  // top padding it cancels comes back under the search.
  headerInList: { marginHorizontal: -fieldTheme.space.lg, marginTop: -fieldTheme.space.md, marginBottom: fieldTheme.space.md },
  tabletRow: { gap: fieldTheme.space.md },
  card: { minHeight: 132, flexDirection: "row", gap: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface, borderRadius: fieldTheme.radius.md, padding: fieldTheme.space.lg, marginBottom: fieldTheme.space.md, borderWidth: 1, borderColor: fieldTheme.color.border },
  cardTablet: { flex: 1 },
  avatar: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: fieldTheme.color.primarySoft },
  avatarText: { color: fieldTheme.color.primaryStrong, fontSize: 19, fontWeight: "900" },
  cardContent: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.sm },
  nameCopy: { flex: 1 },
  cardName: { fontSize: 16, lineHeight: 21, fontWeight: "900", color: fieldTheme.color.ink },
  cardSub: { fontSize: 13, color: fieldTheme.color.inkMuted, marginTop: 2 },
  categoryBadge: { borderRadius: 9, minWidth: 30, paddingHorizontal: 9, paddingVertical: 5, alignItems: "center" },
  categoryText: { fontSize: 12, fontWeight: "900" },
  detailRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.sm },
  detailText: { flex: 1, color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },
  cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: fieldTheme.space.md },
  typeChip: { backgroundColor: fieldTheme.color.surfaceStrong, borderRadius: fieldTheme.radius.pill, paddingHorizontal: fieldTheme.space.sm, paddingVertical: 4 },
  typeText: { color: fieldTheme.color.inkMuted, fontSize: 11, fontWeight: "800" },
  empty: { flexGrow: 1, minHeight: 280, alignItems: "center", justifyContent: "center", gap: fieldTheme.space.md, paddingHorizontal: fieldTheme.space.xl },
  emptyTitle: { color: fieldTheme.color.ink, fontSize: 17, lineHeight: 23, fontWeight: "900", textAlign: "center" },
  retryButton: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, minHeight: 44, paddingHorizontal: fieldTheme.space.lg, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary },
  retryText: { color: fieldTheme.color.onColor, fontWeight: "900" },
  footerLoader: { marginVertical: fieldTheme.space.lg },
  pressed: { opacity: 0.72 },
}))
