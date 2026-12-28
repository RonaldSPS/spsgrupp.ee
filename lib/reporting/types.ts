/**
 * Shared types for the weekly marketing report (lib/reporting/*).
 * The snapshot is the full structured data pull for one week; it is stored
 * as JSONB in weekly_reports (or data/weekly-reports.json as fallback) so
 * week-over-week trends survive beyond GSC's 16-month window.
 */

export interface ReportPeriod {
  start: string
  end: string
  prevStart: string
  prevEnd: string
}

export interface MetricSet {  sessions: number
  users: number
  newUsers: number
  engagementRate: number
  keyEvents: number
}

export interface Ga4Channel {
  channel: string
  sessions: number
  keyEvents: number
}

export interface Ga4Page {
  path: string
  sessions: number
}

/** Per-day session counts - used for the tracking-health check (outages). */
export interface Ga4Daily {
  date: string
  sessions: number
}

/** AI-otsingutest tulnud suunamised (chatgpt.com, perplexity.ai jm) — lisatud
 *  12.11.2026 AI-leitavuse seire tarbeks. Valikuline — vanadel snapshotidel puudub. */
export interface Ga4AiReferrals {
  current: number
  previous: number
  /** Millistest AI-domeenidest sessioonid tulid (jooksev periood). */
  sources: { source: string; sessions: number }[]
}

export interface Ga4Data {
  current: MetricSet
  previous: MetricSet
  channels: Ga4Channel[]
  topPages: Ga4Page[]
  daily: Ga4Daily[]
  aiReferrals?: Ga4AiReferrals
}

export interface GscTotals {
  clicks: number
  impressions: number
  ctr: number
  position: number
  /** Days in the period, for per-day averages. */
  days: number
}

/**
 * Küpsisevaba lehevaatamiste analüütika (page_views tabel, 25.11.2026).
 * Sõltumatu consent-valikust ja GA4-st, seega usaldusväärne liiklusnäitaja
 * ka siis, kui analytics_storage on külastajatel „denied”.
 */
export interface PageViewsTotals {
  views: number
  /** Päevaste unikaalsete külastajate summa (hash sisaldab kuupäeva). */
  visitors: number
}

export interface PageViewsDay {
  /** Europe/Tallinn kuupäev YYYY-MM-DD. */
  date: string
  views: number
  visitors: number
}

export interface PageViewsReferrer {
  /** '' = otsene/teadmata. */
  host: string
  views: number
}

export interface PageViewsPath {
  path: string
  views: number
}

export interface PageViewsData {
  current: PageViewsTotals
  previous: PageViewsTotals
  daily: PageViewsDay[]
  referrers: PageViewsReferrer[]
  topPaths: PageViewsPath[]
}

export interface GscQuery {
  query: string
  clicks: number
  impressions: number
  ctr: number
  position: number
  /** Maandumisleht (dominant page by impressions), set on newQueries when known. */
  page?: string
}

export interface GscPage {
  page: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}

/** One query×page row — which landing page Google serves for a query. */
export interface GscQueryPage {
  query: string
  page: string
  clicks: number
  impressions: number
  position: number
}

/** Aggregated stats for one tracked keyword family (märksõnapere). */
export interface KeywordFamilyStat {
  id: string
  label: string
  current: { impressions: number; clicks: number; position: number | null }
  previous: { impressions: number; clicks: number; position: number | null }
  /** Maandumisleht: dominant landing page in the current period, by impressions. */
  carrier?: { page: string; impressions: number } | null
  /** Previous period's dominant page — for carrier-swap detection. */
  prevCarrier?: { page: string; impressions: number } | null
  /** Soovitud (kanooniline) maandumisleht selle pere jaoks — kliendi direktiiv:
   * märksõna peab suunama ÕIGELE lehele (nt „hoolduskoristus" → hoolduskoristuse
   * leht, mitte kontori-koristus või blogi). null = sihtmärki pole määratud. */
  targetPage?: string | null
  /** Kas dominantne maandumisleht VASTAB sihtmärgile. null = carrier puudub/sihtmärki pole. */
  carrierMatchesTarget?: boolean | null
}

/**
 * Ühe päeva GSC koond jooksva perioodi kohta (lisatud 28.12.2026).
 * Kasutatakse näitamiste anomaaliate (ühe päeva hüpe) tuvastamiseks:
 * 23.12.2026 oli 1164 näitamist vs mediaan ~400 ja ainult 2 klikki, mis
 * moonutas kogu nädala CTR-i ja positsiooni järeldusi.
 */
export interface GscDaily {
  date: string
  clicks: number
  impressions: number
  position: number
}

export interface GscQueryBreakdown {
  /** Returned query rows matching SPS's brand convention. */
  brand: { clicks: number; impressions: number }
  /** Returned query rows that are not brand queries. */
  nonBrand: { clicks: number; impressions: number }
  /** Overall totals minus all returned query rows (queries GSC did not expose). */
  unattributed: { clicks: number; impressions: number }
}

export interface GscData {
  current: GscTotals
  previous: GscTotals
  /** Full-query-set attribution before topQueries truncation; absent on old snapshots. */
  queryBreakdown?: { current: GscQueryBreakdown; previous: GscQueryBreakdown }
  /** Jooksva perioodi päevased näitamised/klikid (anomaaliate tuvastus). Puudub vanadel snapshotidel. */
  daily?: GscDaily[]
  /** Current period queries by impressions (up to ~100 kept in the snapshot). */
  topQueries: GscQuery[]
  /** Previous period queries, kept whole for position-movement matching. */
  prevQueries: GscQuery[]
  topPages: GscPage[]
  families: KeywordFamilyStat[]
  /** Queries present now but absent (or ~invisible) in the previous period. */
  newQueries: GscQuery[]
}

export interface AdsCampaign {
  name: string
  status: string
  cost: number
  clicks: number
  impressions: number
  ctr: number
  avgCpc: number
  conversions: number
  allConversions: number
  impressionShare: number | null
  rankLostIS: number | null
  budgetLostIS: number | null
  topIS: number | null
  absTopIS: number | null
}

export interface AdsTerm {
  term: string
  campaign: string
  cost: number
  clicks: number
  impressions: number
  conversions: number
}

export interface AdsKeyword {
  keyword: string
  matchType: string
  qualityScore: number | null
  campaign: string
  cost: number
  clicks: number
  impressions: number
  conversions: number
}

/**
 * Ads'i konversioonid toimingu kaupa („Conversions" veerg = ainult primaarsed
 * toimingud). Kliendi palve 01.10.2026: eristada päris hinnapäringud telefoni
 * ja e-posti klikkidest — kategooria alusel (SUBMIT_LEAD_FORM = vorm,
 * CONTACT / PHONE_CALL_LEAD = telefon/e-post klikk).
 */
export interface AdsConversionBreakdown {
  name: string
  category: string
  conversions: number
}

/** Kampaaniate alamhulk koondandmetega (nt P26 test või praegune seadistus). */
export interface AdsSplit {
  campaigns: AdsCampaign[]
  totals: { cost: number; clicks: number; impressions: number; conversions: number }
  topTerms: AdsTerm[]
}

export interface AdsData {
  available: boolean
  campaigns: AdsCampaign[]
  brand: { cost: number; clicks: number; conversions: number }
  nonBrand: { cost: number; clicks: number; conversions: number }
  topTerms: AdsTerm[]
  keywords: AdsKeyword[]
  totals: { cost: number; clicks: number; impressions: number; conversions: number }
  /** Valikuline — vanades salvestatud raportites puudub. */
  conversionBreakdown?: AdsConversionBreakdown[]
  /**
   * P26 paralleeltest (AI-juhitud, eraldi eelarve — praegust seadistust EI
   * mõjutata; plaan: raportid/google-ads-analuus-ja-paralleelne-test-2026-10-14.md).
   * Kampaaniad tunneb prefiksist ADS_P26_PREFIX (strategy.ts).
   * Puudub, kui kontol pole (veel) ühtegi P26 kampaaniat liiklusena nähtaval.
   */
  p26?: AdsSplit
  /** Praegune (olemasolev) seadistus = kõik mitte-P26 kampaaniad — võrdlus P26-ga. Seatud ainult siis, kui p26 on olemas. */
  baseline?: AdsSplit
}

export interface FormsPeriod {
  contact: number
  career: number
  spam: number
  /** Contact submissions carrying a gclid = attributable to Google Ads. */
  gclidLeads: number
  /** Contact submissions wanting regular maintenance cleaning (yes + likely). */
  maintenanceLeads: number
  /**
   * Hoolduspäringute jaotus teenuse liigi järgi (kliendi palve 23.10.2026:
   * kontorite/äripindade hoolduskoristus ja välikoristus ERALDI raportis).
   * indoor + outdoor = maintenanceLeads. Valikuline — vanadel snapshotidel puudub.
   */
  maintenanceIndoor?: number
  maintenanceOutdoor?: number
  feeTotal: number
  profitTotal: number
  /** Testpäringud, mis jäeti arvestusest välja (forms.ts isTestSubmission). */
  tests?: number
  /** Tööotsingud (kontaktivorm), mis jäeti arvestusest välja (forms.ts isJobSeeker, kliendi palve 02.10.2026). */
  jobSeekers?: number
  /**
   * Kontaktpäringud, mille sõnumis on ainult kontaktandmed / palve helistada või
   * kirjutada (nt MAX/WhatsApp + number) ilma teenuse- või objekti kirjelduseta
   * (forms.ts isContactOnly, lisatud 28.12.2026). Nad JÄÄVAD `contact` arvu sisse
   * (päris kontaktid), aga on eraldi välja toodud, et konversioonipilt ei paisutaks.
   * Valikuline — vanadel snapshotidel puudub.
   */
  contactOnly?: number
}

/**
 * Päringu klassifikatsioon põhieesmärgi (regulaarne hoolduskoristus B2B) suhtes:
 *   yes    = sõnumis on selge korduvus/sagedus või lepingu viide
 *   likely = ettevõtte äripinna koristus ilma ühekordse töö märgita
 *   no     = ühekordne töö, B2C-laadne või muu
 */
export type LeadMaintenance = "yes" | "likely" | "no"

/**
 * Teenuse liik (kliendi palve 23.10.2026 — hoolduskoristus siseruumides
 * eraldi välikoristusest):
 *   indoor  = äripinna siseruumide hoolduskoristus (kontorid, kaubandus, tootmine)
 *   outdoor = välikoristus (kõnniteed, hoovid, parklad, muru, lumekoristus jm)
 * Määratakse ainult kui maintenance !== "no"; null = kumbki signaal puudub
 * (arvestatakse indoor'i hulka — välikoristus peab olema sõnaselge).
 */
export type LeadServiceKind = "indoor" | "outdoor"

export interface LeadRow {
  id: number
  createdAt: string
  company: string
  maintenance: LeadMaintenance
  /** Teenuse liik (siseruumid vs välikoristus) — seatud kui maintenance !== "no". Puudub vanadel raportitel. */
  serviceKind?: LeadServiceKind | null
  /** Ads-seos: gclid väli, gclid page_url-s või source = google_ads. */
  viaAds: boolean
  /** Kanal (source-kood, nt google_ads / organic:google / direct; "" = teadmata). */
  source: string
  pageUrl: string
  /** Sõnumi lühikokkuvõte (üks rida, kuni ~160 märki). */
  summary: string
  /**
   * Sõnumis on ainult kontaktandmed / palve ühendust võtta ilma teenuse
   * kirjelduseta (forms.ts isContactOnly). Lisatud 28.12.2026; vanadel
   * snapshotidel puudub.
   */
  contactOnly?: boolean
}

export interface FormsData {
  current: FormsPeriod
  previous: FormsPeriod
  topPages: { pageUrl: string; count: number }[]
  /** Nädala kontaktpäringud (spämmita) kvaliteedikontrolliks — uusimad ees. */
  leads: LeadRow[]
  /**
   * Päringute tegelik aken (kliendi palve 09.10.2026): vormipäringud on
   * reaalajas, seega ulatub aken raporti genereerimishetkeni — mitte
   * GSC/GA4/Ads-i ~2-päevase viivitusega perioodi lõppu. Eelmine aken on
   * sama pikk, et nädalavõrdlus oleks õiglane. Puudub vanadelt snapshotidelt.
   */
  window?: { start: string; end: string; prevStart: string; prevEnd: string }
}

/**
 * „Lehekülje arendus" — mis muudatusi lehel vahetult enne raportit tehti
 * (git-põhine, changes.ts). Kliendi palve 08.10.2026: raport võtaks inimkeeles
 * kokku, mis täiendusi süsteemi/lehtede sisus tehti ja kas avaldati blogisid.
 */
export type SiteChangeGroupKey = "blog" | "content" | "seo" | "technical"

export interface SiteChangeGroup {
  key: SiteChangeGroupKey
  /** Commitide arv selles grupis (items on lühendatud väljavõte). */
  count: number
  /** Puhastatud inimkeelsed lühikirjeldused (kuni 8). */
  items: string[]
}

export interface SiteChanges {
  /** Ajavahemik (ISO): eelmise nädala raporti genereerimisaeg → selle raporti oma. */
  since: string
  until: string
  /** Aknasse jäänud commitide koguarv (0 = muudatusi ei tehtud). */
  commits: number
  /** Avaldatud blogipostituste pealkirjad (uued prepared/posts JSON-id). */
  newBlogPosts: string[]
  groups: SiteChangeGroup[]
  /**
   * Kõigi selles raportis näidatud commitide hash'id — järgmine raport
   * kasutab neid „mitte kunagi näidatud" järelhaavade tuvastuseks
   * (changes.ts catch-up). Valikuline, sest vanadel snapshotidel puudub.
   */
  commitHashes?: string[]
  /** LLM-i kliendikeelne kokkuvõte; puudub, kui LLM seadistamata või ebaõnnestus. */
  summary?: string
  /**
   * data/git-history.json genereerimisaeg (ISO). Näitab, kui värske on
   * muudatuste andmeallikas. Valikuline — vanadel snapshotidel puudub.
   */
  historyGeneratedAt?: string
  /**
   * true = git-ajalugu on genereeritud enne raporti akent, seega 0 muudatust
   * ei tõesta, et muudatusi ei tehtud (lisatud 28.12.2026).
   */
  stale?: boolean
}

/**
 * Geo-grid: kohaliku Maps-nähtavuse mõõtmine linnaosade kaupa (geogrid.ts).
 * rank 1–20 = SPS Grupi kirje positsioon Places Text Search tulemustes
 * (~1,5 km asukohabiasiga); null = ei esine esimese 20 seas.
 * Valikuline — vanadel snapshotidel puudub (render guards nagu changes'il).
 */
export interface GeoGridPoint {
  key: string
  label: string
  lat: number
  lng: number
}

export interface GeoGridMeasuredPoint extends GeoGridPoint {
  rank: number | null
}

export interface GeoGridSummary {
  /** Mitu punktist leidis meie kirje top-20 seas. */
  found: number
  top3: number
  top10: number
  /** Keskmine koht üle kõigi punktide; leidmata = 21 (LocalFalconi 20+ konventsioon). */
  avgRank: number
}

export interface GeoGridKeywordRun {
  keyword: string
  measuredAt: string
  points: GeoGridMeasuredPoint[]
  summary: GeoGridSummary
  /** Deltad eelmise nädala raporti vastu (kui see geogrid'i sisaldas) — e-kiri/admin ei pea eelmist raportit laadima. Negatiivne deltaAvgRank = parem. */
  deltaAvgRank?: number
  deltaTop10?: number
  deltaTop3?: number
}

export interface GeoGridData {
  keywords: GeoGridKeywordRun[]
}

/* ------------------------------------------------------------------ */
/* AI-nähtavus (ai-visibility.ts — kas AI-otsingud SPS-i soovitavad)    */
/* ------------------------------------------------------------------ */

/** Üks päringu tulemus snapshot'is (täisvastust EI hoita — see on CLI logis). */
export interface AiVisibilityPromptRow {
  id: string
  locale: string
  /** null = päring ebaõnnestus (API viga/timeout). */
  sps: boolean | null
  competitors: string[]
  domains: string[]
  /** Lühike kontekstinipp SPS-mainimise ümbert („mis kontekstis"). Puudub vanadel snapshotidel ja kui SPS-i ei mainitud. */
  snippet?: string
}

export interface AiVisibilityProviderSummary {
  provider: string
  asked: number
  mentioned: number
  failed: number
  /** Muutus eelmise NÄDALA raporti sama teenuse mentioned-arvu suhtes (kui oli). */
  deltaMentioned?: number
  prompts: AiVisibilityPromptRow[]
}

/**
 * AI-seire koond (12 fikseeritud päringut × seadistatud teenused).
 * Valikuline — puudub vanadel raportitel ja kui ühtegi AI API võtit pole.
 */
export interface AiVisibilityData {
  generatedAt: string
  providers: AiVisibilityProviderSummary[]
  /** Konkurendi mainimiste koond üle teenuste (sagedusjärjekorras). */
  topCompetitors: [string, number][]
  /** Tsiteeritud domeenide koond üle teenuste (kuhu off-page tööd suunata). */
  topDomains: [string, number][]
}

export interface OfflineConversionUploadStatus {
  /** Timestamp of the last upload run that reached Google (UTC ISO). */
  lastRunAt: string | null
  /** Form-inquiry events Google reported OK in the last run. */
  formSuccess: number
  /** Form-inquiry events Google reported errors for in the last run. */
  formErrors: number
  /** Won-contract events Google reported OK in the last run. */
  wonSuccess: number
  /** Won-contract events Google reported errors for in the last run. */
  wonErrors: number
  /** Whether the last run had any Google-side processing errors. */
  hasErrors: boolean
  /** Google Data Manager request ID from the last run. */
  requestId: string | null
  /** Human-readable overall status. */
  status: "ok" | "partial" | "failed" | "missing"
  /** Estonian explanation for the report UI. */
  note: string
}

export interface ReportSnapshot {
  generatedAt: string
  period: { start: string; end: string; prevStart: string; prevEnd: string }
  ga4: Ga4Data | null
  gsc: GscData | null
  ads: AdsData | null
  forms: FormsData | null
  /** Küpsisevaba liiklus (page_views) — consent-sõltumatu ristkontroll GA4-le. Valikuline (vanad raportid, DB maas). */
  pageViews?: PageViewsData
  /** Lehel tehtud muudatused alates eelmisest raportist — valikuline (vanades raportites/git-history puududes puudub). */
  changes?: SiteChanges
  /** Geo-grid märksõnade Maps-nähtavusest — valikuline (puudub vanadel raportitel / kui Places API pole seadistatud). */
  geogrid?: GeoGridData
  /** AI-nähtavuse seire (ChatGPT/Perplexity/Gemini soovitused) — valikuline (puudub vanadel raportitel / kui AI API võtit pole). */
  aiVisibility?: AiVisibilityData
  /** Sõnaselge vahelejätmise põhjus; puudub vanadel raportitel ja mõõdetud jooksudel. */
  aiVisibilityStatus?: "skipped_no_keys"
  /** Offline-konversioonide üleslaadimise staatus Google'i poolel (puudub vanadel raportitel). */
  offlineConversions?: OfflineConversionUploadStatus
  /** Per-source failure notes (a failing API must not kill the whole report). */
  errors: string[]
}

export type InsightArea = "seo" | "ads" | "ga4" | "forms" | "strategy"
export type InsightSeverity = "negative" | "warning" | "opportunity" | "positive"

export interface Insight {
  area: InsightArea
  severity: InsightSeverity
  title: string
  detail: string
  /** Järgmine samm - concrete next action. */
  action: string
}

export interface StoredReport {
  id: number
  weekStart: string
  weekEnd: string
  createdAt: string
  snapshot: ReportSnapshot
  insights: Insight[]
  /** LLM-written Estonian narrative ("" when ANTHROPIC_API_KEY is unset). */
  narrative: string
  emailSentAt: string | null
  emailError: string
}
