import { TimeText as Text } from "../../attendance/ui/TimeText"
import { timeColor, timeStyles } from "../../attendance/ui/TimeUI"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View, type KeyboardTypeOptions } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import PhotoCaptureModal from "../../components/PhotoCaptureModal"
import { officeAttendanceScope } from "../../services/attendance-session-guard"
import {
  FILE_CHILDREN_MAX, FILE_DOC_KINDS, fileProblem, keepKabinetFileAnswer, keepKabinetFilePhoto, photoSides, readKabinetFileQuestions, sendKabinetFile, startKabinetFileChange,
  withdrawKabinetFileChange, type FileAnswer, type FileDocKind, type FilePhotoSide, type FileQuestion, type FileTopic, type KabinetFileRequest,
} from "../../services/kabinet-file"
import { formatLocalizedDate } from "../../lib/format-localized-date"
import { themed } from "../../theme/fieldTheme"
import type { useKabinetWords } from "./KabinetScreen"

type Words = ReturnType<typeof useKabinetWords>
type Place = "intro" | "summary" | "sent" | number
type Problem = { field: string; why: string } | null

const QUESTION_ICON: Record<FileQuestion, string> = {
  photos: "camera-outline", name: "person-outline", numbers: "card-outline", address: "home-outline", emergency: "call-outline", family: "people-outline",
  education: "school-outline", military: "shield-outline", account: "wallet-outline",
}
export const TOPIC_ICON: Record<FileTopic, string> = {
  document: "card-outline", address: "home-outline", emergency: "call-outline", family: "people-outline", education: "school-outline", account: "wallet-outline", military: "shield-outline",
}
const said = (value: unknown) => value === null || value === undefined ? "" : String(value)

/** Where the person goes on: the first question without an answer, or the last look. */
export function filePlaceOf(request: KabinetFileRequest): Place {
  if (request.state === "sent") return "sent"
  if (request.state === "asked" && request.origin === "hr" && !request.answered.length) return "intro"
  const left = request.questions.findIndex(question => !request.answered.includes(question))
  return left < 0 ? "summary" : left
}

/**
 * What HR ask for the person's own file, one question on the screen, with where the answer is found beside it (owner,
 * 2026-12-29, mock docs/mockups/personnel-self-file of leaddrive-v2). Every answer is kept as it is given; the server says
 * what is wrong with one, at its field. The same screen reports a change of one's own («Nəsə dəyişib?»).
 */
export default function KabinetFileBody({ words, topic, toTop, onClose, refusal }: {
  words: Words; /** Reported by the person: which thing changed. */ topic?: FileTopic; toTop: () => void; onClose: () => void; refusal: (failure: unknown) => string
}) {
  const { t, day } = words
  const [request, setRequest] = useState<KabinetFileRequest | null>(null), [changeable, setChangeable] = useState<FileTopic[] | null>(null), [failed, setFailed] = useState<string | null>(null)
  const [place, setPlaceState] = useState<Place>("intro"), [fromSummary, setFromSummary] = useState(false)
  const [drafts, setDrafts] = useState<Partial<Record<FileQuestion, FileAnswer>>>({}), touched = useRef(new Set<FileQuestion>())
  const [problem, setProblem] = useState<Problem>(null), [message, setMessage] = useState<string | null>(null), [busy, setBusy] = useState(false), [camera, setCamera] = useState<FilePhotoSide | null>(null), [taken, setTaken] = useState<readonly FilePhotoSide[]>([])
  const mounted = useRef(true), working = useRef(false)
  const setPlace = useCallback((next: Place) => { setPlaceState(next); toTop() }, [toTop])
  const take = useCallback((next: KabinetFileRequest, at?: Place) => { setRequest(next); setChangeable(null); setPlace(at ?? filePlaceOf(next)) }, [setPlace])

  /** One request to the server at a time: a second tap waits for the first answer. */
  const work = async (run: (scope: string) => Promise<void>, failure: (error: unknown) => void) => {
    if (working.current) return
    working.current = true; setBusy(true); setMessage(null)
    try { await run(officeAttendanceScope()) } catch (error) { if (mounted.current) failure(error) } finally { working.current = false; if (mounted.current) setBusy(false) }
  }
  const start = (which: FileTopic) => work(async scope => { const next = await startKabinetFileChange(scope, which); if (mounted.current) take(next, 0) }, error => setFailed(refusal(error)))
  const load = async () => {
    setFailed(null)
    try {
      const now = await readKabinetFileQuestions(officeAttendanceScope())
      if (!mounted.current) return
      if (now.request) take(now.request)
      else if (topic && now.changeable.includes(topic)) await start(topic)
      else setChangeable(now.changeable)
    } catch (error) { if (mounted.current) setFailed(refusal(error)) }
  }
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false } }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const draftOf = (question: FileQuestion): FileAnswer => drafts[question] ?? request?.values[question] ?? {}
  const change = (question: FileQuestion, patch: FileAnswer) => {
    setDrafts(all => ({ ...all, [question]: { ...(all[question] ?? request?.values[question] ?? {}), ...patch } }))
    touched.current.add(question); setProblem(null); setMessage(null)
  }
  const refused = (error: unknown) => {
    const at = fileProblem(error)
    if (at) { setProblem({ field: at.field, why: at.why }); return }
    setProblem(null)
    setMessage((error as { code?: string })?.code === "MTM_ATTENDANCE_FILE_INVALID" ? String(t((error as { problem?: string }).problem === "TOO_LARGE" ? "kabinet.file.photoLarge" : "kabinet.file.photoProblem")) : refusal(error))
  }
  /** Keep what is on the screen. A secret left alone is not sent: the one given before stays. */
  const keep = async (scope: string, now: KabinetFileRequest, question: FileQuestion) => {
    const draft: FileAnswer = { ...draftOf(question) }
    if (question === "numbers") for (const key of ["fin", "docNumber"] as const) { if (!draft[key] && now.masked[key]) delete draft[key]; else draft[key] = draft[key] ?? "" }
    if (question === "account" && !draft.iban) { if (now.masked.iban) delete draft.iban; else draft.iban = "" }
    if (question === "photos") draft.docKind = draft.docKind ?? now.docKind
    const next = await keepKabinetFileAnswer(scope, question, draft)
    touched.current.delete(question)
    if (mounted.current) { setRequest(next); setDrafts(all => { const rest = { ...all }; delete rest[question]; return rest }) }
  }
  const next = (now: KabinetFileRequest, index: number) => work(async scope => {
    await keep(scope, now, now.questions[index]!)
    if (!mounted.current) return
    setProblem(null)
    if (fromSummary || index === now.questions.length - 1) { setFromSummary(false); setPlace("summary") } else setPlace(index + 1)
  }, refused)
  const later = (now: KabinetFileRequest, index: number) => {
    const question = now.questions[index]!
    // What is on the screen is kept if it is an answer; half of one is asked again.
    if (!touched.current.has(question)) { onClose(); return }
    void work(async scope => { await keep(scope, now, question).catch(() => {}); if (mounted.current) onClose() }, () => onClose())
  }
  const send = (now: KabinetFileRequest) => work(async scope => { const done = await sendKabinetFile(scope); if (mounted.current) take(done, "sent") }, error => {
    const at = now.questions.findIndex(question => (error as { problem?: string })?.problem === `${question}:unanswered`)
    if (at >= 0) { setFromSummary(true); setPlace(at) } else setMessage(refusal(error))
  })
  const withdraw = () => work(async scope => { await withdrawKabinetFileChange(scope); if (mounted.current) onClose() }, error => setMessage(refusal(error)))
  const photo = (side: FilePhotoSide, path: string) => {
    setCamera(null); setProblem(null)
    void work(async scope => { const kept = await keepKabinetFilePhoto(scope, side, path); touched.current.add("photos"); if (mounted.current) { setRequest(kept); setTaken(all => [...all, side]) } }, refused)
  }

  const button = (label: string, id: string, onPress: () => void, kind: "main" | "plain" | "quiet" = "plain") => <Pressable key={id} testID={id} accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
    onPress={onPress} style={({ pressed }) => [timeStyles.action, kind === "main" && timeStyles.primary, kind === "quiet" && styles.quiet, busy && timeStyles.disabled, pressed && timeStyles.pressed]}>
    <Text style={[timeStyles.actionText, kind === "main" && timeStyles.primaryText, kind === "quiet" && styles.quietText]}>{label}</Text></Pressable>
  const back = button(t("kabinet.file.close"), "kabinet-file-close", onClose)
  const alert = message ? <Text testID="kabinet-file-problem" accessibilityRole="alert" style={styles.error}>{message}</Text> : null

  if (failed) return <View style={styles.gap}><Text testID="kabinet-file-error" accessibilityRole="alert" style={styles.error}>{failed}</Text>{button(t("kabinet.retry"), "kabinet-file-retry", () => void load())}{back}</View>
  if (changeable) return <View style={styles.gap}><Text style={timeStyles.caption}>{t("kabinet.file.nothingAsked")}</Text><FileChanges words={words} topics={changeable} disabled={busy} onPick={which => void start(which)} />{back}</View>
  if (!request) return <ActivityIndicator color={timeColor.accent} />

  if (place === "intro") return <View testID="kabinet-file-intro" style={styles.gap}>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.question}>{t("kabinet.file.hotAsked")}</Text>
      <Text style={styles.text}>{t("kabinet.file.why")}</Text>
      {request.dueOn && <Text style={styles.strong}>{t("kabinet.file.until", { date: day(request.dueOn) })}</Text>}
    </View>
    <View style={styles.card}>
      <Text style={styles.strong}>{t("kabinet.file.keep")}</Text>
      {request.questions.some(question => question === "photos" || question === "numbers" || question === "name") && <Hold icon="card-outline" label={t("kabinet.file.keepDocument")} />}
      {request.questions.includes("account") && <Hold icon="wallet-outline" label={t("kabinet.file.keepBank")} />}
      {request.questions.includes("education") && <Hold icon="school-outline" label={t("kabinet.file.keepDiploma")} />}
      <Text style={timeStyles.caption}>{t("kabinet.file.seen")}</Text>
    </View>
    {button(t("kabinet.file.start", { count: request.questions.length }), "kabinet-file-start", () => setPlace(0), "main")}{back}
  </View>

  if (place === "sent") return <View testID="kabinet-file-sent" style={styles.gap}>
    <View style={styles.card}><Icon name="paper-plane-outline" size={36} color={timeColor.accent} /><Text accessibilityRole="header" style={styles.question}>{t("kabinet.file.sentTitle")}</Text><Text style={styles.text}>{t("kabinet.file.sentText")}</Text>{alert}</View>
    {back}{button(t("kabinet.file.change"), "kabinet-file-change", () => setPlace("summary"), "quiet")}
    {request.origin === "self" && button(t("kabinet.file.withdraw"), "kabinet-file-withdraw", () => void withdraw(), "quiet")}
  </View>

  if (place === "summary") return <View testID="kabinet-file-summary" style={styles.gap}>
    <Text accessibilityRole="header" style={styles.question}>{t("kabinet.file.summary")}</Text>
    {request.questions.map((question, index) => <Pressable key={question} testID={`kabinet-file-row-${question}`} accessibilityRole="button" disabled={busy} onPress={() => { setFromSummary(true); setProblem(null); setPlace(index) }}
      style={({ pressed }) => [styles.card, styles.row, pressed && timeStyles.pressed]}>
      <View style={styles.icon}><Icon name={QUESTION_ICON[question]} size={22} color={timeColor.accent} /></View>
      <View style={styles.copy}><Text style={styles.strong}>{t(`kabinet.file.questions.questions.${question}`)}</Text><Text style={timeStyles.caption}>{answerLine(words, question, request)}</Text></View>
      <Icon name="chevron-forward" size={20} color={timeColor.muted} />
    </Pressable>)}
    {alert}
    {request.state === "sent" ? back : button(t(busy ? "kabinet.file.sending" : "kabinet.file.send"), "kabinet-file-send", () => void send(request), "main")}
    {request.state === "sent" ? null : request.origin === "self" ? button(t("kabinet.file.withdraw"), "kabinet-file-withdraw", () => void withdraw(), "quiet") : button(t("kabinet.file.later"), "kabinet-file-later", onClose, "quiet")}
  </View>

  const index = place, question = request.questions[index]!, total = request.questions.length, why = request.returned[question]
  const passport = question === "numbers" && request.docKind === "passport", name = passport ? "numbersPassport" : question
  return <View testID={`kabinet-file-${question}`} style={styles.gap}>
    <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><View style={[styles.done, { width: `${((index + 1) / total) * 100}%` }]} /></View>
    <View style={styles.card}>
      <Text style={styles.step}>{t("kabinet.file.step", { step: index + 1, total })}</Text>
      {why && <Text testID="kabinet-file-why" style={styles.why}>{t("kabinet.file.returnedWhy", { reason: why.note ?? t(`kabinet.file.questions.reasons.${why.reason}`, { defaultValue: t("kabinet.file.questions.reasons.other") }) })}</Text>}
      <Text accessibilityRole="header" style={styles.question}>{t(`kabinet.file.q.${name}`)}</Text>
      <Text style={timeStyles.caption}>{t(`kabinet.file.h.${name}`)}</Text>
      <Fields key={question} words={words} question={question} request={request} draft={draftOf(question)} problem={problem} busy={busy} retake={why ? photoSides(request.docKind).filter(side => !taken.includes(side)) : []} onChange={patch => change(question, patch)} onCamera={setCamera} />
      {alert}
    </View>
    {button(t(busy ? "kabinet.file.saving" : fromSummary || index === total - 1 ? "kabinet.file.finish" : "kabinet.file.next"), "kabinet-file-next", () => void next(request, index), "main")}
    {index > 0 && !fromSummary && button(t("kabinet.file.previous"), "kabinet-file-previous", () => { setProblem(null); setMessage(null); setPlace(index - 1) }, "quiet")}
    {button(t("kabinet.file.later"), "kabinet-file-later", () => later(request, index), "quiet")}
    <PhotoCaptureModal visible={camera !== null} onClose={() => setCamera(null)} onPhotoTaken={path => { if (camera) photo(camera, path) }} />
  </View>
}

function Hold({ icon, label }: { icon: string; label: string }) {
  return <View style={styles.row}><View style={styles.icon}><Icon name={icon} size={22} color={timeColor.accent} /></View><Text style={[styles.text, styles.copy]}>{label}</Text></View>
}

/** «Nəsə dəyişib?»: what the person may report themselves. */
export function FileChanges({ words, topics, disabled, onPick }: { words: Words; topics: readonly FileTopic[]; disabled?: boolean; onPick: (topic: FileTopic) => void }) {
  const { t } = words
  return <View testID="kabinet-file-changes" style={styles.card}>
    <Text accessibilityRole="header" style={styles.strong}>{t("kabinet.file.changedTitle")}</Text>
    <Text style={timeStyles.caption}>{t("kabinet.file.changedText")}</Text>
    {topics.map(topic => <Pressable key={topic} testID={`kabinet-file-change-${topic}`} accessibilityRole="button" disabled={disabled} onPress={() => onPick(topic)} style={({ pressed }) => [styles.row, styles.choice, pressed && timeStyles.pressed]}>
      <View style={styles.icon}><Icon name={TOPIC_ICON[topic]} size={22} color={timeColor.accent} /></View><Text style={[styles.strong, styles.copy]}>{t(`kabinet.file.questions.topics.${topic}`)}</Text><Icon name="chevron-forward" size={20} color={timeColor.muted} />
    </Pressable>)}
  </View>
}

/** The answer in a line, for the last look. A secret is its mask. */
function answerLine({ t, fullDay }: Words, question: FileQuestion, request: KabinetFileRequest): string {
  if (!request.answered.includes(question)) return t("kabinet.file.notAnswered")
  const v = request.values[question] ?? {}, date = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? fullDay(value) : null
  const pick = (group: string, value: unknown) => typeof value === "string" && value ? String(t(`kabinet.dossier.${group}.${value}`, { defaultValue: value })) : null
  const parts: Array<string | null> = question === "photos" ? [t("kabinet.file.photosDone", { count: photoSides(request.docKind).filter(side => request.photos[side]).length })]
    : question === "name" ? [said(v.legalName), date(v.birthDate)] : question === "numbers" ? [request.masked.fin, request.masked.docNumber, date(v.docExpiresOn)]
      : question === "address" ? [said(v.registered), v.same ? null : said(v.living)] : question === "emergency" ? [said(v.name), said(v.relation), said(v.phone)]
        : question === "family" ? [pick("marital", v.maritalStatus), Array.isArray(v.children) && v.children.length ? t("kabinet.file.children", { count: v.children.length }) : null]
          : question === "education" ? [said(v.institution), said(v.graduatedYear)] : question === "military" ? [pick("military", v.status)] : [request.masked.iban, said(v.bank)]
  return parts.filter(Boolean).join(", ")
}

type FieldsProps = { words: Words; question: FileQuestion; request: KabinetFileRequest; draft: FileAnswer; problem: Problem; busy: boolean; /** Sides HR could not read: no tick until they are taken again. */ retake: readonly FilePhotoSide[]; onChange: (patch: FileAnswer) => void; onCamera: (side: FilePhotoSide) => void }
/** The fields of one question. */
function Fields({ words, question, request, draft, problem, busy, retake, onChange, onCamera }: FieldsProps) {
  const { t } = words, optional = t("kabinet.file.optional")
  const wrong = (field: string) => problem?.field === field ? String(t(`kabinet.file.questions.problems.${problem.why}`, { defaultValue: t("kabinet.file.questions.problems.REQUIRED") })) : null
  const field = (key: string, label: string, over: { hint?: string | null; placeholder?: string; keyboard?: KeyboardTypeOptions; max?: number; lines?: boolean; capitals?: "characters" | "words"; value?: string; onText?: (value: string) => void; at?: string } = {}) => {
    const at = over.at ?? key, bad = wrong(at)
    return <View key={at} style={styles.field}><Text style={styles.label}>{label}</Text>
      <TextInput testID={`kabinet-file-${at}`} accessibilityLabel={label} value={over.value ?? said(draft[key])} onChangeText={over.onText ?? (value => onChange({ [key]: value }))} placeholder={over.placeholder} placeholderTextColor={timeColor.muted}
        keyboardType={over.keyboard} maxLength={over.max ?? 200} multiline={over.lines} autoCapitalize={over.capitals ?? "sentences"} autoCorrect={false} autoComplete="off" importantForAutofill="no" style={[styles.input, over.lines && styles.lines, bad ? styles.bad : null]} />
      {bad ? <Text testID={`kabinet-file-${at}-problem`} accessibilityRole="alert" style={styles.error}>{bad}</Text> : over.hint ? <Text style={timeStyles.caption}>{over.hint}</Text> : null}</View>
  }
  const date = (key: string, label: string, over: { value?: string; onDay?: (value: string) => void; at?: string } = {}) => <View key={over.at ?? key} style={styles.field}><Text style={styles.label}>{label}</Text>
    <DayParts words={words} testID={`kabinet-file-${over.at ?? key}`} label={label} value={over.value ?? said(draft[key])} bad={!!wrong(over.at ?? key)} onChange={over.onDay ?? (value => onChange({ [key]: value }))} />
    {wrong(over.at ?? key) ? <Text testID={`kabinet-file-${over.at ?? key}-problem`} accessibilityRole="alert" style={styles.error}>{wrong(over.at ?? key)}</Text> : null}</View>
  const chips = <T extends string>(key: string, values: readonly T[], label: (value: T) => string, over: { value?: T | null; onPick?: (value: T) => void } = {}) => <View key={key} style={styles.field}>
    <View style={styles.chips} testID={`kabinet-file-${key}-choice`}>{values.map(value => { const on = (over.value === undefined ? draft[key] : over.value) === value
      return <Pressable key={value} testID={`kabinet-file-${key}-${value}`} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => over.onPick ? over.onPick(value) : onChange({ [key]: value })} style={[styles.chip, on && styles.chipOn]}><Text style={[styles.chipText, on && styles.chipTextOn]}>{label(value)}</Text></Pressable> })}</View>
    {wrong(key) && key !== "relation" ? <Text testID={`kabinet-file-${key}-problem`} accessibilityRole="alert" style={styles.error}>{wrong(key)}</Text> : null}</View>
  const own = (group: string) => (value: string) => String(t(`kabinet.dossier.${group}.${value}`))

  if (question === "photos") {
    const kind = (draft.docKind as FileDocKind | undefined) ?? request.docKind
    return <><View style={styles.shots}>{photoSides(kind).map(side => { const kept = request.photos[side] && !retake.includes(side), again = request.photos[side], label = t(kind === "passport" ? "kabinet.file.questions.sides.passport" : `kabinet.file.questions.sides.${side}`)
      return <Pressable key={side} testID={`kabinet-file-photo-${side}`} accessibilityRole="button" accessibilityLabel={`${label}. ${t(again ? "kabinet.file.photoAgain" : "kabinet.file.photoTake")}`} disabled={busy} onPress={() => onCamera(side)} style={({ pressed }) => [styles.shot, kept && styles.shotKept, wrong(side) ? styles.bad : null, pressed && timeStyles.pressed]}>
        <Icon name={kept ? "checkmark-circle" : "camera-outline"} size={34} color={timeColor.accent} /><Text style={[styles.strong, styles.centre]}>{label}</Text>
        <Text style={[timeStyles.caption, styles.centre]}>{busy ? t("kabinet.file.photoSending") : kept ? `${t("kabinet.file.photoDone")}. ${t("kabinet.file.photoAgain")}` : t(again ? "kabinet.file.photoAgain" : "kabinet.file.photoTake")}</Text></Pressable> })}</View>
      {(["front", "back"] as const).map(side => wrong(side) ? <Text key={side} testID={`kabinet-file-${side}-problem`} accessibilityRole="alert" style={styles.error}>{`${t(kind === "passport" ? "kabinet.file.questions.sides.passport" : `kabinet.file.questions.sides.${side}`)}: ${wrong(side)}`}</Text> : null)}
      <Text style={styles.label}>{t("kabinet.file.documentKind")}</Text>{chips("docKind", FILE_DOC_KINDS, own("docKinds"), { value: kind })}</>
  }
  if (question === "name") return <>{field("legalName", t("kabinet.file.legalName"), { capitals: "words" })}{date("birthDate", t("kabinet.file.birthDate"))}</>
  if (question === "numbers") {
    const passport = request.docKind === "passport", kept = (value: string | null) => value ? t("kabinet.file.keptSecret", { value }) : null
    return <>{!passport && <SampleCard words={words} />}{!passport && field("fin", t("kabinet.file.fin"), { max: 7, capitals: "characters", hint: kept(request.masked.fin), placeholder: request.masked.fin ? "" : "XXXXXXX" })}
      {field("docNumber", t("kabinet.file.docNumber"), { max: 40, capitals: "characters", hint: kept(request.masked.docNumber), placeholder: request.masked.docNumber ? "" : t("kabinet.file.docNumberExample") })}{date("docExpiresOn", `${t("kabinet.file.docExpiresOn")} (${optional})`)}</>
  }
  if (question === "address") return <>{field("registered", t("kabinet.file.registered"), { lines: true, max: 500, placeholder: t("kabinet.file.addressExample") })}
    <Pressable testID="kabinet-file-same" accessibilityRole="checkbox" accessibilityState={{ checked: draft.same !== false }} onPress={() => onChange({ same: draft.same === false })} style={[styles.row, styles.tick]}><Icon name={draft.same !== false ? "checkbox" : "square-outline"} size={26} color={timeColor.accent} /><Text style={[styles.text, styles.copy]}>{t("kabinet.file.same")}</Text></Pressable>
    {draft.same === false && field("living", t("kabinet.file.living"), { lines: true, max: 500, placeholder: t("kabinet.file.addressExample") })}</>
  if (question === "emergency") {
    const near = ["spouse", "mother", "father"] as const, relation = said(draft.relation), picked = near.find(one => t(`kabinet.file.who.${one}`) === relation), other = draft.relationOther === true || (!!relation && !picked)
    return <>{chips("relation", [...near, "other"] as const, value => t(`kabinet.file.who.${value}`), { value: other ? "other" : picked ?? null, onPick: value => onChange(value === "other" ? { relationOther: true, relation: picked ? "" : relation } : { relationOther: false, relation: t(`kabinet.file.who.${value}`) }) })}
      {other ? field("relation", t("kabinet.file.whoOther"), { max: 80 }) : wrong("relation") ? <Text testID="kabinet-file-relation-problem" accessibilityRole="alert" style={styles.error}>{wrong("relation")}</Text> : null}
      {field("name", t("kabinet.file.emergencyName"), { capitals: "words" })}{field("phone", t("kabinet.file.emergencyPhone"), { keyboard: "phone-pad", max: 40, placeholder: "050 000 00 00" })}</>
  }
  if (question === "family") {
    const children = (Array.isArray(draft.children) ? draft.children : []) as Array<{ name?: string; birthDate?: string }>, set = (at: number, patch: FileAnswer) => onChange({ children: children.map((child, index) => index === at ? { ...child, ...patch } : child) })
    return <>{chips("maritalStatus", ["single", "married", "divorced", "widowed"] as const, own("marital"))}
      {children.map((child, index) => <View key={index} style={styles.child}>{field("name", t("kabinet.file.childName"), { at: `children.${index}.name`, value: child.name ?? "", onText: name => set(index, { name }), capitals: "words" })}
        {date("birthDate", t("kabinet.file.childBirth"), { at: `children.${index}.birthDate`, value: child.birthDate ?? "", onDay: birthDate => set(index, { birthDate }) })}
        <Pressable testID={`kabinet-file-child-${index}-remove`} accessibilityRole="button" onPress={() => onChange({ children: children.filter((_, at) => at !== index) })} style={styles.quiet}><Text style={styles.quietText}>{t("kabinet.file.removeChild")}</Text></Pressable></View>)}
      {children.length < FILE_CHILDREN_MAX && <Pressable testID="kabinet-file-add-child" accessibilityRole="button" onPress={() => onChange({ children: [...children, { name: "", birthDate: "" }] })} style={timeStyles.action}><Text style={timeStyles.actionText}>{t("kabinet.file.addChild")}</Text></Pressable>}</>
  }
  if (question === "education") return <>{chips("level", ["secondary", "vocational", "bachelor", "master", "doctorate", "other"] as const, own("educationLevels"))}{field("institution", t("kabinet.file.institution"))}
    {field("speciality", `${t("kabinet.file.speciality")} (${optional})`)}{field("graduatedYear", t("kabinet.file.graduatedYear"), { keyboard: "number-pad", max: 4, placeholder: "2016" })}</>
  if (question === "military") return <>{chips("status", ["liable", "not_liable"] as const, own("military"))}{draft.status === "liable" && <>{field("ticketNumber", `${t("kabinet.file.ticketNumber")} (${optional})`, { max: 60, capitals: "characters" })}{field("rank", `${t("kabinet.file.rank")} (${optional})`, { max: 80 })}</>}</>
  return <>{field("iban", t("kabinet.file.iban"), { lines: true, max: 60, capitals: "characters", hint: request.masked.iban ? t("kabinet.file.keptSecret", { value: request.masked.iban }) : null, placeholder: request.masked.iban ? "" : "AZ00 XXXX 0000 0000 0000 0000 0000" })}{field("bank", `${t("kabinet.file.bank")} (${optional})`, { max: 120 })}</>
}

/**
 * A day as a person says it: the day, the month by its name, the year. A calendar opened on this month is a long way to a
 * birthday thirty years ago. Half a date is «not a day», never an empty field.
 */
function DayParts({ words, testID, label, value, bad, onChange }: { words: Words; testID: string; label: string; value: string; bad: boolean; onChange: (value: string) => void }) {
  const { t, language } = words, [open, setOpen] = useState(false)
  // What is typed stays as it is typed: «2» on the way to «28» is not turned into «02».
  const [parts, setParts] = useState(() => { const [year = "", month = "", day = ""] = value.split("-"); return { day: day.replace(/^0/, ""), month, year } })
  const months = useMemo(() => Array.from({ length: 12 }, (_, index) => formatLocalizedDate(`2026-${String(index + 1).padStart(2, "0")}-15T12:00:00.000Z`, language, { month: "long", timeZone: "UTC" })), [language])
  const digits = (typed: string, max: number) => typed.replace(/\D/g, "").slice(0, max)
  const set = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch }
    setParts(next); onChange(next.day || next.month || next.year ? `${next.year}-${next.month}-${next.day ? next.day.padStart(2, "0") : ""}` : "")
  }
  return <View style={styles.field}>
    <View style={styles.date}>
      <TextInput testID={`${testID}-day`} accessibilityLabel={`${label}: ${t("kabinet.file.day")}`} keyboardType="number-pad" maxLength={2} placeholder={t("kabinet.file.day")} placeholderTextColor={timeColor.muted} value={parts.day} onChangeText={typed => set({ day: digits(typed, 2) })} style={[styles.input, styles.datePart, bad ? styles.bad : null]} />
      <Pressable testID={`${testID}-month`} accessibilityRole="button" accessibilityLabel={`${label}: ${t("kabinet.file.month")}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[styles.input, styles.month, bad ? styles.bad : null]}>
        <Text style={[styles.monthText, !parts.month && styles.empty]} numberOfLines={1}>{parts.month ? months[Number(parts.month) - 1] : t("kabinet.file.month")}</Text><Icon name={open ? "chevron-up" : "chevron-down"} size={18} color={timeColor.muted} /></Pressable>
      <TextInput testID={`${testID}-year`} accessibilityLabel={`${label}: ${t("kabinet.file.year")}`} keyboardType="number-pad" maxLength={4} placeholder={t("kabinet.file.year")} placeholderTextColor={timeColor.muted} value={parts.year} onChangeText={typed => set({ year: digits(typed, 4) })} style={[styles.input, styles.datePart, bad ? styles.bad : null]} />
    </View>
    {open && <View style={styles.chips}>{months.map((name, index) => { const key = String(index + 1).padStart(2, "0"), on = parts.month === key
      return <Pressable key={key} testID={`${testID}-month-${key}`} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { set({ month: key }); setOpen(false) }} style={[styles.chip, on && styles.chipOn]}><Text style={[styles.chipText, on && styles.chipTextOn]}>{name}</Text></Pressable> })}</View>}
  </View>
}

/** Where on the card the two numbers are. A drawing of nobody's document. */
function SampleCard({ words: { t } }: { words: Words }) {
  return <View accessible accessibilityRole="image" accessibilityLabel={t("kabinet.file.sampleAlt")} style={styles.sample}>
    <Text style={styles.sampleSmall}>{t("kabinet.file.sample")}</Text>
    <View style={styles.sampleRow}><View style={styles.sampleFace}><Icon name="person" size={46} color="#7c93a8" /></View>
      <View style={styles.copy}><Text style={styles.sampleSmall}>{t("kabinet.file.sampleNameLabel")}</Text><Text style={styles.sampleValue}>{t("kabinet.file.sampleName")}</Text>
        <View style={styles.sampleMark}><Text style={styles.sampleSmall}>FİN</Text><Text style={styles.sampleValue}>XXXXXXX</Text></View><View style={styles.sampleMark}><Text style={styles.sampleValue}>AA XXXXXXX</Text></View></View></View>
  </View>
}

const styles = themed(() => StyleSheet.create({
  gap: { gap: 12 },
  card: { backgroundColor: timeColor.surface, borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: timeColor.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  choice: { minHeight: 56 },
  copy: { flex: 1, gap: 2 },
  icon: { width: 44, height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: timeColor.soft },
  question: { ...timeStyles.sectionTitle, fontSize: 22, lineHeight: 29 },
  text: { color: timeColor.ink, fontSize: 16, lineHeight: 23 },
  strong: { color: timeColor.ink, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  step: { color: timeColor.accent, fontSize: 14, lineHeight: 19, fontWeight: "700" },
  why: { color: timeColor.amber, backgroundColor: timeColor.amberSoft, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, lineHeight: 21, fontWeight: "600", overflow: "hidden" },
  bar: { height: 6, borderRadius: 3, backgroundColor: timeColor.inset, overflow: "hidden" },
  done: { height: 6, borderRadius: 3, backgroundColor: timeColor.fill },
  field: { gap: 6 },
  label: { color: timeColor.ink, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  input: { minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: timeColor.line, backgroundColor: timeColor.canvas, color: timeColor.ink, fontSize: 16 },
  lines: { minHeight: 76, paddingVertical: 12, textAlignVertical: "top" },
  bad: { borderColor: timeColor.danger, borderWidth: 2 },
  error: { color: timeColor.danger, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: timeColor.line, justifyContent: "center", maxWidth: "100%" },
  chipOn: { backgroundColor: timeColor.fill, borderColor: timeColor.fill },
  chipText: { color: timeColor.ink, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  chipTextOn: { color: timeColor.onFill },
  tick: { minHeight: 48 },
  child: { backgroundColor: timeColor.inset, borderRadius: 16, padding: 14, gap: 12 },
  shots: { flexDirection: "row", gap: 10 },
  shot: { flex: 1, minHeight: 136, borderRadius: 16, borderWidth: 2, borderStyle: "dashed", borderColor: timeColor.line, alignItems: "center", justifyContent: "center", gap: 6, padding: 12 },
  shotKept: { borderStyle: "solid", borderColor: timeColor.accent, backgroundColor: timeColor.soft },
  centre: { textAlign: "center" },
  date: { flexDirection: "row", gap: 8 },
  datePart: { width: 78 },
  month: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  monthText: { flex: 1, color: timeColor.ink, fontSize: 16, lineHeight: 22 },
  empty: { color: timeColor.muted },
  quiet: { minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: "transparent", borderWidth: 0 },
  quietText: { color: timeColor.muted, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  // The sample keeps the colours of a card in both themes, as a photograph would.
  sample: { backgroundColor: "#e4edf5", borderRadius: 16, padding: 14, gap: 8 },
  sampleRow: { flexDirection: "row", gap: 14 },
  sampleFace: { width: 78, height: 98, borderRadius: 8, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  sampleSmall: { color: "#4b5b6a", fontSize: 12, lineHeight: 16 },
  sampleValue: { color: "#1d2b38", fontSize: 16, lineHeight: 21, fontWeight: "700" },
  sampleMark: { alignSelf: "flex-start", marginTop: 6, borderWidth: 2, borderColor: "#ea580c", borderRadius: 9, paddingHorizontal: 8, paddingVertical: 3 },
}))
