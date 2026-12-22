/**
 * A phone number with its country (owner, 2026-12-22: «вход в приложении… если по
 * номеру, то пусть будет списком стран с кодом выбора и потом только формат
 * номера — там 9 чисел бывает»). The same list as the CRM's own phone field
 * (leaddrive-v2 `src/lib/phone-countries.ts`): the country, its code, and how many
 * digits a number has after the code. Azerbaijan first and chosen by default.
 *
 * What leaves this file is what the server always took: «+», the code and the
 * digits — `+994501234567`.
 */

export type PhoneCountry = {
  /** ISO 3166-1 alpha-2, also the flag. */
  iso: string
  /** Country calling code, digits only. */
  dial: string
  /** Digits after the country code: the shortest and the longest real number. */
  min: number
  max: number
  /** Numbers that begin with 0 after the code (Italy's landlines): the field must not drop it. */
  keepsZero?: boolean
  names: { az: string; ru: string; en: string }
}

export const DEFAULT_PHONE_COUNTRY = "AZ"

export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { iso: "AZ", dial: "994", min: 9, max: 9, names: { az: "Azərbaycan", ru: "Азербайджан", en: "Azerbaijan" } },
  { iso: "TR", dial: "90", min: 10, max: 10, names: { az: "Türkiyə", ru: "Турция", en: "Türkiye" } },
  { iso: "GE", dial: "995", min: 9, max: 9, names: { az: "Gürcüstan", ru: "Грузия", en: "Georgia" } },
  { iso: "RU", dial: "7", min: 10, max: 10, names: { az: "Rusiya", ru: "Россия", en: "Russia" } },
  { iso: "KZ", dial: "7", min: 10, max: 10, names: { az: "Qazaxıstan", ru: "Казахстан", en: "Kazakhstan" } },
  { iso: "UZ", dial: "998", min: 9, max: 9, names: { az: "Özbəkistan", ru: "Узбекистан", en: "Uzbekistan" } },
  { iso: "TM", dial: "993", min: 8, max: 8, names: { az: "Türkmənistan", ru: "Туркменистан", en: "Turkmenistan" } },
  { iso: "KG", dial: "996", min: 9, max: 9, names: { az: "Qırğızıstan", ru: "Киргизия", en: "Kyrgyzstan" } },
  { iso: "TJ", dial: "992", min: 9, max: 9, names: { az: "Tacikistan", ru: "Таджикистан", en: "Tajikistan" } },
  { iso: "UA", dial: "380", min: 9, max: 9, names: { az: "Ukrayna", ru: "Украина", en: "Ukraine" } },
  { iso: "BY", dial: "375", min: 9, max: 9, names: { az: "Belarus", ru: "Беларусь", en: "Belarus" } },
  { iso: "IR", dial: "98", min: 10, max: 10, names: { az: "İran", ru: "Иран", en: "Iran" } },
  { iso: "AE", dial: "971", min: 8, max: 9, names: { az: "BƏƏ", ru: "ОАЭ", en: "United Arab Emirates" } },
  { iso: "SA", dial: "966", min: 9, max: 9, names: { az: "Səudiyyə Ərəbistanı", ru: "Саудовская Аравия", en: "Saudi Arabia" } },
  { iso: "QA", dial: "974", min: 8, max: 8, names: { az: "Qətər", ru: "Катар", en: "Qatar" } },
  { iso: "IL", dial: "972", min: 8, max: 9, names: { az: "İsrail", ru: "Израиль", en: "Israel" } },
  { iso: "DE", dial: "49", min: 7, max: 12, names: { az: "Almaniya", ru: "Германия", en: "Germany" } },
  { iso: "GB", dial: "44", min: 9, max: 10, names: { az: "Böyük Britaniya", ru: "Великобритания", en: "United Kingdom" } },
  { iso: "FR", dial: "33", min: 9, max: 9, names: { az: "Fransa", ru: "Франция", en: "France" } },
  { iso: "IT", dial: "39", min: 6, max: 11, keepsZero: true, names: { az: "İtaliya", ru: "Италия", en: "Italy" } },
  { iso: "ES", dial: "34", min: 9, max: 9, names: { az: "İspaniya", ru: "Испания", en: "Spain" } },
  { iso: "NL", dial: "31", min: 9, max: 9, names: { az: "Niderland", ru: "Нидерланды", en: "Netherlands" } },
  { iso: "PL", dial: "48", min: 9, max: 9, names: { az: "Polşa", ru: "Польша", en: "Poland" } },
  { iso: "US", dial: "1", min: 10, max: 10, names: { az: "ABŞ", ru: "США", en: "United States" } },
  { iso: "CA", dial: "1", min: 10, max: 10, names: { az: "Kanada", ru: "Канада", en: "Canada" } },
  { iso: "CN", dial: "86", min: 11, max: 11, names: { az: "Çin", ru: "Китай", en: "China" } },
  { iso: "IN", dial: "91", min: 10, max: 10, names: { az: "Hindistan", ru: "Индия", en: "India" } },
]

/** A country and the number's own digits after its code. */
export type PhoneValue = { iso: string; digits: string }

export type PhoneLang = "az" | "ru" | "en"

export function phoneLang(language: string | undefined): PhoneLang {
  const lang = (language ?? "az").split("-")[0]
  return lang === "ru" || lang === "en" ? lang : "az"
}

/** The flag emoji of a two-letter country code. */
export function flagOf(iso: string): string {
  return String.fromCodePoint(...[...iso.toUpperCase()].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65))
}

export function phoneCountry(iso: string): PhoneCountry {
  return PHONE_COUNTRIES.find((country) => country.iso === iso) ?? PHONE_COUNTRIES[0]
}

/** The listed country a whole number starts with — the longest code wins (+994 is not +99…). */
export function countryOfNumber(value: string): PhoneCountry | null {
  const digits = value.replace(/\D/g, "")
  let best: PhoneCountry | null = null
  for (const country of PHONE_COUNTRIES) {
    if (digits.startsWith(country.dial) && (!best || country.dial.length > best.dial.length)) best = country
  }
  return best
}

/**
 * The number's own digits as typed for a chosen country: a leading «0» (how
 * numbers are said at home: 050…) and the country's own code typed again
 * (994 50… with Azerbaijan chosen) are dropped; the rest stops at the longest number.
 */
export function nationalDigits(raw: string, country: PhoneCountry): string {
  let digits = raw.replace(/\D/g, "")
  if (digits.startsWith("00")) digits = digits.slice(2)
  if (digits.length > country.max && digits.startsWith(country.dial)) digits = digits.slice(country.dial.length)
  if (!country.keepsZero) digits = digits.replace(/^0+/, "")
  return digits.slice(0, country.max)
}

/**
 * A saved or remembered number back into the field: a whole number picks its
 * country; anything else is read as Azerbaijani digits («050 123 45 67»).
 */
export function phoneValueOf(value: string, previousIso: string = DEFAULT_PHONE_COUNTRY): PhoneValue {
  const text = value.trim()
  const found = text.startsWith("+") || text.startsWith("00") ? countryOfNumber(text.replace(/^00/, "")) : null
  if (found) {
    // +7 and +1 are shared: keep the one chosen if it has this code.
    const iso = phoneCountry(previousIso).dial === found.dial ? previousIso : found.iso
    return { iso, digits: nationalDigits(text.replace(/^\+|^00/, "").slice(found.dial.length), phoneCountry(iso)) }
  }
  return { iso: previousIso, digits: nationalDigits(text, phoneCountry(previousIso)) }
}

/** What the server takes: `+994501234567`, or "" when no digit is typed. */
export function phoneE164(value: PhoneValue): string {
  return value.digits ? `+${phoneCountry(value.iso).dial}${value.digits}` : ""
}

/** Enough digits for the country's numbers. */
export function isPhoneComplete(value: PhoneValue): boolean {
  const country = phoneCountry(value.iso)
  return value.digits.length >= country.min && value.digits.length <= country.max
}

/** How a number is read aloud at home: «50 123 45 67»; elsewhere in threes. */
export function formatNational(digits: string, iso: string): string {
  const groups = iso === "AZ" ? [2, 3, 2, 2] : []
  const parts: string[] = []
  let rest = digits
  for (const size of groups) {
    if (!rest) break
    parts.push(rest.slice(0, size))
    rest = rest.slice(size)
  }
  while (rest) {
    parts.push(rest.slice(0, 3))
    rest = rest.slice(3)
  }
  return parts.join(" ")
}

/** The example in an empty field: «50 123 45 67», or the country's length in a sample. */
export function nationalExample(iso: string): string {
  if (iso === "AZ") return "50 123 45 67"
  return formatNational("1234567890123".slice(0, phoneCountry(iso).max), iso)
}

/** Countries whose name or code holds the words typed in the search («az», «+99», «турц»). */
export function searchCountries(query: string, lang: PhoneLang): PhoneCountry[] {
  const words = query.trim().toLocaleLowerCase()
  if (!words) return [...PHONE_COUNTRIES]
  const digits = words.replace(/\D/g, "")
  return PHONE_COUNTRIES.filter((country) =>
    (digits && digits === words.replace(/[+\s]/g, "") && country.dial.startsWith(digits))
    || country.names[lang].toLocaleLowerCase().includes(words)
    || country.names.en.toLowerCase().includes(words)
    || country.iso.toLowerCase() === words,
  )
}
