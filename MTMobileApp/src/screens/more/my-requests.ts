/**
 * «Sorğularım»: what `GET /mobile/my-requests` answers, read defensively, and
 * its words in the three languages of the app. Kept apart from the screen so a
 * test reads it without React Native.
 */

export type MyRequestKind = "doctor" | "workplace" | "data" | "place" | "location" | "hours" | "route"
const KINDS: readonly MyRequestKind[] = ["doctor", "workplace", "data", "place", "location", "hours", "route"]

export type MyRequest = {
  id: string
  kind: MyRequestKind
  source: string
  subkind: string | null
  subject: string
  specialty: string | null
  place: string | null
  from: string | null
  to: string | null
  note: string | null
  routeDate: string | null
  submittedAt: string
  status: string
  reviewedAt: string | null
  decisionComment: string | null
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null)

export function toMyRequest(value: unknown): MyRequest | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  const id = text(row.id)
  const kind = KINDS.find((one) => one === row.kind)
  const submittedAt = text(row.submittedAt)
  const status = text(row.status)
  if (!id || !kind || !submittedAt || !status) return null
  return {
    id,
    kind,
    source: text(row.source) ?? kind,
    subkind: text(row.subkind),
    subject: text(row.subject) ?? "—",
    specialty: text(row.specialty),
    place: text(row.place),
    from: text(row.from),
    to: text(row.to),
    note: text(row.note),
    routeDate: text(row.routeDate),
    submittedAt,
    status,
    reviewedAt: text(row.reviewedAt),
    decisionComment: text(row.decisionComment),
  }
}

type Copy = {
  title: string
  back: string
  waiting: string
  decided: string
  loading: string
  failed: string
  retry: string
  emptyWaiting: string
  emptyDecided: string
  managerSaid: string
  workplaceEnd: string
  moreTitle: string
  moreBody: string
  kinds: Record<MyRequestKind, string>
  status: Record<string, string>
  subkinds: Record<string, string>
}

const AZ: Copy = {
  title: "Sorğularım",
  back: "Geri",
  waiting: "Gözləyir",
  decided: "Qərar verilib",
  loading: "Yüklənir…",
  failed: "Sorğuları yükləmək alınmadı.",
  retry: "Yenidən cəhd et",
  emptyWaiting: "Gözləyən sorğunuz yoxdur.",
  emptyDecided: "Son 60 gündə qərar verilmiş sorğu yoxdur.",
  managerSaid: "Menecerin cavabı",
  workplaceEnd: "Həkim bu iş yerindən çıxıb",
  moreTitle: "Sorğularım",
  moreBody: "Göndərdiyiniz sorğular və menecerin cavabı",
  kinds: { doctor: "Yeni həkim", workplace: "İş yeri", data: "Həkim məlumatı", place: "Yeni yer", location: "Xəritədə yer", hours: "İş saatları", route: "Marşrut" },
  status: { SUBMITTED: "Gözləyir", IN_REVIEW: "Baxılır", NEEDS_INFO: "Sual var", APPROVED: "Təsdiq edildi", REJECTED: "Rədd edildi", CANCELLED: "Geri götürülüb" },
  subkinds: { CONTACT_UPDATE: "Məlumat dəyişikliyi", DUPLICATE_REPORT: "Təkrar həkim", DICTIONARY_ASSIGNMENTS: "Kateqoriya dəyişikliyi", REMOVE_STOP: "Nöqtəni çıxar", ADD_STOP: "Nöqtə əlavə et", CONFLICT_OVERRIDE: "Toqquşmaya baxmayaraq saxla" },
}
const RU: Copy = {
  title: "Мои запросы",
  back: "Назад",
  waiting: "Ждут",
  decided: "Решены",
  loading: "Загрузка…",
  failed: "Не удалось загрузить запросы.",
  retry: "Повторить",
  emptyWaiting: "Ждущих запросов нет.",
  emptyDecided: "За последние 60 дней решённых запросов нет.",
  managerSaid: "Ответ менеджера",
  workplaceEnd: "Врач ушёл с этого места работы",
  moreTitle: "Мои запросы",
  moreBody: "Что вы отправили и что ответил менеджер",
  kinds: { doctor: "Новый врач", workplace: "Место работы", data: "Данные врача", place: "Новое место", location: "Место на карте", hours: "Часы работы", route: "Маршрут" },
  status: { SUBMITTED: "Ждёт", IN_REVIEW: "Рассматривается", NEEDS_INFO: "Есть вопрос", APPROVED: "Одобрен", REJECTED: "Отклонён", CANCELLED: "Отозван" },
  subkinds: { CONTACT_UPDATE: "Изменение данных", DUPLICATE_REPORT: "Двойник врача", DICTIONARY_ASSIGNMENTS: "Изменение категории", REMOVE_STOP: "Убрать точку", ADD_STOP: "Добавить точку", CONFLICT_OVERRIDE: "Оставить несмотря на пересечение" },
}
const EN: Copy = {
  title: "My requests",
  back: "Back",
  waiting: "Waiting",
  decided: "Decided",
  loading: "Loading…",
  failed: "Could not load the requests.",
  retry: "Try again",
  emptyWaiting: "No requests waiting.",
  emptyDecided: "No requests decided in the last 60 days.",
  managerSaid: "The manager's answer",
  workplaceEnd: "The doctor left this workplace",
  moreTitle: "My requests",
  moreBody: "What you sent and what the manager answered",
  kinds: { doctor: "New doctor", workplace: "Workplace", data: "Doctor's details", place: "New place", location: "Pin on the map", hours: "Opening hours", route: "Route" },
  status: { SUBMITTED: "Waiting", IN_REVIEW: "In review", NEEDS_INFO: "Question", APPROVED: "Approved", REJECTED: "Rejected", CANCELLED: "Taken back" },
  subkinds: { CONTACT_UPDATE: "Details change", DUPLICATE_REPORT: "Duplicate doctor", DICTIONARY_ASSIGNMENTS: "Category change", REMOVE_STOP: "Remove a stop", ADD_STOP: "Add a stop", CONFLICT_OVERRIDE: "Keep despite the clash" },
}

export function myRequestCopy(language: string | undefined): Copy {
  const lang = (language ?? "az").toLowerCase()
  return lang.startsWith("ru") ? RU : lang.startsWith("en") ? EN : AZ
}

/** The one line under a request's title: what it asks, in its own terms. */
export function myRequestLine(row: MyRequest, copy: Copy): string {
  switch (row.kind) {
    case "doctor": return [row.specialty, row.place].filter(Boolean).join(" · ")
    case "workplace": return row.subkind === "WORKPLACE_END" ? copy.workplaceEnd : [row.from, row.to].filter(Boolean).join(" → ")
    case "data": return row.subkind ? copy.subkinds[row.subkind] ?? "" : ""
    case "route": return [row.subkind ? copy.subkinds[row.subkind] : null, row.place, row.routeDate].filter(Boolean).join(" · ")
    default: return row.place ?? row.note ?? ""
  }
}
