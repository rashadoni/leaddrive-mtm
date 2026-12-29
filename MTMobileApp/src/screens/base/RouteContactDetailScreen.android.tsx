import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from "@react-navigation/native"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import type { RootStackParamList } from "../../navigation/AppNavigatorAndroidV2"
import { api } from "../../services/api"
import { toRouteContactDetail, type RouteContactDetail } from "../../services/route-contact-detail"
import {
  canProposeRouteContactChange,
  canProposeWorkplaceMove,
  routeContactChangeTone,
  toRouteContactChangeOffer,
  type RouteContactChangeOffer,
  type RouteContactChangeTone,
} from "../../services/route-contact-change"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import { isExpandedTabletWidth, LAYOUT_TOUCH_TARGETS } from "../../theme/layoutBreakpoints"

type Language = "ru" | "az" | "en"
type DetailRow = { icon: string; label: string; value: string | undefined }

/** The agent's last change request: waiting, approved or declined. */
const REQUEST_TONE: Record<RouteContactChangeTone, { color: string; title: "requestPending" | "requestApproved" | "requestDeclined" }> = themed(() => ({
  pending: { color: fieldTheme.color.amber, title: "requestPending" },
  approved: { color: fieldTheme.color.success, title: "requestApproved" },
  declined: { color: fieldTheme.color.danger, title: "requestDeclined" },
}))

const COPY = {
  ru: {
    back: "Назад",
    eyebrow: "Контакт маршрута",
    loading: "Открываем контакт",
    loadingBody: "Загружаем только данные для работы с маршрутом.",
    error: "Не удалось открыть контакт",
    errorBody: "Проверьте соединение и повторите попытку.",
    retry: "Повторить",
    profile: "Основные данные",
    workplace: "Места работы",
    contacts: "Связаться",
    noWorkplace: "Места работы не указаны.",
    openWorkplace: "Открыть организацию",
    openWorkplaceHint: "адрес, точка на карте, визиты",
    noContacts: "Контактные данные не указаны.",
    phone: "Позвонить",
    specialty: "Специальность",
    waiting: "Врач на проверке у менеджера — к нему уже можно ходить.",
    type: "Тип",
    category: "Категория",
    status: "Статус",
    jobTitle: "Должность",
    primary: "Основное",
    unknown: "Не указано",
    change: "Изменение данных",
    propose: "Предложить изменение",
    moveWorkplace: "Сменить место работы",
    proposeHint: "Руководитель проверит и одобрит. До этого данные клиента не меняются.",
    requestPending: "Ваша заявка у руководителя",
    requestApproved: "Ваша заявка одобрена",
    requestDeclined: "Ваша заявка отклонена",
    managerAnswer: "Ответ руководителя",
    routeOnly: "Это приложение показывает только маршрутные данные. Управление персоналом и коммерческие операции доступны в отдельных продуктах.",
  },
  az: {
    back: "Geri",
    eyebrow: "Marşrut kontaktı",
    loading: "Kontakt açılır",
    loadingBody: "Yalnız marşrut işi üçün məlumatlar yüklənir.",
    error: "Kontaktı açmaq alınmadı",
    errorBody: "Bağlantını yoxlayın və yenidən cəhd edin.",
    retry: "Yenidən cəhd et",
    profile: "Əsas məlumatlar",
    workplace: "İş yerləri",
    contacts: "Əlaqə saxla",
    noWorkplace: "İş yeri göstərilməyib.",
    openWorkplace: "Məkanı aç",
    openWorkplaceHint: "ünvan, xəritədəki nöqtə, vizitlər",
    noContacts: "Əlaqə məlumatı göstərilməyib.",
    phone: "Zəng et",
    specialty: "İxtisas",
    waiting: "Həkim menecerin yoxlamasındadır — ona artıq vizit edə bilərsiniz.",
    type: "Növ",
    category: "Kateqoriya",
    status: "Status",
    jobTitle: "Vəzifə",
    primary: "Əsas",
    unknown: "Göstərilməyib",
    change: "Məlumatların dəyişdirilməsi",
    propose: "Dəyişiklik təklif et",
    moveWorkplace: "İş yerini dəyiş",
    proposeHint: "Rəhbər yoxlayıb təsdiqləyəcək. Ona qədər müştərinin məlumatları dəyişmir.",
    requestPending: "Sorğunuz rəhbərdədir",
    requestApproved: "Sorğunuz təsdiqləndi",
    requestDeclined: "Sorğunuz rədd edildi",
    managerAnswer: "Rəhbərin cavabı",
    routeOnly: "Bu tətbiq yalnız marşrut məlumatlarını göstərir. HRM və kommersiya əməliyyatları ayrı məhsullarda mövcuddur.",
  },
  en: {
    back: "Back",
    eyebrow: "Route contact",
    loading: "Opening contact",
    loadingBody: "Loading only the information needed for route work.",
    error: "We couldn't open this contact",
    errorBody: "Check your connection and try again.",
    retry: "Try again",
    profile: "Essentials",
    workplace: "Workplaces",
    contacts: "Contact",
    noWorkplace: "No workplace is provided.",
    openWorkplace: "Open the place",
    openWorkplaceHint: "address, pin on the map, visits",
    noContacts: "No contact details are provided.",
    phone: "Call",
    specialty: "Specialty",
    waiting: "The manager is checking this doctor — you can visit him already.",
    type: "Type",
    category: "Category",
    status: "Status",
    jobTitle: "Job title",
    primary: "Primary",
    unknown: "Not provided",
    change: "Changing the data",
    propose: "Propose a change",
    moveWorkplace: "Change workplace",
    proposeHint: "A manager reviews and approves. Until then the client's data does not change.",
    requestPending: "Your request is with the manager",
    requestApproved: "Your request was approved",
    requestDeclined: "Your request was declined",
    managerAnswer: "Manager's answer",
    routeOnly: "This app shows route information only. Workforce and commercial operations live in separate products.",
  },
} as const

function languageFor(value: string): Language {
  if (value.toLowerCase().startsWith("az")) return "az"
  if (value.toLowerCase().startsWith("en")) return "en"
  return "ru"
}

function firstPhone(detail: RouteContactDetail): string | undefined {
  return detail.workplaces.find((workplace) => workplace.isPrimary && workplace.phone)?.phone
    || detail.workplaces.find((workplace) => workplace.phone)?.phone
}

function workplaceAddress(detail: RouteContactDetail["workplaces"][number]): string | undefined {
  return [detail.address, detail.city]
    .filter((value): value is string => Boolean(value?.trim()))
    .filter((value, index, values) => values.indexOf(value) === index)
    .join(", ") || undefined
}

function ContactRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowIcon}><Icon name={icon} size={18} color={fieldTheme.color.primaryStrong} /></View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowValue}>{value}</Text>
      </View>
    </View>
  )
}

export default function RouteContactDetailScreen() {
  const { i18n } = useTranslation()
  const copy = COPY[languageFor(i18n.language)]
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const route = useRoute<RouteProp<RootStackParamList, "ContactDetail">>()
  const headerTop = useHeaderTop()
  const { width } = useWindowDimensions()
  const tablet = isExpandedTabletWidth(width)
  const touchTarget = tablet ? LAYOUT_TOUCH_TARGETS.expandedTablet : LAYOUT_TOUCH_TARGETS.compact
  const { id, name } = route.params
  const [detail, setDetail] = useState<RouteContactDetail | null>(null)
  // What the agent may propose to change, and what became of their last request.
  const [offer, setOffer] = useState<RouteContactChangeOffer | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    try {
      const response = await api.getRouteContactDetail(id)
      if (!response?.success || !response.data?.contact) throw new Error("CONTACT_NOT_FOUND")
      setDetail(toRouteContactDetail(response.data.contact))
      setOffer(toRouteContactChangeOffer(response.data.changeRequest))
      setFailed(false)
    } catch (error: any) {
      if (error?.message === "SESSION_EXPIRED") return
      // Deliberately do not read the legacy v1 offline detail here. It stores
      // a broad payload (PII, assignment and commercial state) that the Route
      // Field v2 contract is not allowed to re-expose. A narrow offline cache
      // will arrive as its own stream/cursor slice.
      setFailed(true)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  // Back from "propose a change": show the request that was just sent.
  const focusedOnce = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true
        return
      }
      void load(true)
    }, [load]),
  )

  const phone = detail ? firstPhone(detail) : undefined
  const requestTone = routeContactChangeTone(offer?.latest?.status)
  const canPropose = !!offer && canProposeRouteContactChange(offer, detail)
  // «İş yerini dəyiş» lives inside «Dəyişiklik təklif et»; when that is not
  // offered (a request waits, or the organization offers no field) the card
  // opens the move itself.
  const canMoveOnly = !canPropose && canProposeWorkplaceMove(offer, detail)
  const details = useMemo<Array<[string, string, string]>>(() => {
    if (!detail) return []
    const rows: DetailRow[] = [
      { icon: "medkit-outline", label: copy.specialty, value: detail.specialty },
      { icon: "person-outline", label: copy.type, value: detail.type },
      { icon: "pricetag-outline", label: copy.category, value: detail.category },
      { icon: "shield-checkmark-outline", label: copy.status, value: detail.status },
    ]
    return rows.flatMap(({ icon, label, value }) => value?.trim() ? [[icon, label, value] as [string, string, string]] : [])
  }, [copy, detail])

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: headerTop }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.back}
          style={({ pressed }) => [styles.backButton, { minHeight: touchTarget }, pressed && styles.pressed]}
          onPress={() => navigation.goBack()}
        >
          <Icon name="arrow-back" size={21} color={fieldTheme.color.ink} />
          <Text style={styles.backText}>{copy.back}</Text>
        </Pressable>
        <Text style={styles.eyebrow}>{copy.eyebrow}</Text>
        <Text style={styles.title} numberOfLines={2}>{detail?.name || name || "—"}</Text>
        {detail?.specialty ? <Text style={styles.subtitle}>{detail.specialty}</Text> : null}
        {detail?.waiting ? (
          <View style={styles.waiting} testID="route-contact-waiting">
            <Icon name="time-outline" size={16} color={fieldTheme.color.amber} />
            <Text style={styles.waitingText}>{copy.waiting}</Text>
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={fieldTheme.color.primaryStrong} />
          <Text style={styles.stateTitle}>{copy.loading}</Text>
          <Text style={styles.stateBody}>{copy.loadingBody}</Text>
        </View>
      ) : failed || !detail ? (
        <View style={styles.centerState}>
          <Icon name="cloud-offline-outline" size={34} color={fieldTheme.color.inkMuted} />
          <Text style={styles.stateTitle}>{copy.error}</Text>
          <Text style={styles.stateBody}>{copy.errorBody}</Text>
          <Pressable style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]} onPress={() => void load(true)}>
            <Text style={styles.retryText}>{copy.retry}</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.scroll, tablet && styles.scrollTablet]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={fieldTheme.color.primary} />}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.boundaryNotice}><Icon name="navigate-circle-outline" size={20} color={fieldTheme.color.primaryStrong} /><Text style={styles.boundaryText}>{copy.routeOnly}</Text></View>

          <Section title={copy.profile}>
            {details.length > 0 ? details.map(([icon, label, value]) => <ContactRow key={label} icon={icon} label={label} value={value} />) : <Empty label={copy.unknown} />}
          </Section>

          {offer && (canPropose || requestTone || canMoveOnly) ? (
            <Section title={copy.change}>
              {offer.latest && requestTone ? (
                <View style={styles.requestRow}>
                  <View style={[styles.requestDot, { backgroundColor: REQUEST_TONE[requestTone].color }]} />
                  <View style={styles.rowCopy}>
                    <Text style={styles.requestTitle}>{copy[REQUEST_TONE[requestTone].title]}</Text>
                    {offer.latest.reason ? <Text style={styles.requestMeta}>{offer.latest.reason}</Text> : null}
                    {offer.latest.decisionComment ? <Text style={styles.requestAnswer}>{copy.managerAnswer}: {offer.latest.decisionComment}</Text> : null}
                  </View>
                </View>
              ) : null}
              {canPropose ? (
                <View style={styles.proposeBlock}>
                  <Pressable
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.proposeButton, { minHeight: touchTarget }, pressed && styles.pressed]}
                    onPress={() => navigation.navigate("ContactChangeRequest", { id, name: detail.name })}
                  >
                    <Icon name="create-outline" size={20} color={fieldTheme.color.onColor} />
                    <Text style={styles.proposeText}>{copy.propose}</Text>
                  </Pressable>
                  <Text style={styles.proposeHint}>{copy.proposeHint}</Text>
                </View>
              ) : null}
              {canMoveOnly ? (
                <View style={styles.proposeBlock}>
                  <Pressable
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.proposeButton, { minHeight: touchTarget }, pressed && styles.pressed]}
                    onPress={() => navigation.navigate("ContactWorkplaceMove", { id, name: detail.name })}
                    testID="contact-workplace-move"
                  >
                    <Icon name="swap-horizontal-outline" size={20} color={fieldTheme.color.onColor} />
                    <Text style={styles.proposeText}>{copy.moveWorkplace}</Text>
                  </Pressable>
                  <Text style={styles.proposeHint}>{copy.proposeHint}</Text>
                </View>
              ) : null}
            </Section>
          ) : null}

          <Section title={copy.contacts}>
            {phone ? <ActionRow icon="call-outline" label={copy.phone} value={phone} touchTarget={touchTarget} onPress={() => void Linking.openURL(`tel:${phone}`).catch(() => {})} /> : null}
            {!phone ? <Empty label={copy.noContacts} /> : null}
          </Section>

          <Section title={copy.workplace}>
            {detail.workplaces.length > 0 ? detail.workplaces.map((workplace) => {
              // The organization's own card: its address, its pin («Адрес неверный?») and the visits there.
              const openOrganization = workplace.customerId
                ? () => navigation.navigate("OrganizationDetail", { id: workplace.customerId as string, name: workplace.name || undefined })
                : null
              return (
                <View key={workplace.id} style={styles.workplace}>
                  <View style={styles.workplaceIcon}><Icon name="business-outline" size={20} color={fieldTheme.color.primaryStrong} /></View>
                  <View style={styles.workplaceCopy}>
                    <View style={styles.workplaceTitleRow}>
                      <Text style={styles.workplaceTitle}>{workplace.name || copy.unknown}</Text>
                      {workplace.isPrimary ? <Text style={styles.primaryPill}>{copy.primary}</Text> : null}
                    </View>
                    {workplace.jobTitle ? <Text style={styles.workplaceMeta}>{copy.jobTitle}: {workplace.jobTitle}</Text> : null}
                    {workplaceAddress(workplace) ? <Text style={styles.workplaceMeta}>{workplaceAddress(workplace)}</Text> : null}
                    {workplace.phone ? <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${workplace.phone}`).catch(() => {})}><Text style={styles.phoneLink}>{workplace.phone}</Text></Pressable> : null}
                    {openOrganization ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityHint={copy.openWorkplaceHint}
                        onPress={openOrganization}
                        testID={`contact-workplace-open-${workplace.id}`}
                        style={({ pressed }) => [styles.workplaceOpen, { minHeight: touchTarget }, pressed && styles.pressed]}
                      >
                        <Icon name="pin-outline" size={18} color={fieldTheme.color.primaryStrong} />
                        <View style={styles.workplaceOpenCopy}>
                          <Text style={styles.workplaceOpenText}>{copy.openWorkplace}</Text>
                          <Text style={styles.workplaceOpenHint}>{copy.openWorkplaceHint}</Text>
                        </View>
                        <Icon name="chevron-forward" size={18} color={fieldTheme.color.primaryStrong} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              )
            }) : <Empty label={copy.noWorkplace} />}
          </Section>
        </ScrollView>
      )}
      <LightScreenStatusBar />
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.section}><Text style={styles.sectionTitle}>{title}</Text><View style={styles.card}>{children}</View></View>
}

function Empty({ label }: { label: string }) {
  return <Text style={styles.empty}>{label}</Text>
}

function ActionRow({ icon, label, value, touchTarget, onPress }: { icon: string; label: string; value: string; touchTarget: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={({ pressed }) => [styles.actionRow, { minHeight: touchTarget }, pressed && styles.pressed]} onPress={onPress}>
      <View style={styles.rowIcon}><Icon name={icon} size={18} color={fieldTheme.color.primaryStrong} /></View>
      <View style={styles.rowCopy}><Text style={styles.rowLabel}>{label}</Text><Text style={styles.actionValue}>{value}</Text></View>
      <Icon name="chevron-forward" size={20} color={fieldTheme.color.inkMuted} />
    </Pressable>
  )
}

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  // White like the tabs' headers (owner-approved colours, 2026-10-18).
  header: { paddingHorizontal: fieldTheme.space.lg, paddingBottom: fieldTheme.space.xl, backgroundColor: fieldTheme.color.surface, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border },
  backButton: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 7, paddingRight: fieldTheme.space.md },
  backText: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "500" },
  eyebrow: { color: fieldTheme.color.primary, fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginTop: fieldTheme.space.lg },
  title: { color: fieldTheme.color.ink, fontSize: 25, lineHeight: 31, fontWeight: "700", marginTop: 5 },
  subtitle: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, marginTop: 4 },
  waiting: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  waitingText: { flex: 1, color: fieldTheme.color.ink, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  centerState: { flex: 1, alignItems: "center", justifyContent: "center", gap: fieldTheme.space.sm, paddingHorizontal: fieldTheme.space.xl },
  stateTitle: { color: fieldTheme.color.ink, fontSize: 18, fontWeight: "700", textAlign: "center", marginTop: fieldTheme.space.sm },
  stateBody: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  retryButton: { marginTop: fieldTheme.space.md, minHeight: 44, justifyContent: "center", paddingHorizontal: fieldTheme.space.lg, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary },
  retryText: { color: fieldTheme.color.onColor, fontWeight: "700" },
  scroll: { padding: fieldTheme.space.lg, gap: fieldTheme.space.lg, paddingBottom: fieldTheme.space.xxl },
  scrollTablet: { alignSelf: "center", width: "100%", maxWidth: 820 },
  boundaryNotice: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.sm, padding: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.border, borderLeftWidth: 4, borderLeftColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.surface },
  boundaryText: { flex: 1, color: fieldTheme.color.ink, fontSize: 13, lineHeight: 19, fontWeight: "700" },
  section: { gap: fieldTheme.space.sm },
  sectionTitle: { color: fieldTheme.color.inkMuted, fontSize: 12, fontWeight: "700", letterSpacing: 0.7 },
  // A white card on the tinted ground (2026-10-18). Its rows are white and
  // stand a hairline apart, so the card's own colour between them is the divider.
  card: { ...fieldTheme.card, backgroundColor: fieldTheme.color.border, gap: StyleSheet.hairlineWidth, overflow: "hidden", borderRadius: fieldTheme.radius.lg },
  row: { minHeight: 65, flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, padding: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface },
  rowIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18 },
  rowCopy: { flex: 1, minWidth: 0 },
  rowLabel: { color: fieldTheme.color.inkMuted, fontSize: 11, fontWeight: "500" },
  rowValue: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "600", marginTop: 2 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.md, paddingHorizontal: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface },
  actionValue: { color: fieldTheme.color.primaryStrong, fontSize: 15, lineHeight: 20, fontWeight: "700", marginTop: 2 },
  workplace: { minHeight: 78, flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md, padding: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface },
  workplaceIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18 },
  workplaceCopy: { flex: 1, minWidth: 0 },
  workplaceTitleRow: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm },
  workplaceTitle: { flex: 1, color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  primaryPill: { color: fieldTheme.color.primaryStrong, paddingVertical: 3, fontSize: 10, fontWeight: "700" },
  workplaceMeta: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17, marginTop: 3 },
  phoneLink: { color: fieldTheme.color.primaryStrong, fontSize: 13, lineHeight: 18, fontWeight: "700", marginTop: 5 },
  workplaceOpen: { flexDirection: "row", alignItems: "center", gap: fieldTheme.space.sm, marginTop: fieldTheme.space.sm, paddingHorizontal: fieldTheme.space.md, borderRadius: fieldTheme.radius.md, borderWidth: 1, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.primarySoft },
  workplaceOpenCopy: { flex: 1, minWidth: 0, paddingVertical: 6 },
  workplaceOpenText: { color: fieldTheme.color.primaryStrong, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  workplaceOpenHint: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 16 },
  empty: { color: fieldTheme.color.inkMuted, fontSize: 14, lineHeight: 20, padding: fieldTheme.space.md },
  requestRow: { flexDirection: "row", alignItems: "flex-start", gap: fieldTheme.space.md, padding: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface },
  requestDot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  requestTitle: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  requestMeta: { color: fieldTheme.color.inkMuted, fontSize: 13, lineHeight: 18, marginTop: 3 },
  requestAnswer: { color: fieldTheme.color.ink, fontSize: 13, lineHeight: 18, fontWeight: "700", marginTop: 5 },
  proposeBlock: { gap: fieldTheme.space.sm, padding: fieldTheme.space.md, backgroundColor: fieldTheme.color.surface },
  proposeButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, borderRadius: fieldTheme.radius.md, backgroundColor: fieldTheme.color.primary },
  proposeText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "700" },
  proposeHint: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },
  pressed: { opacity: 0.72 },
}))
