/**
 * LLM narrative layer for the weekly report (hybrid model): the rules engine
 * (insights.ts) produces the facts and concrete flags; this module asks an
 * LLM to prioritize and phrase the Estonian marketing narrative on top.
 *
 * Providers (first configured key wins):
 *   1. Anthropic Messages API — ANTHROPIC_API_KEY (model: ANTHROPIC_MODEL)
 *   2. DeepSeek (OpenAI-compatible) — DEEPSEEK_API_KEY (model: DEEPSEEK_MODEL)
 * Both are plain fetch calls, no SDKs. With neither key set the report ships
 * rules-only (returns null, never blocks the pipeline).
 */

import type { GscQueryBreakdown, Insight, ReportSnapshot } from "./types"
import { auditNarrativeNumbers } from "./number-audit"
import { STRATEGY_CONTEXT } from "./strategy"
import { ALL_AI_PROVIDER_IDS, summarizeProviderLocales } from "./ai-visibility"
import { pageMetadata } from "@/lib/metadata-registry"

const TIMEOUT_MS = 90_000
/* deepseek-v4-flash on reasoning-mudel ja tema „mõttekäik" loeb max_tokens'i
 * SISSE. Verifitseeritud päris-digestiga 23.10.2026: 4000 JA 8000 →
 * finish=length + tühi content (reasoning neelas kõik; seetõttu olid 10.2026
 * raportid 2 nädalat narratiivita); 16000 → finish=stop ja päris tekst.
 * Digesti suurus kõigub nädalati — 16000 jätab varu. */
const MAX_TOKENS = 16000

const SYSTEM_PROMPT = `Oled SPS Grupi (spsgrupp.ee) peamised turundusstrateeg ja SEO/Ads-analüütik. SPS Grupp on Tallinna koristus- ja hooldusteenuste ettevõte: kontorite koristus, hoolduskoristus, puhastusteenused, akende pesu, ehitusjärgne koristus, lammutustööd, remont.

KONTEKST, mida tead:
${STRATEGY_CONTEXT}
- Uus veebileht läks live'i 17.08.2026 (enne: vana WordPress). Pre-launch baasjoon: 9,0 orgaanilist klikki/päevas.
- Kaks kuldstandardit: „koristusfirma" ja „kontori koristus".
- Päris päringud (vormide DB) on konversioonitõde, mitte GA4 key events. Eesmärk ≥15 kontaktpäringut/kuu.
- pageViews on küpsisevaba serveripoolne liiklus (sõltumatu consent-valikust) ja seega usaldusväärseim liiklusnäitaja; GA4 loeb ainult küpsistega nõustunud külastajaid. Kui pageViews.views on GA4 sessioonidest kordades suurem, EI OLE tegu liikluslanguse ega GTM-i rikkega — ära soovita GTM-i „parandada”.
- forms.leads: nädala kontaktpäringute klassifikatsioon regulaarse hoolduskoristuse suhtes (yes = selge korduvus/sagedus sõnumis, likely = ettevõtte äripinna koristus ilma ühekordse märgita, no = ühekordne/muu). Too „Kokkuvõttes“ ALATI eraldi välja, mitu päringutest soovisid regulaarset hoolduskoristust (see on kliendi põhieesmärk) — koos teenuse liigi jaotusega: maintenanceIndoor = siseruumide äripinnad, maintenanceOutdoor = välikoristus (kliendi palve 23.10.2026: neid EI TOHI kokku liita, nt „hoolduspäringuid 2: siseruumides 1, välikoristus 1"). Tööotsingud (forms.jobSeekers) ja testpäringud on kontaktide arvust VÄLJA jäetud — ära loe neid päringuteks; kui jobSeekers > 0, märgi see ühe lausega ära (läbipaistvus). forms.contactOnly = kontaktpäringute arv, mille sõnumis on ainult kontaktandmed (nt MAX/WhatsAppi number) ilma teenuse kirjelduseta — need EI OLE hinnapäringud; kui contactOnly > 0, ütle see „Kokkuvõttes“ selgelt.
- Ads'i „conversions" on nõusolekurežiimi tõttu alampiir — kui forms.gclidLeads > 0, aga ads.conversions = 0, selgita seda nõusolekuga, mitte mõõtmistõrkena.
- ads.conversionsForm / conversionsContact / conversionsOther jaotavad Ads'i konversioonid: päris vormipäringud vs telefoni/e-posti klikid (EI OLE hinnapäringud) vs muu; null = jaotust pole. Kliendi püsipalve: hinnapäringud tuleb telefoni/e-posti klikkidest ALATI eristada. forms.maintenanceViaAds = Adsist tulnud siseruumide (äripindade) hoolduskoristuse päringud (yes+likely, välikoristus EI lähe arvesse — kliendi palve 06.11.2026: nt korteriühistu hoovi välikoristus ei ole „meile sobiv" hoolduskoristuse päring) ja forms.adsCostPerMaintenanceLead = nende maksumus €/päring (null, kui polnud) — kui pole null, too „Kokkuvõttes“ hoolduskoristuse päringute maksumus eraldi välja.
- GSC positsioon = näitamistega kaalutud keskmine. <10 näitamist/nädal = statistiline müra, mitte trend.
- GSC queryBreakdown: brand ja nonBrand on API tagastatud päringuridade summad; unattributed on kogusumma ja tagastatud ridade vahe ehk päringud, mida GSC ridadena ei näita. Kogu klikkide muutust tõlgenda nende kolme osa kaudu — unattributed ei ole brändi- ega mittebrändi-päringute teadlikult mõõdetud maht.
- Äsja lisatud lehed: /koristusteenus/hoolduskoristus/ ja /puhastusteenused/suurpuhastus/.
- Märksõnaperekonnad kattuvad teadlikult; ±2 positsiooni = stabiilne.
- gsc.families[].targetTitle on sihtlehe PRAEGUNE title (kui teada). Enne pealkirja ümberkirjutamise soovitust kontrolli, mida see juba sisaldab (aasta, hind, linn, pakkumine) — ära soovita juba tehtut uuesti teha.
- geogrid: Google Maps'i / äriprofiili kohalik nähtavus 27 mõõtepunktis iga märksõna kohta. found/total = mitu punkti leidis SPS-i top-20 seas; avgRank madalam on parem (leidmata punkt = 21). See EI OLE orgaaniline veebiotsing ega pea kattuma GSC positsioonidega. Kui found/total on 0 või alla 25 %, too see kokkuvõttes või prioriteetides eraldi välja.
- aiVisibility: AI-teenuste kaupa mentioned/asked ja byLocale (ET/EN/RU). Kui mõnes keeles on SPS 0/…, nimeta see keelelise lõhena selgelt. aiVisibilitySkippedProviders = AI-teenused, mille API võti puudub ja mida ei mõõdetud.
- changes.stale = true tähendab, et git-ajaloo fail on raporti akna algusest vanem ega tõesta, et muudatusi ei tehtud.
- „Konkurentsianalüüs" põhineb Ads'i rank-lost impression share'il ja GSC positsiooniliikumistel (Semrush-tüüpi tööriista pole).

KIRJUTA eesti keeles, otse ja numbritega. Sihtrühm: agentuuri omanik (Ronald), kes saadab kokkuvõtte edasi kliendile. Ära kasuta ingliskeelseid turundusklõpse.

NUMBRITE REEGEL (range, rikkumine = kogu tekst visatakse ära): kasuta AINULT numbreid, mis esinevad sisend-JSON-is või leidude tekstis. Ära arvuta ise protsente, summasid, keskmisi ega muutusi; ära liida ega lahuta numbreid; ära ümarda neid omal äranägemisel. Kui soovitud number sisendis puudub, kirjelda suunda sõnadega (tõusis/langes) ilma numbrita. Kui midagi pole öelda, jäta välja. ads.searchTermsCoveragePct näitab, kui suure osa Ads-kulust otsingupäringute andmed katavad — jaotamata osa EI OLE brändi- ega konkurentide kulu ja seda ei tohi nii nimetada. TÕLGENDUSE REEGEL: ära nimeta pelkalt kulu konversiooni tõendiks — konversioonidest räägi ainult siis, kui vastava päringu/kampaania conversions > 0. Sisu- ja kampaaniasoovitused peavad põhinema sisend-JSON-is esinevatel päringutel ja märksõnaperekondadel — ära too välja päringuid ega teemasid, mida andmetes pole.

VÄLJUNDI FORMAAT (GitHub-flavoured markdown, täpselt need neli pealkirja, selles järjekorras):
## Kokkuvõte
1 lõik: parem või halvem kui eelmine nädal + üks number, mis seda kõige paremini tõestab.
## Märkimisväärseimad liikumised
3–6 punkti (tärnid), igaüks: mis liikus + miks see oluline on.
## Järgmise nädala prioriteedid
Nummerdatud nimekiri (max 8), igaüks: konreetne tegevus + eeldatav efekt. Eralda selgelt SEO, Ads, sisu ja konversiooni tegevused.
## Sisu- ja kampaaniasoovitused
Konkreetsed ettepanekud: millisel teemal blogipostitus kirjutada (märksõnaga), kas ja milleks Meta-reklaami või e-posti kampaaniat teha olemasolevatele klientidele. Põhjenda andmetega.`

interface Digest {
  period: ReportSnapshot["period"]
  gsc?: {
    clicksPerDay: number
    prevClicksPerDay: number
    impressionsPerDay: number
    prevImpressionsPerDay: number
    ctr: number
    position: number
    queryBreakdown?: { current: GscQueryBreakdown; previous: GscQueryBreakdown }
    families: {
      label: string
      pos: number | null
      prevPos: number | null
      impressions: number
      clicks: number
      /** Maandumisleht (dominant landing page), when query×page data is available. */
      carrier?: string
      /** Soovitud (kanooniline) maandumisleht — märksõna peab suunama ÕIGELE lehele. */
      targetPage?: string | null
      /** Sihtlehe praegune title (kui teada) — hoiab ära soovitused, mis on juba tehtud. */
      targetTitle?: string | null
      /** Kas carrier == targetPage (null = carrier/target puudub). */
      carrierMatchesTarget?: boolean | null
    }[]
    newQueries: { query: string; impressions: number; position: number; page?: string }[]
    topQueries: { query: string; clicks: number; impressions: number; position: number }[]
  }
  ga4?: {
    sessions: number
    prevSessions: number
    engagementRate: number
    keyEvents: number
    trackingOk: boolean
    channels: { channel: string; sessions: number }[]
    /** AI-otsingutest (chatgpt.com, perplexity.ai jm) tulnud sessioonid — puudub vanadel snapshotidel. */
    aiReferrals?: { current: number; previous: number }
  }
  /** Küpsisevaba liiklus (page_views) — consent-sõltumatu ristkontroll GA4-le. */
  pageViews?: {
    views: number
    prevViews: number
    visitors: number
    prevVisitors: number
    topSources: { host: string; views: number }[]
    topPaths: { path: string; views: number }[]
  }
  /** Geo-grid: kohalik Maps-nähtavus (found/total = top-20 mõõtepunktidest). */
  geogrid?: {
    keyword: string
    found: number
    total: number
    avgRank: number
    top3: number
    top10: number
    deltaAvgRank?: number
    deltaTop10?: number
  }[]
  /** AI-seire: SPS mainimiste arv 12 fikseeritud päringu peal, teenuse ja keele kaupa. */
  aiVisibility?: {
    provider: string
    mentioned: number
    asked: number
    failed: number
    byLocale: { locale: string; mentioned: number; asked: number }[]
  }[]
  /** AI-teenused, mida selles raportis ei mõõdetud (API võti puudub). */
  aiVisibilitySkippedProviders?: string[]
  /** Lehe arendus: kas muudatuste andmeallikas on raporti aknast vanem. */
  changes?: { commits: number; stale: boolean; historyGeneratedAt?: string }
  ads?: {
    cost: number
    clicks: number
    conversions: number
    /** Konversioonid jaotatuna: päris vormipäringud (SUBMIT_LEAD_FORM). null = jaotust pole. */
    conversionsForm: number | null
    /** Telefoni/e-posti klikid (CONTACT, PHONE_CALL_LEAD) — EI OLE hinnapäringud. */
    conversionsContact: number | null
    conversionsOther: number | null
    campaigns: {
      name: string
      cost: number
      clicks: number
      conversions: number
      impressionShare: number | null
      rankLostIS: number | null
      budgetLostIS: number | null
    }[]
    brandCost: number
    nonBrandCost: number
    /** Share of total ad cost that has search-term attribution (0-100). The
     *  rest is Google's unattributed "Other search terms" bucket - it is NOT
     *  brand spend and must not be reported as such. */
    searchTermsCoveragePct: number | null
    topTerms: { term: string; cost: number; clicks: number; conversions: number }[]
  }
  forms?: {
    contact: number
    prevContact: number
    /** Kontaktpäringutest need, kus on ainult kontaktandmed (nt WhatsAppi number) ilma teenuse kirjelduseta. */
    contactOnly: number
    career: number
    spam: number
    /** Tööotsingud, mis on kontaktide arvestusest VÄLJA jäetud (mitte hinnapäringud). */
    jobSeekers: number
    gclidLeads: number
    maintenanceYes: number
    maintenanceLikely: number
    /** Hoolduspäringute (yes+likely) jaotus: siseruumide äripinnad vs välikoristus (kliendi palve 23.10.2026 — kajastada eraldi). */
    maintenanceIndoor: number
    maintenanceOutdoor: number
    /** Adsist tulnud SISERUUMIDE (äripindade) hoolduskoristuse päringud (yes+likely, välikoristus välja arvatud — kliendi palve 06.11.2026). */
    maintenanceViaAds: number
    /** Ads-kulu ÷ maintenanceViaAds (null, kui Ads-hoolduspäringuid polnud). */
    adsCostPerMaintenanceLead: number | null
    leads: { company: string; maintenance: string; serviceKind?: string | null; viaAds: boolean; contactOnly?: boolean; summary: string }[]
    feeTotal: number
    profitTotal: number
  }
  insights: Pick<Insight, "area" | "severity" | "title" | "action">[]
  errors: string[]
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function buildDigest(snapshot: ReportSnapshot, insights: Insight[]): Digest {
  const d: Digest = {
    period: snapshot.period,
    insights: insights.map((i) => ({ area: i.area, severity: i.severity, title: i.title, action: i.action })),
    errors: snapshot.errors,
  }

  if (snapshot.gsc) {
    const g = snapshot.gsc
    d.gsc = {
      clicksPerDay: r1(g.current.clicks / g.current.days),
      prevClicksPerDay: r1(g.previous.clicks / g.previous.days),
      impressionsPerDay: r1(g.current.impressions / g.current.days),
      prevImpressionsPerDay: r1(g.previous.impressions / g.previous.days),
      ctr: g.current.ctr,
      position: r1(g.current.position),
      ...(g.queryBreakdown ? { queryBreakdown: g.queryBreakdown } : {}),
      families: g.families
        .filter((f) => f.current.impressions > 0 || f.previous.impressions > 0)
        .map((f) => ({
          label: f.label,
          pos: f.current.position === null ? null : r1(f.current.position),
          prevPos: f.previous.position === null ? null : r1(f.previous.position),
          impressions: f.current.impressions,
          clicks: f.current.clicks,
          carrier: f.carrier?.page,
          targetPage: f.targetPage ?? null,
          targetTitle: (f.targetPage && pageMetadata[f.targetPage]?.title) ?? null,
          carrierMatchesTarget: f.carrierMatchesTarget ?? null,
        })),
      newQueries: g.newQueries.slice(0, 12).map((q) => ({ query: q.query, impressions: q.impressions, position: r1(q.position), page: q.page })),
      topQueries: g.topQueries.slice(0, 15).map((q) => ({ query: q.query, clicks: q.clicks, impressions: q.impressions, position: r1(q.position) })),
    }
  }

  if (snapshot.ga4) {
    const g = snapshot.ga4
    /* Weekday-only average — B2B weekends dip below 20 naturally (see insights.ts). */
    const isWeekday = (yyyymmdd: string): boolean => {
      const d = new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T00:00:00Z`).getUTCDay()
      return d >= 1 && d <= 5
    }
    const weekdays = g.daily.filter((x) => isWeekday(x.date))
    const base = weekdays.length > 0 ? weekdays : g.daily
    const avgDaily = base.length > 0 ? base.reduce((s, x) => s + x.sessions, 0) / base.length : 0
    d.ga4 = {
      sessions: g.current.sessions,
      prevSessions: g.previous.sessions,
      engagementRate: g.current.engagementRate,
      keyEvents: g.current.keyEvents,
      trackingOk: avgDaily >= 20,
      channels: g.channels.slice(0, 8).map((c) => ({ channel: c.channel, sessions: c.sessions })),
      ...(g.aiReferrals
        ? { aiReferrals: { current: g.aiReferrals.current, previous: g.aiReferrals.previous } }
        : {}),
    }
  }

  if (snapshot.pageViews) {
    const pv = snapshot.pageViews
    d.pageViews = {
      views: pv.current.views,
      prevViews: pv.previous.views,
      visitors: pv.current.visitors,
      prevVisitors: pv.previous.visitors,
      topSources: pv.referrers.slice(0, 5).map((r) => ({ host: r.host || "Otse/teadmata", views: r.views })),
      topPaths: pv.topPaths.slice(0, 8).map((p) => ({ path: p.path, views: p.views })),
    }
  }

  if (snapshot.geogrid && snapshot.geogrid.keywords.length > 0) {
    d.geogrid = snapshot.geogrid.keywords.map((k) => ({
      keyword: k.keyword,
      found: k.summary.found,
      total: k.points.length,
      avgRank: r1(k.summary.avgRank),
      top3: k.summary.top3,
      top10: k.summary.top10,
      ...(k.deltaAvgRank !== undefined ? { deltaAvgRank: r1(k.deltaAvgRank) } : {}),
      ...(k.deltaTop10 !== undefined ? { deltaTop10: k.deltaTop10 } : {}),
    }))
  }

  if (snapshot.aiVisibility) {
    d.aiVisibility = snapshot.aiVisibility.providers.map((p) => ({
      provider: p.provider,
      mentioned: p.mentioned,
      asked: p.asked,
      failed: p.failed,
      byLocale: summarizeProviderLocales(p),
    }))
    const skipped = ALL_AI_PROVIDER_IDS.filter(
      (id) => !snapshot.aiVisibility!.providers.some((p) => p.provider === id),
    )
    if (skipped.length > 0) d.aiVisibilitySkippedProviders = skipped
  }

  if (snapshot.changes) {
    d.changes = {
      commits: snapshot.changes.commits,
      stale: Boolean(snapshot.changes.stale),
      ...(snapshot.changes.historyGeneratedAt
        ? { historyGeneratedAt: snapshot.changes.historyGeneratedAt.slice(0, 10) }
        : {}),
    }
  }

  if (snapshot.ads) {
    const a = snapshot.ads
    const split = a.conversionBreakdown === undefined
      ? null
      : {
          form: a.conversionBreakdown.filter((b) => b.category === "SUBMIT_LEAD_FORM").reduce((s, b) => s + b.conversions, 0),
          contact: a.conversionBreakdown.filter((b) => b.category === "CONTACT" || b.category === "PHONE_CALL_LEAD").reduce((s, b) => s + b.conversions, 0),
          other: a.conversionBreakdown.filter((b) => b.category !== "SUBMIT_LEAD_FORM" && b.category !== "CONTACT" && b.category !== "PHONE_CALL_LEAD").reduce((s, b) => s + b.conversions, 0),
        }
    d.ads = {
      cost: r1(a.totals.cost),
      clicks: a.totals.clicks,
      conversions: r1(a.totals.conversions),
      conversionsForm: split === null ? null : r1(split.form),
      conversionsContact: split === null ? null : r1(split.contact),
      conversionsOther: split === null ? null : r1(split.other),
      campaigns: a.campaigns.map((c) => ({
        name: c.name,
        cost: r1(c.cost),
        clicks: c.clicks,
        conversions: r1(c.allConversions),
        impressionShare: c.impressionShare === null ? null : r1(c.impressionShare * 100),
        rankLostIS: c.rankLostIS === null ? null : r1(c.rankLostIS * 100),
        budgetLostIS: c.budgetLostIS === null ? null : r1(c.budgetLostIS * 100),
      })),
      brandCost: r1(a.brand.cost),
      nonBrandCost: r1(a.nonBrand.cost),
      searchTermsCoveragePct: a.totals.cost > 0 ? r1(((a.brand.cost + a.nonBrand.cost) / a.totals.cost) * 100) : null,
      topTerms: a.topTerms.slice(0, 15).map((t) => ({ term: t.term, cost: r1(t.cost), clicks: t.clicks, conversions: r1(t.conversions) })),
    }
  }

  if (snapshot.forms) {
    const leads = snapshot.forms.leads ?? []
    /* Kliendi palve 06.11.2026: välikoristuse päringud (korteriühistu hoov,
     * kõnniteed jm) EI OLE „meile sobivad" hoolduskoristuse päringud — Ads'i
     * maksumus arvutatakse ainult siseruumide äripindade päringutelt. */
    const maintenanceViaAds = leads.filter((l) => l.maintenance !== "no" && l.serviceKind !== "outdoor" && l.viaAds).length
    const adsCost = snapshot.ads?.available ? snapshot.ads.totals.cost : null
    d.forms = {
      contact: snapshot.forms.current.contact,
      prevContact: snapshot.forms.previous.contact,
      contactOnly: snapshot.forms.current.contactOnly ?? 0,
      career: snapshot.forms.current.career,
      spam: snapshot.forms.current.spam,
      jobSeekers: snapshot.forms.current.jobSeekers ?? 0,
      gclidLeads: snapshot.forms.current.gclidLeads,
      maintenanceYes: leads.filter((l) => l.maintenance === "yes").length,
      maintenanceLikely: leads.filter((l) => l.maintenance === "likely").length,
      maintenanceIndoor: leads.filter((l) => l.maintenance !== "no" && l.serviceKind !== "outdoor").length,
      maintenanceOutdoor: leads.filter((l) => l.maintenance !== "no" && l.serviceKind === "outdoor").length,
      maintenanceViaAds,
      adsCostPerMaintenanceLead:
        adsCost !== null && maintenanceViaAds > 0 ? r1(adsCost / maintenanceViaAds) : null,
      leads: leads.slice(0, 10).map((l) => ({ company: l.company, maintenance: l.maintenance, serviceKind: l.serviceKind ?? null, viaAds: l.viaAds, contactOnly: Boolean(l.contactOnly), summary: l.summary })),
      feeTotal: snapshot.forms.current.feeTotal,
      profitTotal: snapshot.forms.current.profitTotal,
    }
  }

  return d
}

/**
 * Generate the Estonian narrative for a report. Returns null when no LLM
 * provider key is set or the API call fails (never blocks the report).
 */
export async function generateNarrative(snapshot: ReportSnapshot, insights: Insight[]): Promise<string | null> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY
  const deepseekKey = process.env.DEEPSEEK_API_KEY
  if (!anthropicKey && !deepseekKey) return null

  const digest = buildDigest(snapshot, insights)
  const userContent =
    `Siin on möödunud nädala andmed (JSON) ja reeglipõhise mootori leiud. ` +
    `Koosta nende põhjal nädalaraporti analüütiline osa.\n\n` +
    JSON.stringify(digest, null, 1)

  if (anthropicKey) return finalize(await callAnthropic(anthropicKey, userContent), digest, insights)
  return finalize(await callDeepseek(deepseekKey!, userContent), digest, insights)
}

/**
 * Gate the LLM output through the number audit: any number not present in
 * the real inputs (digest, insights, system context) means the model
 * invented or derived a figure — discard the narrative, ship rules-only.
 */
function finalize(text: string | null, digest: Digest, insights: Insight[]): string | null {
  if (!text) return null
  const violations = auditNarrativeNumbers(text, [JSON.stringify(digest), JSON.stringify(insights), SYSTEM_PROMPT])
  if (violations.length > 0) {
    console.error(`Narrative number audit failed — invented/derived numbers: ${violations.join(", ")}. Falling back to rules-only.`)
    return null
  }
  return text
}

/**
 * Generic one-shot LLM call for auxiliary summaries (e.g. the site-changes
 * section): Anthropic first, DeepSeek as fallback, null when neither key is
 * set. The main narrative keeps its own provider branch in generateNarrative.
 */
export async function callLlm(userContent: string, systemPrompt: string, maxTokens: number): Promise<string | null> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY
  const deepseekKey = process.env.DEEPSEEK_API_KEY
  if (anthropicKey) return callAnthropic(anthropicKey, userContent, systemPrompt, maxTokens)
  if (deepseekKey) return callDeepseek(deepseekKey, userContent, systemPrompt, maxTokens)
  return null
}

async function callAnthropic(apiKey: string, userContent: string, system: string = SYSTEM_PROMPT, maxTokens: number = MAX_TOKENS): Promise<string | null> {
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5"
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: userContent }],
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      console.error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`)
      return null
    }
    const data = (await res.json()) as { content?: { type: string; text?: string }[] }
    const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim()
    return text || null
  } catch (error) {
    console.error("Anthropic narrative failed:", error instanceof Error ? error.message : error)
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** DeepSeek chat completions (OpenAI-compatible schema). */
async function callDeepseek(apiKey: string, userContent: string, system: string = SYSTEM_PROMPT, maxTokens: number = MAX_TOKENS): Promise<string | null> {
  // NB: pin the V4 model id — the legacy "deepseek-chat" alias (V4-Flash
  // non-thinking) is officially deprecated and may stop resolving.
  const model = process.env.DEEPSEEK_MODEL ?? "deepseek-v4-flash"
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userContent },
        ],
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      console.error(`DeepSeek API ${res.status}: ${(await res.text()).slice(0, 300)}`)
      return null
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    const text = data.choices?.[0]?.message?.content?.trim()
    return text || null
  } catch (error) {
    console.error("DeepSeek narrative failed:", error instanceof Error ? error.message : error)
    return null
  } finally {
    clearTimeout(timer)
  }
}
