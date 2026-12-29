import React, { useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { useNavigation } from "@react-navigation/native"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { api } from "../../services/api"
import { ask } from "../../services/app-feedback"
import { isAgentPermissionDisabled } from "../../lib/agent-permissions"
import { readRoughLocation } from "../../services/location-fix"
import {
  doctorPlaceFields,
  EMPTY_WORKPLACE_PLACE_CHOICE,
  latestReading,
  requesterPointOf,
  workplacePlaceProblem,
  workplaceRequestFailure,
  type RequesterPoint,
  type WorkplacePlaceChoice,
} from "../../services/workplace-place"
import type { LocationFixReading } from "./organization-location-fix-model"
import WorkplacePlacePicker from "../../components/WorkplacePlacePicker"
import { useBootstrapStore } from "../../store/bootstrap"
import { listedSpecialty, specialtySuggestions } from "../../services/doctor-specialty"
import { similarDoctors, type SimilarDoctor } from "../../services/similar-doctors"
import { fieldTheme, themed } from "../../theme/fieldTheme"
import HowToButton from "../../components/how-to/HowToButton"
import { isTabletWidth } from "../../theme/layoutBreakpoints"

const COPY = {
  ru: {
    title: "Новый врач",
    hint: "Врач сразу появится в вашем списке, и к нему можно ходить. Менеджер проверит его позже.",
    name: "Имя и фамилия *",
    specialty: "Специальность",
    specialtySearch: "Начните вводить: Тер…",
    specialtyMore: "и ещё {{count}} — уточните",
    specialtyNotListed: "Такой специальности нет в списке компании — выберите из списка или менеджер уточнит.",
    phone: "Телефон",
    where: "Где работает *",
    notes: "Заметки",
    submit: "Добавить врача",
    required: "Укажите имя и фамилию врача.",
    invalidPlace: "Эта клиника вам недоступна. Выберите другую или укажите новое место.",
    keyReused: "Похоже, заявка уже ушла. Проверьте «Мои заявки на врачей», прежде чем отправлять снова.",
    success: "Врач добавлен",
    successBody: "Менеджер проверит возможные дубли и подтвердит добавление врача.",
    duplicate: "Найдены возможные дубли: {{count}}. Менеджер увидит их при проверке.",
    working: "Врач уже в вашем списке — к нему можно идти. Менеджер проверит его позже.",
    workingExisting: "Врач уже в вашем списке — к нему можно идти. Менеджер подтвердит позже.",
    similarTitle: "Это не он?",
    similarBody: "В базе уже есть похожие врачи. Если это один из них, выберите его — второй карточки не будет.",
    thisOne: "Это он",
    mine: "Уже в вашем списке",
    worksAt: "Работает",
    notThem: "Нет, это новый врач",
    failed: "Не удалось отправить заявку.",
    disabled: "Ваша организация отключила заявки на новых врачей. Обратитесь к руководителю.",
    back: "Назад",
  },
  az: {
    title: "Yeni həkim",
    hint: "Həkim dərhal siyahınıza düşəcək və ona vizit edə bilərsiniz. Menecer onu sonra yoxlayacaq.",
    name: "Ad və soyad *", specialty: "İxtisas", phone: "Telefon",
    specialtySearch: "Yazmağa başlayın: Ter…", specialtyMore: "və daha {{count}} — dəqiqləşdirin",
    specialtyNotListed: "Bu ixtisas şirkətin siyahısında yoxdur — siyahıdan seçin, ya da menecer dəqiqləşdirəcək.", where: "Harada işləyir *", notes: "Qeydlər",
    submit: "Həkimi əlavə et", required: "Həkimin adını və soyadını göstərin.", success: "Həkim əlavə olundu",
    working: "Həkim artıq siyahınızdadır — ona gedə bilərsiniz. Menecer onu sonra yoxlayacaq.",
    workingExisting: "Həkim artıq siyahınızdadır — ona gedə bilərsiniz. Menecer sonra təsdiqləyəcək.",
    similarTitle: "Bu həkim deyil?", similarBody: "Bazada oxşar həkimlər var. Bunlardan biridirsə, onu seçin — ikinci kart yaranmayacaq.",
    thisOne: "Bu odur", mine: "Artıq siyahınızdadır", worksAt: "İşləyir", notThem: "Yox, yeni həkimdir",
    invalidPlace: "Bu klinika sizə əlçatan deyil. Başqasını seçin və ya yeni yer göstərin.",
    keyReused: "Deyəsən, sorğu artıq gedib. Yenidən göndərməzdən əvvəl «Həkim üçün sorğularım»a baxın.",
    successBody: "Menecer mümkün dubları yoxlayacaq və həkimin əlavə edilməsini təsdiqləyəcək.",
    duplicate: "Mümkün dubl tapıldı: {{count}}. Menecer onları yoxlama zamanı görəcək.", failed: "Sorğunu göndərmək alınmadı.",
    disabled: "Təşkilatınız yeni həkim sorğularını söndürüb. Rəhbərinizə müraciət edin.", back: "Geri",
  },
  en: {
    title: "New doctor",
    hint: "The doctor appears in your list at once and you can visit him. The manager checks him later.",
    name: "Full name *", specialty: "Specialty", phone: "Phone",
    specialtySearch: "Start typing: Ther…", specialtyMore: "and {{count}} more — keep typing",
    specialtyNotListed: "This specialty is not on the company's list — pick one from the list, or the manager will check.", where: "Where the doctor works *", notes: "Notes",
    submit: "Add the doctor", required: "Enter the doctor's full name.", success: "Doctor added",
    working: "The doctor is in your list already — you can go to him. The manager checks him later.",
    workingExisting: "The doctor is in your list already — you can go to him. The manager approves later.",
    similarTitle: "Isn't it this doctor?", similarBody: "The base already has similar doctors. If it is one of them, pick him — no second card is made.",
    thisOne: "It is him", mine: "Already in your list", worksAt: "Works at", notThem: "No, a new doctor",
    invalidPlace: "This clinic is not available to you. Pick another one or name a new place.",
    keyReused: "The request seems to have gone already. Check «My doctor requests» before sending again.",
    successBody: "The manager will review possible duplicates and approve the new doctor.",
    duplicate: "Possible duplicates found: {{count}}. The manager will see them during review.", failed: "The request could not be sent.",
    disabled: "Your organization has switched off requests for new doctors. Ask your manager.", back: "Back",
  },
} as const

function language(value: string): keyof typeof COPY {
  if (value.toLowerCase().startsWith("az")) return "az"
  if (value.toLowerCase().startsWith("en")) return "en"
  return "ru"
}

function Field({ label, value, onChangeText, multiline = false, keyboardType }: {
  label: string
  value: string
  onChangeText: (value: string) => void
  multiline?: boolean
  keyboardType?: "default" | "phone-pad"
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        keyboardType={keyboardType}
        style={[styles.input, multiline && styles.multiline]}
        placeholderTextColor={fieldTheme.color.inkMuted}
      />
    </View>
  )
}

/** «İxtisas»: what is typed narrows the company's list; a tap puts that name in the field. */
function SpecialtyPick({ label, placeholder, moreText, notListed, list, value, onChange }: {
  label: string
  placeholder: string
  moreText: string
  notListed: string
  list: readonly string[]
  value: string
  onChange: (value: string) => void
}) {
  const chosen = listedSpecialty(list, value)
  const { shown, more } = specialtySuggestions(list, value)
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={fieldTheme.color.inkMuted}
          autoCorrect={false}
          style={[styles.input, styles.inputWithIcon, chosen && styles.inputChosen]}
          testID="doctor-create-specialty"
        />
        {value ? (
          <Pressable accessibilityRole="button" accessibilityLabel="×" hitSlop={10} onPress={() => onChange("")} style={styles.clear} testID="doctor-create-specialty-clear">
            <Icon name={chosen ? "checkmark-circle" : "close-circle"} size={22} color={chosen ? fieldTheme.color.primaryStrong : fieldTheme.color.inkMuted} />
          </Pressable>
        ) : null}
      </View>
      {shown.length > 0 ? (
        <View style={styles.chips} testID="doctor-create-specialties">
          {shown.map((name) => (
            <Pressable key={name} accessibilityRole="button" onPress={() => onChange(name)} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
              <Text style={styles.chipText}>{name}</Text>
            </Pressable>
          ))}
          {more > 0 ? <Text style={styles.muted}>{moreText.replace("{{count}}", String(more))}</Text> : null}
        </View>
      ) : !chosen && value.trim() ? (
        <Text style={styles.muted} testID="doctor-create-specialty-not-listed">{notListed}</Text>
      ) : null}
    </View>
  )
}

export default function DoctorCreateRequestScreen() {
  const navigation = useNavigation()
  const { i18n, t } = useTranslation()
  const copy = COPY[language(i18n.language)]
  const { width } = useWindowDimensions()
  const tablet = isTabletWidth(width)
  const newKey = () => `doctor-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const idempotencyKey = useRef(newKey())
  // The agent's point goes as it was first sent: a repeat after a lost answer is the same request.
  const sentRequester = useRef<RequesterPoint | null | undefined>(undefined)
  const [form, setForm] = useState({ displayName: "", specialtyName: "", phone: "", notes: "" })
  // «Harada işləyir» (owner 2026-12-02): a clinic of the base, a street or the point here — not free text.
  const [place, setPlace] = useState<WorkplacePlaceChoice>(EMPTY_WORKPLACE_PLACE_CHOICE)
  const [rough, setRough] = useState<LocationFixReading | null>(null)
  const [saving, setSaving] = useState(false)
  // The company's specialties (bootstrap); none from an older server — free text as before.
  const specialtyList = useBootstrapStore((state) => state.data?.policies?.contactSpecialties) ?? []
  const [error, setError] = useState("")
  // «Bu həkim deyil?» (CRM 2026-12-29): the doctor works from the moment he is sent, so a doctor
  // the base already has is shown first. `null` — not asked yet for what is typed now.
  const [similar, setSimilar] = useState<SimilarDoctor[] | null>(null)

  useEffect(() => {
    let alive = true
    void readRoughLocation().then((reading) => { if (alive && reading) setRough(reading) })
    return () => { alive = false }
  }, [])

  const set = (key: keyof typeof form) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
    // Another name or number is another question.
    if (key === "displayName" || key === "phone" || key === "specialtyName") setSimilar(null)
  }
  const submit = async (existingContactId?: string) => {
    if (form.displayName.trim().length < 2) {
      setError(copy.required)
      return
    }
    const now = Date.now()
    const placeProblem = workplacePlaceProblem(place, now)
    if (placeProblem) {
      setError(t(`workplacePlace.problems.${placeProblem}`))
      return
    }
    setSaving(true)
    setError("")
    if (similar === null && !existingContactId) {
      const found = await askSimilar()
      if (found.length > 0) {
        setSimilar(found)
        setSaving(false)
        return
      }
      setSimilar([])
    }
    if (sentRequester.current === undefined) {
      sentRequester.current = requesterPointOf(latestReading(place.option === "here" ? place.herePoint : null, rough), now)
    }
    try {
      const response = await api.submitDoctorCreateRequest({
        idempotencyKey: idempotencyKey.current,
        displayName: form.displayName.trim(),
        // Typed exactly as one of the list, in any case: sent as the company writes it.
        specialtyName: listedSpecialty(specialtyList, form.specialtyName) ?? (form.specialtyName.trim() || null),
        phone: form.phone.trim() || null,
        ...doctorPlaceFields(place, sentRequester.current),
        notes: form.notes.trim() || null,
        ...(existingContactId ? { existingContactId } : {}),
      })
      if (!response?.success) throw new Error(response?.error || copy.failed)
      const count = Array.isArray(response.data?.duplicateCandidates) ? response.data.duplicateCandidates.length : 0
      // A server that writes the doctor at once says so (`doctor`); an older one still waits for approval.
      const doctor = response.data?.doctor
      await ask({
        title: copy.success,
        message: doctor ? (doctor.waiting === false ? copy.workingExisting : copy.working) : count ? copy.duplicate.replace("{{count}}", String(count)) : copy.successBody,
        tone: "success",
        buttons: [{ text: "OK", value: true }],
        dismissValue: true,
      })
      navigation.goBack()
    } catch (submitError) {
      // Transport failures carry machine codes (SESSION_EXPIRED,
      // SERVER_INVALID_RESPONSE_500). Shown as they are, the agent reads a
      // stack-trace word where they need "try again or call the manager".
      const failure = workplaceRequestFailure(submitError)
      // A clinic outside the agent's scope, or a request that may have gone already: in words.
      const raw = submitError instanceof Error ? submitError.message.trim() : ""
      const message = failure === "invalidPlace" ? copy.invalidPlace : failure === "keyReused" ? copy.keyReused : raw
      const technical = !message || /^[A-Z][A-Z0-9_]*$/.test(message)
      // A refusal stored nothing under this key; a lost answer may have, and
      // then the same key must carry the same request again.
      if (failure !== "offline") {
        idempotencyKey.current = newKey()
        sentRequester.current = undefined
      }
      // The organization switched the request off after this screen opened
      // (or this build is older than the switch): say that, in the agent's
      // language, instead of the server's English sentence.
      setError(isAgentPermissionDisabled(submitError) ? copy.disabled : technical ? copy.failed : message)
    } finally {
      setSaving(false)
    }
  }

  /** Asked once before sending; a failure (offline, an older server) never stops the doctor being added. */
  const askSimilar = async (): Promise<SimilarDoctor[]> => {
    try {
      const response = await api.findSimilarDoctors({
        displayName: form.displayName.trim(),
        specialtyName: listedSpecialty(specialtyList, form.specialtyName) ?? (form.specialtyName.trim() || null),
        phone: form.phone.trim() || null,
      })
      return similarDoctors(response?.data?.doctors)
    } catch {
      return []
    }
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={copy.back} onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={22} color={fieldTheme.color.ink} />
        </Pressable>
        <Text style={[styles.title, styles.titleText]}>{copy.title}</Text>
        <HowToButton film="doctor" />
      </View>
      <ScrollView contentContainerStyle={[styles.content, tablet && styles.contentTablet]} keyboardShouldPersistTaps="handled">
        <View style={styles.notice}>
          <Icon name="shield-checkmark-outline" size={22} color={fieldTheme.color.primaryStrong} />
          <Text style={styles.noticeText}>{copy.hint}</Text>
        </View>
        <View style={[styles.card, tablet && styles.cardTablet]}>
          <Field label={copy.name} value={form.displayName} onChangeText={set("displayName")} />
          {specialtyList.length > 0 ? (
            <SpecialtyPick
              label={copy.specialty}
              placeholder={copy.specialtySearch}
              moreText={copy.specialtyMore}
              notListed={copy.specialtyNotListed}
              list={specialtyList}
              value={form.specialtyName}
              onChange={set("specialtyName")}
            />
          ) : (
            <Field label={copy.specialty} value={form.specialtyName} onChangeText={set("specialtyName")} />
          )}
          <Field label={copy.phone} value={form.phone} onChangeText={set("phone")} keyboardType="phone-pad" />
          <View style={styles.field}>
            <Text style={styles.label}>{copy.where}</Text>
            <WorkplacePlacePicker choice={place} onChange={setPlace} rough={rough} />
          </View>
          <Field label={copy.notes} value={form.notes} onChangeText={set("notes")} multiline />
          {similar && similar.length > 0 ? (
            <View style={styles.similar} testID="doctor-create-similar" accessibilityLiveRegion="polite">
              <Text style={styles.similarTitle}>{copy.similarTitle}</Text>
              <Text style={styles.muted}>{copy.similarBody}</Text>
              {similar.map((doctor) => (
                <View key={doctor.id} style={styles.similarRow}>
                  <View style={styles.similarCopy}>
                    <Text style={styles.similarName}>{doctor.displayName}</Text>
                    {doctor.specialtyName ? <Text style={styles.muted}>{doctor.specialtyName}</Text> : null}
                    {doctor.clinics.length ? <Text style={styles.muted}>{copy.worksAt}: {doctor.clinics.join(", ")}</Text> : null}
                  </View>
                  {doctor.mine ? (
                    <Text style={styles.similarMine}>{copy.mine}</Text>
                  ) : (
                    <Pressable accessibilityRole="button" disabled={saving} onPress={() => void submit(doctor.id)} style={({ pressed }) => [styles.similarPick, pressed && styles.pressed]} testID={`doctor-create-similar-pick-${doctor.id}`}>
                      <Icon name="checkmark" size={18} color={fieldTheme.color.primaryStrong} />
                      <Text style={styles.similarPickText}>{copy.thisOne}</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          ) : null}
          {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => void submit()} style={({ pressed }) => [styles.submit, pressed && styles.pressed, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color={fieldTheme.color.onColor} /> : <Icon name="send-outline" size={20} color={fieldTheme.color.onColor} />}
            <Text style={styles.submitText}>{similar && similar.length > 0 ? copy.notThem : copy.submit}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: fieldTheme.color.canvas },
  header: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  backButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: fieldTheme.color.surfaceStrong },
  titleText: { flex: 1 },
  title: { color: fieldTheme.color.ink, fontSize: 21, fontWeight: "900" },
  content: { width: "100%", maxWidth: 760, alignSelf: "center", padding: 16, paddingBottom: 40, gap: 14 },
  contentTablet: { padding: 24 },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 14, borderRadius: 16, backgroundColor: fieldTheme.color.primarySoft },
  noticeText: { flex: 1, color: fieldTheme.color.ink, fontSize: 13, lineHeight: 19 },
  card: { gap: 15, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surface },
  cardTablet: { padding: 22 },
  field: { gap: 6 },
  label: { color: fieldTheme.color.ink, fontSize: 13, fontWeight: "800" },
  input: { minHeight: 48, borderWidth: 1, borderColor: fieldTheme.color.border, borderRadius: 14, paddingHorizontal: 14, color: fieldTheme.color.ink, backgroundColor: fieldTheme.color.canvas, fontSize: 15 },
  inputWithIcon: { paddingRight: 44 },
  inputChosen: { borderColor: fieldTheme.color.primary },
  clear: { position: "absolute", right: 12, top: 0, bottom: 0, justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 15, borderRadius: fieldTheme.radius.pill, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.canvas },
  chipText: { color: fieldTheme.color.ink, fontSize: 14, fontWeight: "800" },
  muted: { color: fieldTheme.color.inkMuted, fontSize: 13 },
  multiline: { minHeight: 96, paddingTop: 13, textAlignVertical: "top" },
  error: { color: fieldTheme.color.danger, fontSize: 13, lineHeight: 18 },
  submit: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, borderRadius: 15, backgroundColor: fieldTheme.color.primary },
  submitText: { color: fieldTheme.color.onColor, fontSize: 15, fontWeight: "900" },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
  similar: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: fieldTheme.color.amber, backgroundColor: fieldTheme.color.amberSoft },
  similarTitle: { color: fieldTheme.color.ink, fontSize: 16, fontWeight: "900" },
  similarRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: fieldTheme.color.border },
  similarCopy: { flex: 1, minWidth: 0, gap: 2 },
  similarName: { color: fieldTheme.color.ink, fontSize: 15, fontWeight: "800" },
  similarMine: { color: fieldTheme.color.inkMuted, fontSize: 13, fontWeight: "800", maxWidth: 130, textAlign: "right" },
  similarPick: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: fieldTheme.color.primary, backgroundColor: fieldTheme.color.surface },
  similarPickText: { color: fieldTheme.color.primaryStrong, fontSize: 14, fontWeight: "900" },
}))
