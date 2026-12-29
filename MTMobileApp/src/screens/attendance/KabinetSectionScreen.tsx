import { TimeText as Text } from "../../attendance/ui/TimeText"
import { TimeEmpty, timeColor, timeStyles } from "../../attendance/ui/TimeUI"
import LightScreenStatusBar from "../../components/LightScreenStatusBar"
import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useNavigation, type NavigationProp } from "@react-navigation/native"
import type { KabinetParamList } from "../../navigation/attendance-routes"
import { useBootstrapStore } from "../../store/bootstrap"
import { officeAttendanceScope } from "../../services/attendance-session-guard"
import {
  decideKabinetApproval, dialNumber, hhmm, openKabinetCopy, openKabinetSigning, readKabinetApprovals, readKabinetColleagues, readKabinetDocuments,
  readKabinetMonth, readKabinetMyData, readKabinetNews, readKabinetPanel, readKabinetTeamLeave, readKabinetTeamToday, setKabinetBirthdayHidden,
  type KabinetApproval, type KabinetSection,
} from "../../services/kabinet"
import { openKabinetFile, type KabinetFile } from "../../services/kabinet-files"
import {
  askKabinetCertificate, CERTIFICATE_ADDRESSEE_MAX, CERTIFICATE_KINDS, CERTIFICATE_NOTE_MAX, moneyText, monthTitle, payslipWords, readKabinetCertificates, readKabinetPay, sumText,
  withdrawKabinetCertificate, type CertificateKind, type KabinetCertificate, type PayslipSection,
} from "../../services/kabinet-papers"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { useAutoRefresh } from "../../hooks/useAutoRefresh"
import { useHeaderTop } from "../../hooks/useTabBarHeight"
import { themed } from "../../theme/fieldTheme"
import type { FileTopic } from "../../services/kabinet-file"
import KabinetFileBody from "./KabinetFileBody"
import { useKabinetWords } from "./KabinetScreen"

type Words = ReturnType<typeof useKabinetWords>
const TITLES: Record<KabinetSection, string> = {
  sign: "kabinet.tiles.sign", docs: "kabinet.tiles.docs", me: "kabinet.tiles.me", file: "kabinet.file.title", tabel: "kabinet.tiles.tabel", pay: "kabinet.tiles.pay", certificates: "kabinet.tiles.certificates", leave: "kabinet.tiles.leave",
  colleagues: "kabinet.tiles.colleagues", approvals: "kabinet.tiles.approvals", team: "kabinet.tiles.team", news: "kabinet.news.allTitle",
}

/** The server's refusal, by its code, in the person's words; anything else is «Alınmadı». */
function refusalText(words: Words, failure: unknown) {
  const code = (failure as { code?: string })?.code
  return String(words.t(code ? `kabinet.errors.${code}` : "kabinet.errors.generic", { defaultValue: words.t("kabinet.errors.generic") }))
}
const minutesOf = (seconds: number) => Math.max(0, Math.round(seconds / 60))
function duration(words: Words, seconds: number) {
  const minutes = minutesOf(seconds)
  return minutes >= 60 ? words.t("kabinet.app.workedHours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 }) : words.t("kabinet.app.workedMinutes", { minutes })
}
/** The company's own name of a day kind, in the app's language. */
const named = (names: { az: string; ru: string; en: string } | null, language: string) => names ? names[(language.slice(0, 2) as "az" | "ru" | "en")] ?? names.az : null

/** Loads one section; reloads on focus and when the app comes back from the browser (after a signature). */
function useSection<T>(read: (scope: string) => Promise<T>) {
  const [data, setData] = useState<T | null>(null), [loading, setLoading] = useState(false), [failure, setFailure] = useState<unknown>(null)
  const epoch = useRef(0), mounted = useRef(true), readRef = useRef(read); readRef.current = read
  const load = useCallback(async (quiet = false) => {
    const ticket = ++epoch.current
    if (!quiet) setLoading(true)
    try {
      const next = await readRef.current(officeAttendanceScope())
      if (ticket === epoch.current && mounted.current) { setData(next); setFailure(null) }
    } catch (error) {
      if (ticket === epoch.current && mounted.current) setFailure(error)
    } finally { if (ticket === epoch.current && mounted.current) setLoading(false) }
  }, [])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; epoch.current += 1 } }, [])
  return { data, loading, failure, load }
}

function Waiting<T>({ state, words, children }: { state: { data: T | null; loading: boolean; failure: unknown; load: (quiet?: boolean) => Promise<void> }; words: Words; children: (data: T) => React.ReactNode }) {
  if (state.data) return <>{children(state.data)}</>
  if (state.failure) return <View style={styles.gap}>
    <Text testID="kabinet-section-error" accessibilityRole="alert" style={styles.error}>{refusalText(words, state.failure)}</Text>
    <Pressable testID="kabinet-section-retry" accessibilityRole="button" onPress={() => void state.load()} style={timeStyles.action}><Text style={timeStyles.actionText}>{words.t("kabinet.retry")}</Text></Pressable>
  </View>
  return <ActivityIndicator color={timeColor.accent} />
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  return <View style={styles.fact}><Text style={styles.factLabel}>{label}</Text><Text style={styles.factValue}>{value || "—"}</Text></View>
}

/** «İmzala» and «Yüklə» open the server's page in the phone's browser; a link that fails says so. */
function useLinkAction(words: Words, open: (scope: string, id: string) => Promise<string>, after?: () => void) {
  const [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<string | null>(null)
  const run = async (id: string) => {
    if (busy) return
    setBusy(id); setProblem(null)
    try {
      await Linking.openURL(await open(officeAttendanceScope(), id))
      after?.()
    } catch (failure) {
      setProblem((failure as { code?: string })?.code ? refusalText(words, failure) : String(words.t("kabinet.app.noLink")))
    } finally { setBusy(null) }
  }
  return { busy, problem, run }
}

/** «PDF-i aç»: a payslip or a certificate in the phone's own PDF app; a file that did not open says so. */
function useFileAction(words: Words) {
  const [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<string | null>(null)
  const run = async (id: string, file: KabinetFile) => {
    if (busy) return
    setBusy(id); setProblem(null)
    try { await openKabinetFile(officeAttendanceScope(), file) } catch (failure) {
      setProblem((failure as { code?: string })?.code?.startsWith("MTM_ATTENDANCE_") ? refusalText(words, failure) : String(words.t("kabinet.app.noFile")))
    } finally { setBusy(null) }
  }
  return { busy, problem, run }
}

/** «‹ Yanvar 2027 ›»: `months` newest first, as the server lists them. */
function MonthSwitch({ words, id, title, months, month, onPick }: { words: Words; id: string; title: string; months: readonly string[]; month: string; onPick: (month: string) => void }) {
  const at = months.indexOf(month), older = at >= 0 ? months[at + 1] : undefined, newer = at > 0 ? months[at - 1] : undefined
  return <View style={styles.monthRow}>
    <Pressable testID={`${id}-older`} accessibilityRole="button" accessibilityLabel={words.t("kabinet.tabel.previous")} disabled={!older} onPress={() => older && onPick(older)} style={[timeStyles.action, !older && timeStyles.disabled]}>
      <Icon name="chevron-back" size={20} color={timeColor.accent} /></Pressable>
    <Text testID={`${id}-month`} style={[styles.name, styles.monthTitle]}>{title}</Text>
    <Pressable testID={`${id}-newer`} accessibilityRole="button" accessibilityLabel={words.t("kabinet.tabel.next")} disabled={!newer} onPress={() => newer && onPick(newer)} style={[timeStyles.action, !newer && timeStyles.disabled]}>
      <Icon name="chevron-forward" size={20} color={timeColor.accent} /></Pressable>
  </View>
}

// ── İmzalanacaq sənədlər / Sənədlərim ───────────────────────────────────────────────────────────────────────

function DocumentsBody({ words, mine }: { words: Words; mine: boolean }) {
  const state = useSection(readKabinetDocuments)
  useAutoRefresh(() => { void state.load(state.data !== null) })
  const sign = useLinkAction(words, openKabinetSigning, () => void state.load(true))
  const copy = useLinkAction(words, openKabinetCopy)
  const { t, day } = words
  return <Waiting state={state} words={words}>{data => mine ? <View style={styles.gap}>
    <Text style={timeStyles.caption}>{t("kabinet.docs.about")}</Text>
    {copy.problem && <Text testID="kabinet-docs-problem" accessibilityRole="alert" style={styles.error}>{copy.problem}</Text>}
    {data.documents.length === 0 ? <TimeEmpty title={t("kabinet.docs.none")} icon="folder-open-outline" /> : data.documents.map(item => <View key={item.id} testID={`kabinet-doc-${item.id}`} style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.name}>{item.title}</Text>
        <Text style={timeStyles.caption}>{item.state === "signed" && item.signedAt ? t("kabinet.docs.signedOn", { date: day(item.signedAt.slice(0, 10)) })
          : item.state === "declined" ? t("kabinet.docs.declined") : t("kabinet.docs.closed")}</Text>
      </View>
      {item.state === "signed" && <Pressable testID={`kabinet-doc-copy-${item.id}`} accessibilityRole="button" disabled={!!copy.busy} onPress={() => void copy.run(item.id)} style={timeStyles.action}>
        <Text style={timeStyles.actionText}>{t(copy.busy === item.id ? "kabinet.docs.downloading" : "kabinet.docs.download")}</Text></Pressable>}
    </View>)}
  </View> : <View style={styles.gap}>
    <Text style={timeStyles.caption}>{t("kabinet.sign.about")}</Text>
    {sign.problem && <Text testID="kabinet-sign-problem" accessibilityRole="alert" style={styles.error}>{sign.problem}</Text>}
    {data.toSign.length === 0 ? <TimeEmpty title={t("kabinet.sign.none")} icon="create-outline" /> : <>
      {data.toSign.map(item => <View key={item.id} testID={`kabinet-sign-${item.id}`} style={[styles.card, item.state === "turn" && styles.hot]}>
        <Text style={styles.name}>{item.title}</Text>
        {item.sentAt && <Text style={timeStyles.caption}>{t("kabinet.sign.sentOn", { date: day(item.sentAt.slice(0, 10)) })}{item.expiresAt ? ` · ${t("kabinet.sign.until", { date: day(item.expiresAt.slice(0, 10)) })}` : ""}</Text>}
        {item.state === "turn" ? <>
          <Text style={styles.strong}>{t("kabinet.sign.turn")}</Text>
          <Pressable testID={`kabinet-sign-open-${item.id}`} accessibilityRole="button" disabled={!!sign.busy} onPress={() => void sign.run(item.id)} style={[timeStyles.action, timeStyles.primary]}>
            <Text style={[timeStyles.actionText, timeStyles.primaryText]}>{t(sign.busy === item.id ? "kabinet.sign.opening" : "kabinet.sign.open")}</Text></Pressable>
        </> : <Text style={timeStyles.caption}>{t("kabinet.sign.afterCompany")}</Text>}
      </View>)}
      <Text style={timeStyles.caption}>{t("kabinet.app.signNote")}</Text>
    </>}
  </View>}</Waiting>
}

// ── Mənim məlumatlarım ──────────────────────────────────────────────────────────────────────────────────────

function MeBody({ words }: { words: Words }) {
  const state = useSection(async scope => {
    const [panel, mine] = await Promise.all([readKabinetPanel(scope), readKabinetMyData(scope)])
    return { panel, mine }
  })
  useEffect(() => { void state.load() }, [state.load])
  const navigation = useNavigation<NavigationProp<KabinetParamList>>()
  const { t, fullDay } = words
  const pick = (group: string, value: string | null) => value ? String(t(`kabinet.dossier.${group}.${value}`, { defaultValue: value })) : null
  return <Waiting state={state} words={words}>{({ panel, mine }) => {
    const { person, family, education, military, contract } = mine.dossier
    const asked = panel.fileRequest
    return <View testID="kabinet-my-data" style={styles.gap}>
      <Text style={timeStyles.caption}>{t("kabinet.me.about")}</Text>
      <Pressable testID="kabinet-my-data-file" accessibilityRole="button" onPress={() => navigation.navigate("KabinetSection", { section: "file" })} style={({ pressed }) => [styles.card, asked && asked.state !== "sent" ? styles.hot : null, pressed && timeStyles.pressed]}>
        <Text style={styles.name}>{!asked ? t("kabinet.file.changedTitle") : asked.state === "sent" ? t("kabinet.file.checkingDesc") : asked.state === "returned" ? t("kabinet.file.hotReturned", { count: asked.questions })
          : t(asked.origin === "self" ? "kabinet.file.hotSelf" : "kabinet.file.hotAsked")}</Text>
        <Text style={timeStyles.caption}>{!asked ? t("kabinet.file.changedText") : asked.state === "sent" ? t("kabinet.file.sentText") : asked.state === "returned" ? t("kabinet.file.hotReturnedText")
          : t("kabinet.file.waitingDesc", { answered: asked.answered, total: asked.questions })}</Text>
        <Text style={timeStyles.actionText}>{t(!asked ? "kabinet.file.tell" : asked.state === "sent" ? "kabinet.file.change" : asked.answered > 0 && asked.state === "asked" ? "kabinet.file.continue" : "kabinet.file.answer")}</Text>
      </Pressable>
      <View style={styles.card}>
        <Text style={styles.section}>{t("kabinet.me.work")}</Text>
        <Fact label={t("kabinet.me.position")} value={panel.person.position} />
        <Fact label={t("kabinet.me.department")} value={panel.person.department} />
        {panel.person.team ? <Fact label={t("kabinet.me.team")} value={panel.person.team} /> : null}
        <Fact label={t("kabinet.me.phone")} value={panel.person.phone} />
      </View>
      <View style={styles.card}>
        <Text style={styles.section}>{t("kabinet.dossier.sectionDocument")}</Text>
        <Fact label={t("kabinet.dossier.legalName")} value={person.legalName} />
        <Fact label={t("kabinet.dossier.birthDate")} value={person.birthDate ? fullDay(person.birthDate) : null} />
        <Fact label={t("kabinet.dossier.docKind")} value={pick("docKinds", person.docKind)} />
        <Fact label={t("kabinet.dossier.fin")} value={mine.masked.fin ? t("kabinet.me.hidden", { value: mine.masked.fin }) : null} />
        <Fact label={t("kabinet.dossier.docNumber")} value={mine.masked.docNumber ? t("kabinet.me.hidden", { value: mine.masked.docNumber }) : null} />
        <Fact label={t("kabinet.dossier.registeredAddress")} value={person.registeredAddress} />
      </View>
      <View style={styles.card}>
        <Text style={styles.section}>{t("kabinet.dossier.sectionFamily")}</Text>
        <Fact label={t("kabinet.dossier.maritalStatus")} value={pick("marital", family.maritalStatus)} />
        {family.members.map((member, index) => <Fact key={index} label={pick("relations", member.relation) ?? ""} value={`${member.name}${member.birthDate ? ` · ${fullDay(member.birthDate)}` : ""}`} />)}
      </View>
      <View style={styles.card}>
        <Text style={styles.section}>{t("kabinet.dossier.sectionEducation")}</Text>
        {education.length === 0 ? <Fact label={t("kabinet.dossier.institution")} value={null} />
          : education.map((item, index) => <Fact key={index} label={pick("educationLevels", item.level) ?? ""} value={[item.institution, item.speciality, item.graduatedYear].filter(Boolean).join(" · ")} />)}
        <Fact label={t("kabinet.dossier.militaryStatus")} value={pick("military", military.status)} />
      </View>
      <View style={styles.card}>
        <Text style={styles.section}>{t("kabinet.dossier.sectionContract")}</Text>
        <Fact label={t("kabinet.dossier.contractNumber")} value={contract.number} />
        <Fact label={t("kabinet.dossier.signedOn")} value={contract.signedOn ? fullDay(contract.signedOn) : null} />
        <Fact label={t("kabinet.dossier.term")} value={pick("terms", contract.term)} />
        <Fact label={t("kabinet.dossier.regime")} value={pick("regimes", contract.regime)} />
      </View>
      {mine.missing.length > 0 && <Text testID="kabinet-my-data-missing" style={timeStyles.caption}>{t("kabinet.me.missing", { list: mine.missing.map(gap => pick("gap", gap)).join(", ") })}</Text>}
      <Text style={timeStyles.caption}>{t("kabinet.me.wrong")}</Text>
    </View>
  }}</Waiting>
}

// ── Tabelim ─────────────────────────────────────────────────────────────────────────────────────────────────

function TabelBody({ words }: { words: Words }) {
  const [month, setMonth] = useState<string | null>(null)
  const state = useSection(scope => readKabinetMonth(scope, month))
  useEffect(() => { void state.load() }, [month, state.load])
  const { t, day, language } = words
  return <Waiting state={state} words={words}>{data => {
    const title = formatLocalizedDate(`${data.month}-15T12:00:00.000Z`, language, { month: "long", year: "numeric", timeZone: "UTC" })
    const shown = data.days.filter(row => row.date <= data.today).reverse()
    return <View testID="kabinet-tabel" style={styles.gap}>
      <Text style={timeStyles.caption}>{t("kabinet.tabel.about")}</Text>
      <MonthSwitch words={words} id="kabinet-tabel" title={title} months={data.months} month={data.month} onPick={setMonth} />
      {data.closed && <Text style={styles.strong}>{t("kabinet.tabel.closed")}</Text>}
      <View style={styles.card}>
        <Fact label={t("kabinet.tabel.worked")} value={t("kabinet.tabel.workedValue", { days: data.totals.workedDays, hours: duration(words, data.totals.workedSeconds) })} />
        <Fact label={t("kabinet.tabel.lateCount")} value={data.totals.lateCount ? t("kabinet.tabel.lateValue", { count: data.totals.lateCount, minutes: minutesOf(data.totals.lateSeconds) }) : t("kabinet.tabel.none")} />
        <Fact label={t("kabinet.tabel.absent")} value={data.totals.absentCount ? String(data.totals.absentCount) : t("kabinet.tabel.none")} />
        <Fact label={t("kabinet.tabel.leave")} value={t("kabinet.tabel.leaveValue", { leave: data.totals.leaveDays, sick: data.totals.sickDays })} />
      </View>
      {shown.map(row => <View key={row.date} testID={`kabinet-tabel-day-${row.date}`} style={styles.row}>
        <View style={styles.copy}>
          <Text style={styles.name}>{day(row.date)}</Text>
          <Text style={timeStyles.caption}>{named(row.dayKind?.names ?? null, language) ?? row.calendarName ?? t(`kabinet.tabel.kinds.${row.kind}`, { defaultValue: row.kind })}</Text>
          {row.lateSeconds > 0 && <Text style={styles.warn}>{t("kabinet.tabel.lateBy", { minutes: minutesOf(row.lateSeconds) })}</Text>}
          {row.earlyLeaveSeconds > 0 && <Text style={styles.warn}>{t("kabinet.tabel.earlyBy", { minutes: minutesOf(row.earlyLeaveSeconds) })}</Text>}
          {row.corrected && <Text style={timeStyles.caption}>{t("kabinet.tabel.corrected")}</Text>}
        </View>
        <View style={styles.side}>
          {row.startedAt && <Text style={styles.strong}>{hhmm(row.startedAt, data.timezone)}{row.completedAt ? ` – ${hhmm(row.completedAt, data.timezone)}` : ""}</Text>}
          {row.workedSeconds ? <Text style={timeStyles.caption}>{duration(words, row.workedSeconds)}</Text> : null}
        </View>
      </View>)}
      <Text style={timeStyles.caption}>{t("kabinet.tabel.howCounted")}</Text>
    </View>
  }}</Waiting>
}

// ── Maaşım ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The parts of a payslip in the order they are counted; the sign is what the part does to the sum in hand. */
const PAY_PARTS: ReadonlyArray<{ title: "paid" | "withheld" | "given" | "adjust"; sections: readonly PayslipSection[]; sign: string }> = [
  { title: "paid", sections: ["paid"], sign: "" }, { title: "withheld", sections: ["withheld", "held"], sign: "−" }, { title: "given", sections: ["given"], sign: "−" }, { title: "adjust", sections: ["adjust"], sign: "+" },
]
function PayBody({ words }: { words: Words }) {
  const state = useSection(readKabinetPay), file = useFileAction(words)
  useAutoRefresh(() => { void state.load(state.data !== null) })
  const [month, setMonth] = useState<string | null>(null)
  const { t, day, language } = words
  const said = payslipWords((key, values) => String(t(key, values)), language)
  return <Waiting state={state} words={words}>{slips => {
    const slip = slips.find(one => one.month === month) ?? slips[0]
    if (!slip) return <TimeEmpty title={t("kabinet.pay.none")} icon="wallet-outline" />
    const title = monthTitle(slip.month, language)
    return <View testID="kabinet-pay" style={styles.gap}>
      <Text style={timeStyles.caption}>{t("kabinet.pay.about")}</Text>
      {slips.length > 1 && <MonthSwitch words={words} id="kabinet-pay" title={title} months={slips.map(one => one.month)} month={slip.month} onPick={setMonth} />}
      <View style={[styles.card, styles.payCard]}>
        <Text style={timeStyles.caption}>{slips.length > 1 ? t("kabinet.app.paidOn", { date: day(slip.paidOn) }) : t("kabinet.pay.gets", { month: title, date: day(slip.paidOn) })}</Text>
        <Text testID="kabinet-pay-sum" adjustsFontSizeToFit numberOfLines={1} style={styles.paySum}>{moneyText(slip.pay, slip.currency, language)}</Text>
      </View>
      {PAY_PARTS.map(part => {
        const lines = slip.lines.filter(line => part.sections.includes(line.section))
        return lines.length ? <View key={part.title} testID={`kabinet-pay-part-${part.title}`} style={styles.card}>
          <Text accessibilityRole="header" style={styles.section}>{t(`kabinet.payslip.${part.title}`)}</Text>
          {lines.map((line, index) => {
            const how = said.how(line, slip.currency)?.split("\n") ?? []
            // One sentence stands beside the sum; a leave with two sums to compare takes the whole width, a sentence to a line.
            return <View key={line.key} testID={`kabinet-pay-line-${line.key}`} style={index > 0 && styles.payLineNext}>
              <View style={styles.payLine}>
                <View style={styles.copy}><Text style={styles.strong}>{said.name(line)}</Text>{how.length === 1 ? <Text style={timeStyles.caption}>{how[0]}</Text> : null}</View>
                <Text style={styles.strong}>{`${line.cents < 0 ? "−" : part.sign}${sumText(line.cents, language)}`}</Text>
              </View>
              {how.length > 1 ? <View style={styles.payHow}>{how.map(one => <Text key={one} style={timeStyles.caption}>{one}</Text>)}</View> : null}
            </View>
          })}
        </View> : null
      })}
      {file.problem && <Text testID="kabinet-pay-problem" accessibilityRole="alert" style={styles.error}>{file.problem}</Text>}
      <Pressable testID="kabinet-pay-file" accessibilityRole="button" disabled={!!file.busy} onPress={() => void file.run(slip.month, { kind: "pay", month: slip.month, name: `${t("kabinet.tiles.pay")} ${slip.month}` })} style={[timeStyles.action, timeStyles.primary]}>
        <Text style={[timeStyles.actionText, timeStyles.primaryText]}>{t(file.busy ? "kabinet.docs.downloading" : "kabinet.app.openPdf")}</Text></Pressable>
      <Text style={timeStyles.caption}>{t("kabinet.app.pdfNote")}</Text>
      <Text style={timeStyles.caption}>{t("kabinet.pay.question")}</Text>
    </View>
  }}</Waiting>
}

// ── Arayışlar ───────────────────────────────────────────────────────────────────────────────────────────────

const CERTIFICATE_ICON: Record<CertificateKind, string> = { work: "briefcase-outline", pay: "wallet-outline" }
/** The person taps the certificate they need, says where it is for, and HR makes it; the ready one opens as a PDF. */
function CertificatesBody({ words }: { words: Words }) {
  const state = useSection(readKabinetCertificates), file = useFileAction(words)
  useAutoRefresh(() => { void state.load(state.data !== null) })
  const [kind, setKind] = useState<CertificateKind | null>(null), [addressee, setAddressee] = useState(""), [note, setNote] = useState("")
  const [saving, setSaving] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const { t, day, language } = words
  const act = async (run: () => Promise<unknown>, done: string) => {
    if (saving) return
    setSaving(true); setNotice(null)
    try {
      await run()
      setNotice({ ok: true, text: done })
      await state.load(true)
    } catch (failure) {
      setNotice({ ok: false, text: refusalText(words, failure) })
      // HR answered meanwhile, or the same one already waits: the list says it.
      if ((failure as { code?: string })?.code?.startsWith("MTM_ATTENDANCE_CERTIFICATE_")) await state.load(true)
    } finally { setSaving(false) }
  }
  const line = (one: KabinetCertificate) => one.state === "ready" ? t(one.delivery === "paper" ? "kabinet.certificates.readyPaper" : "kabinet.certificates.readyOn", { number: one.number ?? "", date: one.issuedOn ? day(one.issuedOn) : "" })
    : one.state === "declined" ? t("kabinet.certificates.declinedWhy", { reason: one.declineReason ?? "" }) : t("kabinet.certificates.askedOn", { date: formatLocalizedDate(one.askedAt, language, { day: "numeric", month: "long" }) })
  return <Waiting state={state} words={words}>{certificates => <View testID="kabinet-certificates" style={styles.gap}>
    <Text style={timeStyles.caption}>{t("kabinet.certificates.about")}</Text>
    <Text accessibilityRole="header" style={styles.section}>{t("kabinet.certificates.new")}</Text>
    {CERTIFICATE_KINDS.map(one => <View key={one} style={[styles.card, styles.choice, kind === one && styles.chosen]}>
      <Pressable testID={`kabinet-certificate-kind-${one}`} accessibilityRole="button" accessibilityState={{ expanded: kind === one }} disabled={saving}
        onPress={() => { setKind(kind === one ? null : one); setNotice(null) }} style={styles.choiceRow}>
        <View style={styles.choiceIcon}><Icon name={CERTIFICATE_ICON[one]} size={24} color={timeColor.accent} /></View>
        <View style={styles.copy}><Text style={styles.name}>{t(`kabinet.certificates.kinds.${one}`)}</Text><Text style={timeStyles.caption}>{t(`kabinet.certificates.hints.${one}`)}</Text></View>
        <Icon name={kind === one ? "chevron-up" : "chevron-down"} size={18} color={timeColor.muted} />
      </Pressable>
      {kind === one && <View testID="kabinet-certificate-form" style={styles.gap}>
        <Text style={styles.strong}>{t("kabinet.certificates.where")}</Text>
        <TextInput testID="kabinet-certificate-where" accessibilityLabel={t("kabinet.certificates.where")} placeholder={t("kabinet.certificates.whereExample")} placeholderTextColor={timeColor.muted}
          value={addressee} onChangeText={setAddressee} editable={!saving} maxLength={CERTIFICATE_ADDRESSEE_MAX} style={styles.input} />
        <Text style={styles.strong}>{t("kabinet.certificates.note")}</Text>
        <TextInput testID="kabinet-certificate-note" accessibilityLabel={t("kabinet.certificates.note")} value={note} onChangeText={setNote} editable={!saving} multiline maxLength={CERTIFICATE_NOTE_MAX} style={[styles.input, styles.multiline]} />
        <Pressable testID="kabinet-certificate-ask" accessibilityRole="button" disabled={saving}
          onPress={() => void act(async () => { await askKabinetCertificate(officeAttendanceScope(), { kind: one, addressee, note }); setKind(null); setAddressee(""); setNote("") }, String(t("kabinet.certificates.sent")))} style={[timeStyles.action, timeStyles.primary]}>
          <Text style={[timeStyles.actionText, timeStyles.primaryText]}>{t(saving ? "kabinet.ask.sending" : "kabinet.certificates.ask")}</Text></Pressable>
      </View>}
    </View>)}
    {notice && <Text testID="kabinet-certificates-notice" accessibilityRole={notice.ok ? undefined : "alert"} style={notice.ok ? styles.ok : styles.error}>{notice.text}</Text>}
    <Text accessibilityRole="header" style={styles.section}>{t("kabinet.certificates.mine")}</Text>
    {file.problem && <Text testID="kabinet-certificates-problem" accessibilityRole="alert" style={styles.error}>{file.problem}</Text>}
    {certificates.length === 0 ? <Text style={timeStyles.caption}>{t("kabinet.certificates.none")}</Text> : certificates.map(one => <View key={one.id} testID={`kabinet-certificate-${one.id}`} style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.name}>{t(`kabinet.certificates.kinds.${one.kind}`)}</Text>
        {/* Where the person takes it — «· Bank» read as a certificate from the bank (owner, 2026-12-26). */}
        {one.addressee ? <Text style={timeStyles.caption}>{t("kabinet.certificates.forPlace", { place: one.addressee })}</Text> : null}
        <Text style={timeStyles.caption}>{line(one)}</Text>
        {(one.state === "asked" || one.state === "withdrawn") && <Text style={one.state === "asked" ? styles.warn : timeStyles.caption}>{t(`kabinet.certificates.state.${one.state}`)}</Text>}
      </View>
      {one.state === "ready" && one.delivery === "file" && <Pressable testID={`kabinet-certificate-file-${one.id}`} accessibilityRole="button" disabled={!!file.busy}
        onPress={() => void file.run(one.id, { kind: "certificate", id: one.id, name: [t(`kabinet.certificates.kinds.${one.kind}`), one.number].filter(Boolean).join(" ") })} style={timeStyles.action}>
        <Text style={timeStyles.actionText}>{t(file.busy === one.id ? "kabinet.docs.downloading" : "kabinet.app.openPdf")}</Text></Pressable>}
      {one.state === "asked" && <Pressable testID={`kabinet-certificate-withdraw-${one.id}`} accessibilityRole="button" disabled={saving}
        onPress={() => void act(() => withdrawKabinetCertificate(officeAttendanceScope(), one.id), String(t("kabinet.certificates.withdrawn")))} style={timeStyles.action}>
        <Text style={timeStyles.actionText}>{t("kabinet.ask.withdraw")}</Text></Pressable>}
    </View>)}
    {certificates.some(one => one.state === "ready" && one.delivery === "file") && <Text style={timeStyles.caption}>{t("kabinet.app.pdfNote")}</Text>}
  </View>}</Waiting>
}

// ── Məzuniyyət and the team's calendar ──────────────────────────────────────────────────────────────────────

function LeaveBody({ words }: { words: Words }) {
  const navigation = useNavigation<NavigationProp<KabinetParamList>>()
  const requestsAllowed = useBootstrapStore(state => state.data?.policies.agentPermissions?.attendanceRequests === true)
  const state = useSection(async scope => {
    const [panel, team] = await Promise.all([readKabinetPanel(scope), readKabinetTeamLeave(scope)])
    return { leave: panel.leave, team }
  })
  useAutoRefresh(() => { void state.load(state.data !== null) })
  const { t, day } = words
  return <Waiting state={state} words={words}>{({ leave, team }) => <View testID="kabinet-leave" style={styles.gap}>
    <View style={styles.card}>
      {leave?.state === "READY" && leave.workYear && leave.remainingDays !== null ? <>
        <Text testID="kabinet-leave-left" style={styles.name}>{t("kabinet.leave.about", { days: leave.remainingDays, from: day(leave.workYear.from), to: day(leave.workYear.to) })}</Text>
        <Fact label={t("kabinet.leave.entitled")} value={leave.entitledDays === null ? null : t("kabinet.leave.days", { count: leave.entitledDays })} />
        <Fact label={t("kabinet.leave.used")} value={leave.usedDays === null ? null : t("kabinet.leave.days", { count: leave.usedDays })} />
        <Fact label={t("kabinet.leave.planned")} value={leave.plannedDays === null ? null : t("kabinet.leave.days", { count: leave.plannedDays })} />
        <Fact label={t("kabinet.leave.left")} value={t("kabinet.leave.days", { count: leave.remainingDays })} />
      </> : <Text style={timeStyles.body}>{leave?.eligibleFrom ? t("kabinet.today.leaveFrom", { date: day(leave.eligibleFrom) }) : t("kabinet.leave.aboutUnknown")}</Text>}
      {requestsAllowed && <Pressable testID="kabinet-leave-request" accessibilityRole="button" onPress={() => navigation.navigate("Main", { screen: "OwnRequests" })} style={[timeStyles.action, timeStyles.primary]}>
        <Text style={[timeStyles.actionText, timeStyles.primaryText]}>{t("kabinet.app.writeRequest")}</Text></Pressable>}
    </View>
    <Text accessibilityRole="header" style={styles.section}>{t("kabinet.teamLeave.title")}</Text>
    <Text style={timeStyles.caption}>{t("kabinet.teamLeave.lead", { who: team.unit.kind === "company" || !team.unit.name ? t("kabinet.teamLeave.company") : t("kabinet.teamLeave.unit", { name: team.unit.name }), until: day(team.to) })}</Text>
    {team.spans.length === 0 ? <TimeEmpty title={t("kabinet.teamLeave.none")} icon="calendar-outline" /> : team.spans.map(span => <View key={span.id} testID={`kabinet-team-leave-${span.id}`} style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.name}>{span.name}{span.me ? ` · ${t("kabinet.colleagues.you")}` : ""}</Text>
        {span.position && <Text style={timeStyles.caption}>{span.position}</Text>}
      </View>
      <View style={styles.side}>
        <Text style={styles.strong}>{span.from === span.to ? day(span.from) : `${day(span.from)} – ${day(span.to)}`}</Text>
        <Text style={timeStyles.caption}>{span.from <= team.today ? t("kabinet.teamLeave.now") : t("kabinet.leave.days", { count: span.days })}</Text>
      </View>
    </View>)}
    <Text style={timeStyles.caption}>{t("kabinet.teamLeave.onlyLeave")}</Text>
  </View>}</Waiting>
}

// ── Əməkdaşlar ──────────────────────────────────────────────────────────────────────────────────────────────

const fold = (value: string) => value.toLocaleLowerCase("az").replace(/ə/g, "e").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g")
function ColleaguesBody({ words }: { words: Words }) {
  const state = useSection(readKabinetColleagues)
  useEffect(() => { void state.load() }, [state.load])
  const [query, setQuery] = useState("")
  const { t, day } = words
  return <Waiting state={state} words={words}>{data => {
    const wanted = fold(query.trim())
    const people = data.people.filter(person => !wanted || fold([person.name, person.position, person.department].filter(Boolean).join(" ")).includes(wanted))
    const groups = new Map<string, typeof people>()
    for (const person of people) {
      const key = person.department ?? ""
      groups.set(key, [...(groups.get(key) ?? []), person])
    }
    const ordered = [...groups.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)))
    return <View testID="kabinet-colleagues" style={styles.gap}>
      <Text style={timeStyles.caption}>{t("kabinet.colleagues.about")}</Text>
      <TextInput testID="kabinet-colleagues-search" accessibilityLabel={t("kabinet.colleagues.search")} placeholder={t("kabinet.colleagues.search")} placeholderTextColor={timeColor.muted}
        value={query} onChangeText={setQuery} style={styles.input} autoCorrect={false} />
      {ordered.map(([department, members]) => <View key={department || "-"} style={styles.gap}>
        <Text accessibilityRole="header" style={styles.section}>{department || t("kabinet.colleagues.noDepartment")}</Text>
        {members.map(person => {
          const number = dialNumber(person.workPhone)
          return <View key={person.id} testID={`kabinet-colleague-${person.id}`} style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.name}>{person.name}{person.me ? ` · ${t("kabinet.colleagues.you")}` : ""}</Text>
              {person.position && <Text style={timeStyles.caption}>{person.position}</Text>}
              {person.onLeaveUntil && <Text style={styles.warn}>{t("kabinet.colleagues.onLeave", { date: day(person.onLeaveUntil) })}</Text>}
              <Text style={timeStyles.caption}>{person.workPhone ?? t("kabinet.colleagues.noPhone")}</Text>
            </View>
            {number && !person.me && <Pressable testID={`kabinet-colleague-call-${person.id}`} accessibilityRole="button" accessibilityLabel={`${t("kabinet.app.call")} ${person.name}`}
              onPress={() => void Linking.openURL(`tel:${number}`).catch(() => undefined)} style={timeStyles.action}>
              <Icon name="call-outline" size={20} color={timeColor.accent} /></Pressable>}
          </View>
        })}
      </View>)}
      {data.capped && <Text style={timeStyles.caption}>{t("kabinet.colleagues.capped")}</Text>}
      <Text style={timeStyles.caption}>{t("kabinet.colleagues.phoneNote")}</Text>
    </View>
  }}</Waiting>
}

// ── Rəhbərlər üçün ──────────────────────────────────────────────────────────────────────────────────────────

function ApprovalsBody({ words }: { words: Words }) {
  const state = useSection(readKabinetApprovals)
  useAutoRefresh(() => { void state.load(state.data !== null) })
  const [rejecting, setRejecting] = useState<string | null>(null), [why, setWhy] = useState(""), [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const { t, day, language } = words
  const period = (item: KabinetApproval) => item.unit === "HOURS" && item.startTime && item.endTime
    ? `${day(item.startDate)}, ${t("kabinet.app.approvalKindHours", { from: item.startTime, to: item.endTime })}`
    : item.startDate === item.endDate ? day(item.startDate) : `${day(item.startDate)} – ${day(item.endDate)}`
  const decide = async (item: KabinetApproval, decision: "APPROVED" | "REJECTED") => {
    if (saving) return
    setSaving(true); setNotice(null)
    try {
      const result = await decideKabinetApproval(officeAttendanceScope(), item.id, { decision, version: item.version, note: decision === "REJECTED" ? why : null })
      setRejecting(null); setWhy("")
      setNotice({ ok: true, text: String(t(result.passedToHr ? "kabinet.approvals.passedToHr" : decision === "APPROVED" ? "kabinet.approvals.approved" : "kabinet.approvals.rejected", { name: item.employeeName })) })
      await state.load(true)
    } catch (failure) {
      setNotice({ ok: false, text: refusalText(words, failure) })
      if ((failure as { code?: string })?.code === "MTM_ATTENDANCE_REQUEST_CHANGED") await state.load(true)
    } finally { setSaving(false) }
  }
  return <Waiting state={state} words={words}>{data => <View testID="kabinet-approvals" style={styles.gap}>
    <Text style={timeStyles.caption}>{t("kabinet.approvals.about")}</Text>
    {notice && <Text testID="kabinet-approvals-notice" accessibilityRole={notice.ok ? undefined : "alert"} style={notice.ok ? styles.ok : styles.error}>{notice.text}</Text>}
    {data.items.length === 0 ? <TimeEmpty title={t("kabinet.approvals.none")} /> : data.items.map(item => <View key={item.id} testID={`kabinet-approval-${item.id}`} style={styles.card}>
      <Text style={styles.name}>{item.employeeName}</Text>
      <Text style={styles.strong}>{named(item.names, language) ?? t(`kabinet.ask.kinds.${item.kind}`, { defaultValue: item.kind })} · {period(item)}</Text>
      {item.reason ? <Text style={timeStyles.body}>«{item.reason}»</Text> : null}
      {item.attachments > 0 && <Text style={timeStyles.caption}>{t("kabinet.approvals.attachments", { count: item.attachments })}</Text>}
      {item.passesToHr && <Text style={timeStyles.caption}>{t("kabinet.approvals.twoStep")}</Text>}
      {rejecting === item.id ? <View style={styles.gap}>
        <TextInput testID={`kabinet-approval-why-${item.id}`} accessibilityLabel={t("kabinet.approvals.why")} placeholder={t("kabinet.approvals.why")} placeholderTextColor={timeColor.muted}
          value={why} onChangeText={setWhy} editable={!saving} multiline maxLength={500} style={[styles.input, styles.multiline]} />
        <View style={styles.buttons}>
          <Pressable testID={`kabinet-approval-reject-send-${item.id}`} accessibilityRole="button" disabled={saving} onPress={() => void decide(item, "REJECTED")} style={[timeStyles.action, styles.danger]}>
            <Text style={[timeStyles.actionText, styles.dangerText]}>{t(saving ? "kabinet.approvals.saving" : "kabinet.approvals.reject")}</Text></Pressable>
          <Pressable testID={`kabinet-approval-cancel-${item.id}`} accessibilityRole="button" disabled={saving} onPress={() => { setRejecting(null); setWhy("") }} style={timeStyles.action}>
            <Text style={timeStyles.actionText}>{t("kabinet.approvals.cancel")}</Text></Pressable>
        </View>
      </View> : <View style={styles.buttons}>
        <Pressable testID={`kabinet-approval-approve-${item.id}`} accessibilityRole="button" disabled={saving} onPress={() => void decide(item, "APPROVED")} style={[timeStyles.action, timeStyles.primary]}>
          <Text style={[timeStyles.actionText, timeStyles.primaryText]}>{t("kabinet.approvals.approve")}</Text></Pressable>
        <Pressable testID={`kabinet-approval-reject-${item.id}`} accessibilityRole="button" disabled={saving} onPress={() => { setRejecting(item.id); setWhy(""); setNotice(null) }} style={timeStyles.action}>
          <Text style={timeStyles.actionText}>{t("kabinet.approvals.reject")}</Text></Pressable>
      </View>}
    </View>)}
    {data.more && <Text style={timeStyles.caption}>{t("kabinet.approvals.more")}</Text>}
  </View>}</Waiting>
}

function TeamBody({ words }: { words: Words }) {
  const state = useSection(readKabinetTeamToday)
  useAutoRefresh(() => { void state.load(state.data !== null) })
  const { t, language } = words
  return <Waiting state={state} words={words}>{data => <View testID="kabinet-team" style={styles.gap}>
    <Text style={timeStyles.caption}>{t("kabinet.team.about")}</Text>
    <View style={styles.card}>
      <Text testID="kabinet-team-arrived" style={styles.name}>{t("kabinet.team.arrived", { arrived: data.arrived, expected: data.expected })}</Text>
      <Text style={timeStyles.caption}>{[t("kabinet.team.late", { count: data.late }), t("kabinet.team.absent", { count: data.absent }), t("kabinet.team.notYet", { count: data.notYet }), t("kabinet.team.away", { count: data.away })].join(" · ")}</Text>
    </View>
    {data.people.length === 0 ? <TimeEmpty title={t("kabinet.team.nobody")} icon="people-outline" /> : data.people.map(person => <View key={person.id} testID={`kabinet-team-${person.id}`} style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.name}>{person.name}</Text>
        {person.position && <Text style={timeStyles.caption}>{person.position}</Text>}
      </View>
      <View style={styles.side}>
        <Text style={person.status === "absent" ? styles.error : styles.strong}>{person.status === "away" && person.away ? named(person.away, language)
          : t(`kabinet.team.status.${person.status}`, { time: hhmm(person.since, data.timezone) })}</Text>
        {person.late && <Text style={styles.warn}>{t("kabinet.team.lateBy", { minutes: minutesOf(person.lateSeconds) })}</Text>}
      </View>
    </View>)}
    <Text style={timeStyles.caption}>{t("kabinet.team.howCounted")}</Text>
  </View>}</Waiting>
}

// ── Elanlar və ad günləri ───────────────────────────────────────────────────────────────────────────────────

function NewsBody({ words }: { words: Words }) {
  const state = useSection(readKabinetNews)
  useEffect(() => { void state.load() }, [state.load])
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null)
  const { t, day } = words
  const toggle = async (hidden: boolean) => {
    if (busy) return
    setBusy(true); setProblem(null)
    try { await setKabinetBirthdayHidden(officeAttendanceScope(), hidden); await state.load(true) } catch (error) { setProblem(refusalText(words, error)) } finally { setBusy(false) }
  }
  return <Waiting state={state} words={words}>{news => <View testID="kabinet-news" style={styles.gap}>
    <Text style={timeStyles.caption}>{t("kabinet.news.about")}</Text>
    {news.announcements.length === 0 ? <TimeEmpty title={t("kabinet.news.noAnnouncements")} icon="megaphone-outline" />
      : news.announcements.map(one => <View key={one.id} testID={`kabinet-announcement-${one.id}`} style={[styles.card, one.pinned && styles.hot]}>
        <View style={styles.titleRow}>{one.pinned && <Icon name="pin" size={16} color={timeColor.amber} />}<Text style={[styles.name, styles.copy]}>{one.title}</Text></View>
        <Text style={timeStyles.caption}>{[one.pinned ? t("kabinet.news.pinned") : day(one.publishedAt.slice(0, 10)), one.department, one.author,
          one.showUntil ? t("kabinet.news.until", { date: day(one.showUntil) }) : null].filter(Boolean).join(" · ")}</Text>
        {one.body ? <Text style={styles.factValue}>{one.body}</Text> : null}
      </View>)}
    {news.birthdaysShown && <View style={styles.gap}>
      <Text accessibilityRole="header" style={styles.section}>{t("kabinet.news.birthdays")}</Text>
      {news.birthdays.length === 0 ? <Text style={timeStyles.caption}>{t("kabinet.news.noBirthdays")}</Text>
        : news.birthdays.map(person => <View key={person.agentId} testID={`kabinet-birthday-${person.agentId}`} style={styles.row}>
          <Icon name="gift-outline" size={22} color={person.inDays === 0 ? timeColor.amber : timeColor.accent} />
          <View style={styles.copy}>
            <Text style={styles.name}>{person.me ? t("kabinet.news.you", { name: person.name }) : person.name}</Text>
            {(person.position || person.department) && <Text style={timeStyles.caption}>{[person.position, person.department].filter(Boolean).join(" · ")}</Text>}
          </View>
          <Text style={person.inDays === 0 ? styles.warn : styles.strong}>{person.inDays === 0 ? t("kabinet.news.birthdayToday")
            : person.inDays === 1 ? t("kabinet.news.birthdayTomorrow") : day(person.date)}</Text>
        </View>)}
      {news.myBirthday.known && <View testID="kabinet-own-birthday" style={styles.card}>
        <Text style={timeStyles.caption}>{news.myBirthday.hidden ? t("kabinet.news.ownHidden") : t("kabinet.news.ownShown")}</Text>
        <Pressable testID="kabinet-own-birthday-toggle" accessibilityRole="button" disabled={busy} onPress={() => void toggle(!news.myBirthday.hidden)} style={timeStyles.action}>
          <Text style={timeStyles.actionText}>{news.myBirthday.hidden ? t("kabinet.news.showMine") : t("kabinet.news.hideMine")}</Text>
        </Pressable>
      </View>}
    </View>}
    {problem && <Text accessibilityRole="alert" style={styles.error}>{problem}</Text>}
  </View>}</Waiting>
}

/** One section of «Kabinetim», opened from its tile on Time's first screen. */
export default function KabinetSectionScreen({ route }: { route: { params?: { section?: KabinetSection; topic?: FileTopic } } }) {
  const words = useKabinetWords(), top = useHeaderTop(), page = useRef<ScrollView>(null)
  // The next question starts at its first line, not where the last one was left.
  const toTop = useCallback(() => page.current?.scrollTo?.({ y: 0, animated: false }), [])
  const navigation = useNavigation()
  const section: KabinetSection = route.params?.section && route.params.section in TITLES ? route.params.section : "sign"
  return <View style={timeStyles.screen}>
    <LightScreenStatusBar />
    <View style={[styles.header, { paddingTop: top }]}>
      <Pressable testID="kabinet-section-back" accessibilityRole="button" accessibilityLabel={words.t("kabinet.app.back")} onPress={() => navigation.goBack()} style={styles.back}>
        <Icon name="chevron-back" size={22} color={timeColor.accent} /><Text style={timeStyles.actionText}>{words.t("kabinet.pageTitle")}</Text>
      </Pressable>
      <Text accessibilityRole="header" testID="kabinet-section-title" style={timeStyles.title}>{words.t(TITLES[section])}</Text>
    </View>
    <ScrollView ref={page} keyboardShouldPersistTaps="handled" contentContainerStyle={[timeStyles.content, styles.bottom]}>
      {section === "sign" || section === "docs" ? <DocumentsBody words={words} mine={section === "docs"} />
        : section === "me" ? <MeBody words={words} />
        : section === "file" ? <KabinetFileBody words={words} topic={route.params?.topic} toTop={toTop} onClose={() => navigation.goBack()} refusal={failure => refusalText(words, failure)} />
          : section === "tabel" ? <TabelBody words={words} /> : section === "pay" ? <PayBody words={words} /> : section === "certificates" ? <CertificatesBody words={words} />
            : section === "leave" ? <LeaveBody words={words} />
              : section === "colleagues" ? <ColleaguesBody words={words} />
                : section === "approvals" ? <ApprovalsBody words={words} />
                  : section === "news" ? <NewsBody words={words} />
                    : <TeamBody words={words} />}
    </ScrollView>
  </View>
}

const styles = themed(() => StyleSheet.create({
  header: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 20, paddingBottom: 12, gap: 6 },
  back: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" },
  bottom: { paddingBottom: 40 },
  gap: { gap: 12 },
  card: { backgroundColor: timeColor.surface, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: timeColor.line },
  hot: { backgroundColor: timeColor.amberSoft, borderColor: timeColor.amberSoft },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: timeColor.line },
  copy: { flex: 1, gap: 2 },
  side: { alignItems: "flex-end", gap: 2, maxWidth: "45%" },
  name: { color: timeColor.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  strong: { color: timeColor.ink, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  section: { ...timeStyles.sectionTitle, fontSize: 17, lineHeight: 23 },
  fact: { gap: 2 },
  factLabel: { color: timeColor.muted, fontSize: 13, lineHeight: 18 },
  factValue: { color: timeColor.ink, fontSize: 16, lineHeight: 22 },
  warn: { color: timeColor.amber, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  error: { color: timeColor.danger, fontSize: 15, lineHeight: 22 },
  ok: { color: timeColor.accent, fontSize: 15, lineHeight: 22, fontWeight: "700" },
  input: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: timeColor.line, backgroundColor: timeColor.surface, color: timeColor.ink, fontSize: 16 },
  multiline: { minHeight: 96, paddingVertical: 12, textAlignVertical: "top" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  danger: { backgroundColor: timeColor.dangerSoft },
  dangerText: { color: timeColor.danger },
  monthRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  monthTitle: { flex: 1, textAlign: "center" },
  payCard: { backgroundColor: timeColor.soft, borderColor: timeColor.soft, gap: 4 },
  paySum: { color: timeColor.ink, fontSize: 32, lineHeight: 40, fontWeight: "700" },
  payLine: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  payLineNext: { paddingTop: 10, borderTopWidth: 1, borderColor: timeColor.line },
  payHow: { gap: 4, paddingTop: 4 },
  choice: { padding: 12 },
  chosen: { borderColor: timeColor.accent },
  choiceRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  choiceIcon: { width: 44, height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: timeColor.soft },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
}))
