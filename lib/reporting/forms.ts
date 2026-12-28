/**
 * Form-submission aggregates for the weekly report. "Päris päringud" (real
 * inquiries from form_submissions) are the ground truth for conversions -
 * per the reporting convention in raportid/, GA4 key events are not trusted
 * for this (double counting, tracking outages).
 *
 * Also classifies each contact inquiry against the primary marketing goal
 * (regulaarne hoolduskoristus B2B) so the report can highlight how many of
 * the week's inquiries were maintenance-cleaning prospects — rules-based and
 * transparent, see classifyMaintenance().
 */

import { getFormSubmissions, type FormSubmission } from "../form-submissions"
import { isoDate } from "./google-auth"
import type { FormsData, FormsPeriod, LeadMaintenance, LeadRow, LeadServiceKind, ReportPeriod } from "./types"

/** Selge korduvuse/lepingu signaal: "3x nädalas", "korra nädalas", "kord kuus", "regulaarne", "hooldus", "leping" jm. */
const MAINTENANCE_SIGNAL =
  /(\d+\s*[x×]|korda?|korduvalt)\s*(nädalas|ndalas|kuus|kuu\b|kvartalis|kvartali|aastas)|regulaar\w*|hooldus\w*|leping\w*|igapäev\w*|püsiv\w*|pideva?t|graafik\w*|nädalas|ndalas/i

/**
 * Ühekordse/muu töö signaal — võidab, kui selget korduvust pole.
 * 02.10.2026 karmistatud (kliendi palve: ühekordseid töid ei tohi
 * hoolduskoristuse päringuna käsitleda — nt Siili 13 korteriühistu
 * tänavakivide samblikupesu märgistati ekslikult "tõenäoliselt regulaarne",
 * sest käituks äripinna-signaalist "korteriühistu"): välispindade pesu,
 * sammal, fassaad, muruniit jt ilma korduvuseta = ühekordne.
 */
const ONEOFF_SIGNAL =
  /ühekord\w*|ehitusjärg\w*|remondijärg\w*|kolimisjärg\w*|suurpuhast\w*|akende?\s+(pesu|pesemine|puhastus)|vaip\w*|diivan\w*|mööbl\w*|lammut\w*|ehitusprahi|jäätme\w*|ventilatsiooni|gra?ffiti?|lum\w+\s*koristus|süvapesu|süvapuhastus|põhjalik\w*\s+\w*(puhastus|koristus)|tänavakiv\w*|asfal\w*|sammal\w*|samblik\w*|survepesu|kõrgsurve\w*|fassaad\w*|kõnnitee\w*|muruniit\w*|muru\s*niit\w*|heki?\w*\s*(lõik|korrast)\w*/i

/** Äripinna signaal (B2B objekt) — "tõenäoliselt regulaarne" kui korduvust pole otseselt öeldud. */
const PREMISES_SIGNAL =
  /kontor\w*|büroo\w*|äripind\w*|äriruum\w*|kaubandus\w*|kauplus\w*|laos?\b|lao\w*|tootmis\w*|tootmishoone\w*|restoran\w*|kohvik\w*|hoone\w*|trepi\w*|ühistu\w*|korteriühistu\w*|ruum\w*|põrand\w*|\bwc\b|tualet\w*|saal\w*/i

/**
 * Välikoristuse signaal (kliendi palve 23.10.2026 — välikoristus kajastatakse
 * raportis siseruumide hoolduskoristusest ERALDI): kõnniteed, hoovid, parklad,
 * muru, lehtede koristus, lumekoristus/libedusetõrje jm välialade tööd.
 * Nt Kiwa Estonia 15.10 („kõnnitee, hoovi, sissepääsuvärava ja -ala
 * välikoristus… muruala niitmine… lehtede koristamine") = outdoor.
 * Kui välikoristuse signaal on olemas, võidab outdoor (siseruumide signaal
 * nagu „treppide" võib kaasneda, ilma et teenus siseruumideks muutuks).
 */
const OUTDOOR_SIGNAL =
  /välikorist\w*|välisala\w*|territoorium\w*|kõnnitee\w*|hoov\w*|värav\w*|haljastus\w*|muru\s*niit\w*|muruniit\w*|muruala\w*|umbroh\w*|lehtede\s*korist\w*|lehekorist\w*|parkla\w*|parkimisala\w*|libedusetõrj\w*|lumekorist\w*|lume\s*lükk\w*|lume\s*äravedu|tänava\w*[-\s]äär\w*|plakat\w*\s*(korj|eemald)/i

/**
 * Testpäringud ei lähe raporti arvestusse (kliendi korduv palve 25.09.2026 —
 * "jätke testpäringud arvestusest välja"). Signaalid: agentuuri nimi/outline
 * või sõnum algab test-sõnaga ("testing, puhastage 45 tuutu" muster).
 */
const TEST_ACTOR = /outline/i
/** Alguses test-sõna VÕI sõnumis ise deklareeritud proovipäring/mõõtmistest
 * ("See on päringu proov", "Mõõtmise test, palun mitte müügipäringuna töödelda").
 * URL-i gtm_debug parameeter üksi testpäringut EI tõesta — hinnatakse sõnumi sisu. */
const TEST_MESSAGE = /^\s*(test|testing|testimine|testimaks)\b|päringu?\s+proov\b|mõõtmise\s+test\w*/i

export function isTestSubmission(row: FormSubmission): boolean {
  return (
    TEST_ACTOR.test(row.company) ||
    TEST_ACTOR.test(row.name) ||
    TEST_ACTOR.test(row.email) ||
    TEST_MESSAGE.test(row.message)
  )
}

/**
 * Tööotsingud ei ole hinnapäringud ja ei lähe raporti kontaktide arvestusse
 * (kliendi palve 02.10.2026 — "tööotsinguid ei peaks hinnapäringute hulka
 * arvestama, võtame need välja"; 24.09 tuli 2 pelga "Housekeeping"-sõnumiga
 * kontakti töötukassa.ee viite kaudu). Kehtib AINULT kontaktivormile —
 * career-vormi read on seaduslikud tööavaldused ja loendatakse career-all.
 * Signaalid: tööportaali viide, pelk ametinimetus sõnumis või selge
 * tööotsingu fraas.
 */
const JOB_BOARD_REFERRAL =
  /^referral:(www\.)?(tootukassa\.ee|cv\.ee|cvkeskus\.ee|cvonline\.|indeed\.|monster\.|goworkabit\.|tööportaal)/i
/** Sõnum on pelk ametinimetus (kuni paar sõna) — tööotsija, mitte tellimus. (\p{L}, sest \w ei kata kirillitsat.) */
const JOB_TITLE_MESSAGE =
  /^\s*(housekeeping|cleaner|cleaning\s*(lady|man|person)|koristaja\p{L}*|puhastaja\p{L}*|valvekoristaja\p{L}*|kojamees|hooldaja\p{L}*|уборщик\p{L}*|уборщиц\p{L}*)\s*[.!]?\s*$/iu
/** Selge tööotsingu fraas sõnumis. */
const JOB_INTENT_MESSAGE =
  /tööd\s+otsi|otsin\s+tööd|tööotsing|tööle\s+asum|vabu?\s+töökoh\w*|looking\s+for\s+(a\s+)?(job|work)|seeking\s+(a\s+)?(job|work)|job\s+application|ищу\s+работу|нужна\s+работа|application\s+for\s+the\s+position|hiring\s+manager|writing\s+to\s+apply|interested\s+in\s+(a|an|the)\s+[\p{L}./\s-]{0,40}position|curriculum\s+vitae|tööavaldus\w*/iu

export function isJobSeeker(row: FormSubmission): boolean {
  if (row.form !== "contact") return false
  return (
    JOB_BOARD_REFERRAL.test(row.source) ||
    JOB_TITLE_MESSAGE.test(row.message) ||
    JOB_INTENT_MESSAGE.test(row.message)
  )
}

/**
 * „Ainult kontaktandmed" päring (lisatud 28.12.2026): kontaktivormil on
 * sõnumina ainult telefon/messengeri info ilma teenuse- või objekti
 * kirjelduseta (nt „If you can't reach me by phone, message me on MAX or
 * WhatsApp +79156095894"). Selline rida JÄÄB kontaktpäringuks (contact arvu
 * sisse), aga märgistatakse eraldi, et „3 päringut" ei paisutaks
 * konversioonipilti ega loeks seda päris hinnapäringuna.
 */
const CONTACT_ONLY_SIGNAL =
  /\b(whatsapp|viber|telegram|signal|sms|max)\b|@[\w.+-]+\.\w+|https?:\/\/|\+?\d[\d\s\-()]{6,}\d|phone|telefon\w*|helista\w*|kirjuta\w*|message\s+me|call\s+me|contact\s+me/i
/** Iga teenuse/objekti sõna välistab „ainult kontaktandmed" tõlgenduse. */
const SERVICE_TOPIC_SIGNAL =
  /korist\w*|puhast\w*|hoold\w*|cleaning|clean\b|уборк\w*|чист\w*|akn\w*|akend\w*|põrand\w*|kontor\w*|büroo\w*|äripind\w*|ruum\w*\b|m²|m2\b|ruutmeet\w*|pakkum\w*|hinnap\w*|hinda\b|tellim\w*|remont\w*|ehitus\w*|lum\w*|muru\w*|parkla\w*|hoov\w*|fassaad\w*|vaip\w*|sanitaar\w*|\bwc\b|tualet\w*|korter\w*|maja\b|pesu\b|pesem\w*/i

export function isContactOnly(row: FormSubmission): boolean {
  if (row.form !== "contact") return false
  const msg = (row.message || "").trim()
  if (!msg) return false
  if (SERVICE_TOPIC_SIGNAL.test(msg)) return false
  return CONTACT_ONLY_SIGNAL.test(msg)
}

/** Exported for tests. */
export function classifyMaintenance(company: string, message: string): LeadMaintenance {
  if (MAINTENANCE_SIGNAL.test(message)) return "yes"
  if (ONEOFF_SIGNAL.test(message)) return "no"
  if (company.trim() && PREMISES_SIGNAL.test(message)) return "likely"
  return "no"
}

/**
 * Teenuse liik (siseruumid vs välikoristus) — kliendi palve 23.10.2026.
 * Kutsutakse ainult kui maintenance !== "no". Välikoristus peab olema
 * sõnaselge (OUTDOOR_SIGNAL); vastasel juhul kuulub päring äripindade
 * siseruumide hulka (indoor), null jäetakse määramata juhuks kui kumbki
 * signaal puudub (aggregaadis arvestatakse indoor'i hulka).
 */
export function classifyServiceKind(message: string): LeadServiceKind | null {
  if (OUTDOOR_SIGNAL.test(message)) return "outdoor"
  if (PREMISES_SIGNAL.test(message)) return "indoor"
  return null
}

/**
 * AI/rule-based service-kind classification for admin filters.
 * Used to auto-tag submissions on save and to backfill old rows so the
 * "Hoolduskoristus / Eritööd / Muu" filters actually match message content.
 * Career applications and job-seeking contact submissions are always "other".
 */
export function classifyServiceKindForFilter(
  row: Pick<FormSubmission, "form" | "message" | "company" | "source">,
): "maintenance" | "oneoff" | "other" {
  if (row.form === "career" || isJobSeeker(row as FormSubmission)) return "other"
  const message = row.message || ""
  const company = row.company || ""
  if (MAINTENANCE_SIGNAL.test(message)) return "maintenance"
  if (ONEOFF_SIGNAL.test(message) || OUTDOOR_SIGNAL.test(message)) return "oneoff"
  if (company.trim() && PREMISES_SIGNAL.test(message)) return "maintenance"
  if (PREMISES_SIGNAL.test(message)) return "maintenance"
  return "other"
}

function toLead(row: FormSubmission): LeadRow {
  const maintenance = classifyMaintenance(row.company, row.message)
  return {
    id: row.id,
    createdAt: row.createdAt,
    company: row.company.trim(),
    maintenance,
    serviceKind: maintenance !== "no" ? classifyServiceKind(row.message) : null,
    viaAds: Boolean(row.gclid) || /[?&]gclid=/.test(row.pageUrl) || row.source === "google_ads",
    source: row.source,
    pageUrl: row.pageUrl,
    summary: row.message.replace(/\s+/g, " ").trim().slice(0, 160),
    contactOnly: isContactOnly(row),
  }
}

function aggregate(rows: FormSubmission[], leads: LeadRow[] | null): FormsPeriod {
  const out: FormsPeriod = { contact: 0, career: 0, spam: 0, gclidLeads: 0, maintenanceLeads: 0, feeTotal: 0, profitTotal: 0, contactOnly: 0 }
  for (const row of rows) {
    if (row.isSpam) {
      out.spam += 1
      continue
    }
    if (row.form === "contact") out.contact += 1
    if (row.form === "contact" && isContactOnly(row)) out.contactOnly = (out.contactOnly ?? 0) + 1
    if (row.form === "career") out.career += 1
    if (row.form === "contact" && row.gclid) out.gclidLeads += 1
    const fee = Number(row.fee)
    if (Number.isFinite(fee)) out.feeTotal += fee
    const profit = Number(row.profit)
    if (Number.isFinite(profit)) out.profitTotal += profit
  }
  if (leads) {
    out.maintenanceLeads = leads.filter((l) => l.maintenance !== "no").length
    /* Teenuse liigi jaotus (kliendi palve 23.10.2026): välikoristus on
     * sõnaselge signaal; ülejäänud hoolduspäringud = siseruumide äripinnad. */
    out.maintenanceOutdoor = leads.filter((l) => l.maintenance !== "no" && l.serviceKind === "outdoor").length
    out.maintenanceIndoor = out.maintenanceLeads - out.maintenanceOutdoor
  }
  out.feeTotal = Math.round(out.feeTotal * 100) / 100
  out.profitTotal = Math.round(out.profitTotal * 100) / 100
  return out
}

/** ISO-kuupäeva nihutamine päevade võrra (UTC). */
function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Kahe ISO-kuupäeva vahe päevades, KAASA ARVATUD mõlemad otsad. */
function inclusiveDays(start: string, end: string): number {
  const ms = new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()
  return Math.round(ms / 86_400_000) + 1
}

/**
 * Päringute tegelik aken (kliendi palve 09.10.2026): vormipäringud
 * salvestuvad reaalajas, seega peab raport kajastama KÕIKI päringuid kuni
 * genereerimishetkeni (reede hommik) — Google'i statistika ~2-päevane
 * viivitus ei tohi päringuid raportist välja jätta (08.10 saabunud päring
 * jäi 01.10–07.10 aknaga raportist puudu). Eelmine aken on sama pikk ja
 * lõpeb vahetult enne käesoleva algust, et nädalavõrdlus oleks õiglane.
 */
export function formsWindow(period: ReportPeriod, now?: Date): { start: string; end: string; prevStart: string; prevEnd: string } {
  const start = period.start
  const end = now ? isoDate(now) : period.end
  const days = Math.max(inclusiveDays(start, end), 1)
  const prevEnd = shiftDays(start, -1)
  const prevStart = shiftDays(prevEnd, -(days - 1))
  return { start, end, prevStart, prevEnd }
}

export async function pullForms(period: ReportPeriod, now?: Date): Promise<FormsData> {
  const win = formsWindow(period, now)
  const [curRowsAll, prevRowsAll] = await Promise.all([
    getFormSubmissions({ from: win.start, to: win.end }),
    getFormSubmissions({ from: win.prevStart, to: win.prevEnd }),
  ])

  /* 26.10.2026: käsitsi logitud telefoni/e-posti päringud (channel phone/email)
   * EI ole veebivormi päringud — raporti arvud mõõdavad veebikanalit (Ads/GSC
   * võrdlus), seega jäävad käsitsi-read siit välja. Nad on nähtavad paringud-
   * adminis koos müügistaatusega; müügitoru tasuvusanalüüs tuleb eraldi. */
  const isWebForm = (r: FormSubmission) => (r.channel ?? "form") === "form"
  const counted = (r: FormSubmission) => isWebForm(r) && !isTestSubmission(r) && !isJobSeeker(r)
  const curRows = curRowsAll.filter(counted)
  const prevRows = prevRowsAll.filter(counted)

  const leads = curRows
    .filter((row) => row.form === "contact" && !row.isSpam)
    .map(toLead)

  const pageCounts = new Map<string, number>()
  for (const row of curRows) {
    if (row.isSpam || !row.pageUrl) continue
    pageCounts.set(row.pageUrl, (pageCounts.get(row.pageUrl) ?? 0) + 1)
  }
  const topPages = [...pageCounts.entries()]
    .map(([pageUrl, count]) => ({ pageUrl, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  const current = aggregate(curRows, leads)
  current.tests = curRowsAll.filter(isTestSubmission).length
  current.jobSeekers = curRowsAll.filter((r) => !isTestSubmission(r) && isJobSeeker(r)).length
  const previous = aggregate(prevRows, null)
  previous.tests = prevRowsAll.filter(isTestSubmission).length
  previous.jobSeekers = prevRowsAll.filter((r) => !isTestSubmission(r) && isJobSeeker(r)).length

  return {
    current,
    previous,
    topPages,
    leads,
    window: win,
  }
}
