/**
 * Rule-based insights engine ("turundusreeglid") — deterministic Estonian
 * findings + next actions derived from the snapshot. Thresholds and framing
 * follow the manual weekly reports (raportid/): ±2 pos = stabiilne, <10
 * näitamist/nädal = statistiline müra, DB päringud = tõde, pre-launch
 * baasjoon 9,0 klikki/päevas, päringute eesmärk ≥15/kuu.
 *
 * The LLM narrative (llm.ts) gets these insights + the digest as input, so
 * the model prioritizes/phrases — the facts always come from here.
 */

import type {
  AdsData,
  AiVisibilityData,
  FormsData,
  FormsPeriod,
  Ga4Data,
  GeoGridData,
  GscData,
  Insight,
  KeywordFamilyStat,
  PageViewsData,
  ReportSnapshot,
} from "./types"
import { TARGET_REGION } from "./strategy"
import { KEYWORD_FAMILIES, pageMatchesTarget } from "./keyword-families"
import { ALL_AI_PROVIDER_IDS, summarizeProviderLocales } from "./ai-visibility"
import { pageMetadata } from "@/lib/metadata-registry"

/** Pre-launch organic baseline (20.07–16.08.2026): 9,0 GSC klikki päevas. */
const PRE_LAUNCH_CLICKS_PER_DAY = 9.0
/** Monthly real-inquiry target => weekly equivalent. */
const WEEKLY_CONTACT_GOAL = 4
/** Below this many weekly impressions a family stat is statistical noise. */
const NOISE_IMPRESSIONS = 10

const round1 = (n: number) => Math.round(n * 10) / 10
const fmtPos = (p: number | null | undefined) => (p === null || p === undefined ? "–" : round1(p).toFixed(1).replace(".", ","))
const pctChange = (cur: number, prev: number): number | null =>
  prev === 0 ? (cur > 0 ? 100 : null) : ((cur - prev) / prev) * 100
/** Maandumislehe viide tegevusse ("" kui teadmata). */
const carrierLine = (f: KeywordFamilyStat): string => (f.carrier ? `Maandumisleht: ${f.carrier.page}. ` : "")

function gscInsights(gsc: GscData, out: Insight[]): void {
  const curPerDay = gsc.current.clicks / gsc.current.days
  const prevPerDay = gsc.previous.clicks / gsc.previous.days
  const clicksDelta = pctChange(curPerDay, prevPerDay)

  if (clicksDelta !== null && clicksDelta <= -15) {
    out.push({
      area: "seo",
      severity: "negative",
      title: `Orgaanilised klikid languses (${round1(prevPerDay)} → ${round1(curPerDay)} klikki/päevas, ${Math.round(clicksDelta)} %)`,
      detail: "GSC klikkide päevamaht kukkus võrreldes eelmise nädalaga üle 15 %.",
      action: "Võrdle klikkide muutust brändi-, mittebrändi- ja GSC-st välja jäetud päringute lõikes ning kontrolli suurima langusega perekondade ja maandumislehtede näitamisi, positsioone ja CTR-i.",
    })
  } else if (clicksDelta !== null && clicksDelta >= 15) {
    out.push({
      area: "seo",
      severity: "positive",
      title: `Orgaanilised klikid tõusmas (${round1(prevPerDay)} → ${round1(curPerDay)} klikki/päevas, +${Math.round(clicksDelta)} %)`,
      detail: "GSC klikkide päevamaht kasvab nädalaga üle 15 %.",
      action: "Tuvasta tõusu maandumislehed peatabelist ja kinnita tõus nende lehtede sisu/linkidega — tõusvad lehed reageerivad täiendustele kõige kiiremini.",
    })
  }

  if (curPerDay < PRE_LAUNCH_CLICKS_PER_DAY) {
    out.push({
      area: "seo",
      severity: "warning",
      title: `Klikkide päevamaht (${round1(curPerDay)}) on alla uue-lehe-eelse baasjoone (${PRE_LAUNCH_CLICKS_PER_DAY})`,
      detail: "Baasjoon 9,0 klikki/päevas on fikseeritud perioodist 20.07–16.08.2026 (enne uut lehte).",
      action: "Prioritiseeri suurima mahuga käeulatus-perekonnad (pos 4–15) — need annavad kiireima klikkide tagasitõusu.",
    })
  }

  /* Ühe päeva näitamiste hüpe (lisatud 28.12.2026): 23.12.2026 oli 1164
   * näitamist vs päevane mediaan ~400 ja ainult 2 klikki. Selline päev
   * moonutab nädala CTR-i ja positsiooni ja ei ole trend. */
  if (gsc.daily && gsc.daily.length >= 5) {
    const totalImpressions = gsc.daily.reduce((s, d) => s + d.impressions, 0)
    const totalClicks = gsc.daily.reduce((s, d) => s + d.clicks, 0)
    const sortedImpressions = gsc.daily.map((d) => d.impressions).sort((a, b) => a - b)
    const median = sortedImpressions[Math.floor(sortedImpressions.length / 2)]
    const peak = [...gsc.daily].sort((a, b) => b.impressions - a.impressions)[0]
    const peakCtr = peak && peak.impressions > 0 ? peak.clicks / peak.impressions : 0
    const weekCtr = totalImpressions > 0 ? totalClicks / totalImpressions : 0
    if (
      peak &&
      median > 0 &&
      peak.impressions >= median * 2 &&
      peak.impressions >= 200 &&
      peak.impressions / totalImpressions >= 0.2 &&
      peakCtr < 0.005 &&
      weekCtr > peakCtr
    ) {
      const ddmm = `${peak.date.slice(8, 10)}.${peak.date.slice(5, 7)}`
      const restImpressions = totalImpressions - peak.impressions
      const restClicks = totalClicks - peak.clicks
      out.push({
        area: "seo",
        severity: "warning",
        title: `Näitamiste hüpe ${ddmm} (${peak.impressions} näitamist, ${peak.clicks} klikki) moonutab nädala CTR-i`,
        detail: `Päevane mediaan ${median} näitamist, kuid ${ddmm} oli ${peak.impressions} näitamist (${Math.round((peak.impressions / totalImpressions) * 100)} % kogu nädalast) ja ainult ${peak.clicks} klikki (CTR ${(peakCtr * 100).toFixed(2).replace(".", ",")} %). Ülejäänud päevad kokku: ${restImpressions} näitamist ja ${restClicks} klikki (CTR ${restImpressions > 0 ? ((restClicks / restImpressions) * 100).toFixed(2).replace(".", ",") : "0,00"} %).`,
        action: `Kontrolli GSC-s päevade lõikes (Performance → Date), kas ${ddmm} oli automatiseeritud liiklus, rank-tracker või Google'i andmeanomaalia. Ära tee CTR-i ega positsiooni järeldusi selle ühe päeva põhjal ja võrdle järgmist nädalat ülejäänud päevade tasemega.`,
      })
    }
  }

  /* --- keyword families --- */
  const families = gsc.families.filter((f) => f.current.impressions > 0 || f.previous.impressions > 0)
  const noisy = (f: KeywordFamilyStat) =>
    f.current.impressions < NOISE_IMPRESSIONS && f.previous.impressions < NOISE_IMPRESSIONS

  const risers = families.filter((f) =>
    !noisy(f) && f.current.position !== null && f.previous.position !== null &&
    f.previous.position - f.current.position >= 3)
  const fallers = families.filter((f) =>
    !noisy(f) && f.current.position !== null && f.previous.position !== null &&
    f.current.position - f.previous.position >= 3)
  const striking = families.filter((f) =>
    !noisy(f) && f.current.position !== null && f.current.position >= 4 && f.current.position <= 15 &&
    f.current.impressions >= 30)
  const lowCtr = families.filter((f) =>
    !noisy(f) && f.current.impressions >= 60 && f.current.position !== null && f.current.position <= 10 &&
    f.current.impressions > 0 && f.current.clicks / f.current.impressions < 0.015)

  for (const f of risers.slice(0, 5)) {
    const wrongTarget = f.carrierMatchesTarget === false && f.targetPage
    out.push({
      area: "seo",
      severity: "positive",
      title: `„${f.label}" tõusis ${fmtPos(f.previous.position)} → ${fmtPos(f.current.position)}`,
      detail: `${f.current.impressions} näitamist, ${f.current.clicks} klikki sel nädalal.${f.carrier ? ` Maandumisleht: ${f.carrier.page}` : ""}${wrongTarget ? ` (vale leht — õige: ${f.targetPage})` : ""}`,
      action: wrongTarget
        ? `${carrierLine(f)}Tõus toimub vales lehes. Suuna siselingid märksõna-ankruga lehele ${f.targetPage} ja tugevda seal sisu (värske kuupäev, FAQ), et Google kinnitaks õige maandumislehe.`
        : `${carrierLine(f)}Kinnita tõus: värskenda maandumislehte (värske kuupäev sisus, täiendav lõik/FAQ) ja lisa 1–2 siselist linki märksõna-ankruga.`,
    })
  }
  for (const f of fallers.slice(0, 5)) {
    out.push({
      area: "seo",
      severity: "negative",
      title: `„${f.label}" langes ${fmtPos(f.previous.position)} → ${fmtPos(f.current.position)}`,
      detail: `${f.current.impressions} näitamist sel nädalal (eelmine: ${f.previous.impressions}).${f.carrier ? ` Maandumisleht: ${f.carrier.page}` : ""}${f.carrierMatchesTarget === false ? ` (VALE leht — õige: ${f.targetPage})` : f.carrierMatchesTarget === true ? " (õige leht)" : ""}`,
      action: f.carrierMatchesTarget === false && f.targetPage
        ? `${carrierLine(f)}Langus võib olla seotud vale maandumislehega. Suuna siselingid märksõna-ankruga lehele ${f.targetPage} ja tugevda just seda lehte (title/H1, sisu, FAQ).`
        : f.carrier
          ? `${carrierLine(f)}Tugevda selle lehe sisu ja siselinke. Kontrolli ka GSC-st, kas maandumisleht püsib sama — kui Google vahetab maandumislehte, suuna siselinkidega õigele lehele.`
          : "Kontrolli, milline leht päringuid kannab (GSC → Lehed) — kas Google vahetab maandumislehte? Kui maandumisleht on sama, tugevda lehe sisu ja siselinke; kui maandumisleht vahetub, suuna siselinkidega õigele lehele.",
    })
  }
  for (const f of striking.slice(0, 4)) {
    const wrongTarget = f.carrierMatchesTarget === false && f.targetPage
    out.push({
      area: "seo",
      severity: "opportunity",
      title: `Käeulatuses: „${f.label}" pos ${fmtPos(f.current.position)} (${f.current.impressions} näitamist/nädal)`,
      detail: `Positsioon 4–15 korral piisab esimesele lehele tõusmiseks sageli sisu- ja lingitööst.${f.carrier ? ` Maandumisleht: ${f.carrier.page}` : ""}${wrongTarget ? ` (vale leht — õige: ${f.targetPage})` : ""}`,
      action: wrongTarget
        ? `${carrierLine(f)}Käeulatuses, aga maandub valele lehele. Tugevda sihtlehte ${f.targetPage}: laienda sisu (mahud, hinnad, protsess, FAQ), optimeeri title/meta ja lisa siselinke täpse märksõna-ankruga (avaleht, hub, blogi, seotud teenuselehed). Vähenda vale maanduja konkureerivat kasutust.`
        : `${carrierLine(f)}Täienda maandumislehte: laienda sisu (mahud, hinnad, protsess, FAQ), optimeeri title/meta ja lisa siselinke hub-lehelt.`,
    })
  }

  /* --- carrier swap: Google changed which page serves a family ---
   * Hinnang sõltub sihtlehest (kliendi direktiiv 16.10.2026): liikumine
   * ÕIGE lehe suunas on positiivne, sihtlehest EEMALE on kriitilisem. */
  const swapped = families.filter((f) => f.carrier && f.prevCarrier && f.carrier.page !== f.prevCarrier.page)
  for (const f of swapped.slice(0, 3)) {
    const wasOnTarget = Boolean(f.targetPage && f.prevCarrier && pageMatchesTarget(f.prevCarrier.page, f.targetPage))
    const nowOnTarget = f.carrierMatchesTarget === true
    const severity = nowOnTarget ? "positive" : wasOnTarget ? "negative" : "warning"
    const targetNote = f.targetPage
      ? nowOnTarget
        ? ` Uus leht ON õige maandumisleht (${f.targetPage}).`
        : ` Õige maandumisleht oleks ${f.targetPage}${wasOnTarget ? " — eelmine leht oli õige, suund on HALB" : ""}.`
      : ""
    out.push({
      area: "seo",
      severity,
      title: nowOnTarget
        ? `„${f.label}" maandumisleht liikus õigele lehele`
        : `„${f.label}" maandumisleht vahetus${f.targetPage && !nowOnTarget ? " (vale leht)" : ""}`,
      detail: `Google näitab päringuid nüüd lehel ${f.carrier!.page} (eelmine nädal: ${f.prevCarrier!.page}).${targetNote}`,
      action: nowOnTarget
        ? "Kinnita suund: lisa sihtlehele 1–2 siselist linki märksõna-ankruga ja hoia lehe sisu värske, et Google valikut ei muudaks."
        : `Suuna siselingid märksõna-ankruga lehele ${f.targetPage ?? "õigele (konversioonivõimelisele) lehele"} (avaleht, hub, blogi, seotud teenuselehed) ja tugevda sihtlehe sisu (title/H1, täpne fraas FAQs, hinnainfo); kui vahetus on ajutine Google'i testimine, hoia mõlemad lehed sisult tugevad, aga ankrud õigel maandumislehel.`,
    })
  }

  /* --- wrong carrier: püsivalt vale maandumisleht (ilma vahetuseta) ---
   * Kliendi põhikontroll: märksõna peab suunama ÕIGELE lehele. */
  const swappedIds = new Set(swapped.slice(0, 3).map((f) => f.id))
  const wrongCarrier = families.filter((f) =>
    !noisy(f) && !swappedIds.has(f.id) && f.carrier && f.targetPage && f.carrierMatchesTarget === false)
  for (const f of wrongCarrier.slice(0, 4)) {
    out.push({
      area: "seo",
      severity: "warning",
      title: `„${f.label}" maandub valele lehele`,
      detail: `Google näitab „${f.label}" päringuid lehel ${f.carrier!.page}, kuigi õige (konversioonivõimeline) maandumisleht oleks ${f.targetPage} (${f.current.impressions} näitamist/nädal).`,
      action: `Tugevda sihtlehte ${f.targetPage}: (1) lisa siselinke täpse märksõna-ankruga (avaleht, hub, blogi, seotud teenuselehed) just sihtlehele; (2) kontrolli, et sihtlehe title/H1 ja sisu vastavad päringule paremini kui praegune maanduja; (3) väldi sama fraasi tugevat kasutust valel lehel.`,
    })
  }
  for (const f of lowCtr.slice(0, 3)) {
    const ctr = (f.current.clicks / f.current.impressions) * 100
    const wrongTarget = f.carrierMatchesTarget === false && f.targetPage
    /* 28.12.2026: Google võib juba optimeeritud title'i asendada H1-ga (nt
     * kontori-koristuse lehe title sisaldab aastat ja hinda, aga SERP näitas
     * H1-i). Seega enne uut ümberkirjutust kontrolli, mida title juba sisaldab,
     * ja diagnoosi põhjus (intent, SERP-i AI Overview, seade/riik). */
    const currentTitle = f.targetPage ? pageMetadata[f.targetPage]?.title : undefined
    const titleAlreadyOptimized = Boolean(currentTitle && /\d{4}|€|alates|hind/i.test(currentTitle))
    out.push({
      area: "seo",
      severity: "opportunity",
      title: `Madal CTR hea positsiooni juures: „${f.label}" (${ctr.toFixed(1).replace(".", ",")} %, pos ${fmtPos(f.current.position)})`,
      detail: `${f.current.impressions} näitamist, aga vaid ${f.current.clicks} klikki — esilehel olemine ei too klikke.${f.carrier ? ` Maandumisleht: ${f.carrier.page}` : ""}${wrongTarget ? ` (vale leht — õige: ${f.targetPage})` : ""}${currentTitle ? ` Sihtlehe praegune title: „${currentTitle}".` : ""}`,
      action: wrongTarget
        ? `${carrierLine(f)}Enne CTR-rünnakut lahenda maandumisleht: optimeeri ${f.targetPage} title/meta (number/aasta, konkreetne kasu, piirkond) ja suuna siselingid sinna, et Google näitaks õiget lehte.`
        : titleAlreadyOptimized
          ? `${carrierLine(f)}Sihtlehe title sisaldab juba aastat/hinda/piirkonda — enne title + meta description ümberkirjutust diagnoosi põhjus: kontrolli GSC-s seadet/riiki ja query×page andmeid, vaata tegelikku SERP-i (AI Overview, reklaamid, lokaalne plokk) ja otsija kavatsust (kas tööotsija?). Kui title on juba korras, paranda maandumislehe pakkumist, CTA-d ja siselinke. CTR-rünnaku meetod on varem tõestanud (kogu saidi CTR 2,4 % → 2,9 %).`
          : `${carrierLine(f)}Kirjuta title + meta description ümber: number/aasta, konkreetne kasu (nt „tasuta hindamine 24h“), piirkond. CTR-rünnaku meetod on varem tõestanud (kogu saidi CTR 2,4 % → 2,9 %).`,
    })
  }

  /* --- new queries = new keyword/blog candidates --- */
  const fresh = gsc.newQueries.slice(0, 6)
  if (fresh.length > 0) {
    const list = fresh
      .map((q) => `„${q.query}" (${q.impressions} näitamist, pos ${fmtPos(q.position)}${q.page ? `, leht ${q.page}` : ""})`)
      .join(", ")
    out.push({
      area: "seo",
      severity: "opportunity",
      title: `${fresh.length} uut päringut on ilmunud nähtavusele`,
      detail: list,
      action: "Vaata päringud koos nende maandumislehtedega läbi: kas mõnele päringule langeb sobimatu leht või puudub eraldi leht üldse? Mahukamale uuele päringule kaalu eraldi lehte või blogipostitust; olemasoleva lehe päringud lisa lehe sisse (FAQ või alapealkiri).",
    })
  }
}

function ga4Insights(ga4: Ga4Data, out: Insight[], pageViews?: PageViewsData): void {
  /* Consent-mode'i alamõõtmine enne tracking-health hinnangut: kui
   * küpsisevaba mõõtmine näeb kordades rohkem liiklust kui GA4, ei ole
   * tegu GTM-i/CSP katkestusega ja GA4 langust ei tohi tõlgendada
   * liikluslangusena (25.11.2026 küpsisebänneri järel). */
  const pv = pageViews?.current
  const consentUnder = Boolean(pv && pv.views > 0 && ga4.current.sessions < pv.views * 0.5)
  if (consentUnder && pv) {
    out.push({
      area: "ga4",
      severity: "warning",
      title: `GA4 mõõdab consent-valiku tõttu osa liiklusest (${ga4.current.sessions} sessiooni vs ${pv.views} küpsisevaba lehevaatamist)`,
      detail: `Küpsisevaba mõõtmine (page_views) näitas samal nädalal ${pv.views} lehevaatamist ja ${pv.visitors} päevast unikaalset külastajat. GA4 loeb ainult küpsistega nõustunud külastajaid, seega ei ole see liikluslangus ega GTM-i rike.`,
      action: "Kasuta liikluse hindamiseks küpsisevaba rida (page_views) ja tõlgenda GA4 numbreid ainult nõustunud külastajate osas. Suurema katvuse saab bänneri nõusoleku määra parandamisest, mitte GTM-i muutmisest.",
    })
    return
  }

  /* Tracking health first — broken measurement invalidates everything else.
   * Only weekdays count: a B2B site naturally dips below 20 sessions on
   * Sat/Sun (12.-13.09.2026 false alarm), while real outages (CSP 17–24.08,
   * consent deploy 03.09) also break weekday numbers. */
  const isWeekday = (yyyymmdd: string): boolean => {
    const d = new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T00:00:00Z`).getUTCDay()
    return d >= 1 && d <= 5
  }
  const weekdays = ga4.daily.filter((d) => isWeekday(d.date))
  const base = weekdays.length > 0 ? weekdays : ga4.daily
  if (base.length > 0) {
    const avg = base.reduce((s, d) => s + d.sessions, 0) / base.length
    const deadDays = base.filter((d) => d.sessions < 20).length
    if (avg < 20 || deadDays >= 2) {
      out.push({
        area: "ga4",
        severity: "negative",
        title: `GA4 mõõtmine võib olla katki (keskmiselt ${round1(avg)} sessiooni/tööpäevas, ${deadDays} tööpäeva alla 20)`,
        detail: "Tavapärane tase on 30–50 sessiooni tööpäevas. Alla 20/tööpäevas = tracking-tõrge (vt CSP/consent/GTM), mitte liikluse langus. Nädalavahetused on B2B-lehel loomulikult madalad ega lähe arvesse.",
        action: "Kontrolli GTM-i laadimist live-is (DevTools → Network: gtm.js), CSP päiseid ja consent-mode'i. Ära tõlgenda selle nädala GA4-numbreid enne taastumist.",
      })
      return // further GA4 conclusions are unreliable
    }
  }

  const sessDelta = pctChange(ga4.current.sessions, ga4.previous.sessions)
  if (sessDelta !== null && sessDelta <= -15) {
    out.push({
      area: "ga4",
      severity: "warning",
      title: `Sessioonid languses (${ga4.previous.sessions} → ${ga4.current.sessions}, ${Math.round(sessDelta)} %)`,
      detail: "Kogu liiklus on nädalaga kahanenud üle 15 %.",
      action: "Võrdle kanalite lõikes: kui langus on orgaanilises, vaata GSC peatabelit; kui tasulises, kontrolli Ads kampaaniate seisu ja eelarvet.",
    })
  } else if (sessDelta !== null && sessDelta >= 15) {
    out.push({
      area: "ga4",
      severity: "positive",
      title: `Sessioonid kasvamas (${ga4.previous.sessions} → ${ga4.current.sessions}, +${Math.round(sessDelta)} %)`,
      detail: "Kogu liiklus kasvab nädalaga üle 15 %.",
      action: "Tuvasta kasvukanal ja -lehed (kanalite tabel + top-lehed) ning suuna kasvu toonud lehtedele rohkem siselinke ja sisu.",
    })
  }

  const engDelta = (ga4.current.engagementRate - ga4.previous.engagementRate) * 100
  if (ga4.previous.engagementRate > 0 && engDelta <= -5) {
    out.push({
      area: "ga4",
      severity: "warning",
      title: `Kaasatus langes ${engDelta.toFixed(1).replace(".", ",")} protsendipunkti`,
      detail: `Engagement rate ${(ga4.previous.engagementRate * 100).toFixed(1).replace(".", ",")} % → ${(ga4.current.engagementRate * 100).toFixed(1).replace(".", ",")} %.`,
      action: "Vaata top-lehtede sisu: kas maandujad leiavad kohe teenuse, hinna ja kontakti? Nõrgad lehed vajavad selgemat pakkumist ja üles-kutseid.",
    })
  }
}

function adsInsights(ads: AdsData, out: Insight[]): void {
  if (!ads.available) return
  const t = ads.totals
  if (t.cost === 0 && t.impressions === 0) {
    out.push({
      area: "ads",
      severity: "warning",
      title: "Google Ads'is polnud sel nädalal liiklust",
      detail: "Ükski kampaania ei teinud kulu ega näitamisi.",
      action: "Kontrolli Ads'is, kas kampaaniad on peatatud, eelarve on otsas või arveldus ebaõnnestus.",
    })
    return
  }

  for (const c of ads.campaigns) {
    /* Peatatud kampaaniaid (nt P26 katsed, mis on kliendi otsusel PAUSED)
     * ei lipitata eelarve-/rank-hoiatustega — soovitus „tõsta eelarvet"
     * oleks eksitav, sest kampaania on teadlikult maha lülitatud. */
    if (c.status !== "ENABLED") continue
    if ((c.budgetLostIS ?? 0) >= 0.2) {
      out.push({
        area: "ads",
        severity: "opportunity",
        title: `„${c.name}" kaotab ${Math.round((c.budgetLostIS ?? 0) * 100)} % nähtavusest eelarve tõttu`,
        detail: `Näitamisosa ${c.impressionShare !== null ? Math.round(c.impressionShare * 100) + " %" : "–"}, kulu ${c.cost.toFixed(2).replace(".", ",")} € nädalas.`,
        action: "Kui kampaania konversioonid on tasuvad, tõsta päevaeelarvet — kaotatud näitamised on otseselt kaotatud päringud.",
      })
    }
    if ((c.rankLostIS ?? 0) >= 0.3) {
      out.push({
        area: "ads",
        severity: "warning",
        title: `„${c.name}" kaotab ${Math.round((c.rankLostIS ?? 0) * 100)} % nähtavusest madala reklaamikoha tõttu (konkurentsisurve)`,
        detail: "Rank-lost impression share = kaotame oksjonil kvaliteedi/korra pärast, mitte eelarve pärast — konkurendid pakuvad rohkem või nende reklaamid on asjakohasemad.",
        action: "Paranda reklaamide asjakohasust (märksõna pealkirja), lisa laiendusi (sitelinkid, callout'id) ja kontrolli Quality Score'u madalaid märksõnu — see tõstab kohta ilma eelarvet tõstmata.",
      })
    }
  }

  // NB: search_term_view never covers 100% of spend — Google hides low-volume
  // terms ("Other search terms"). Compare brand only against ATTRIBUTED spend
  // and require a meaningful absolute amount, otherwise the remainder bucket
  // (~half the weekly cost here) would be misreported as brand spend.
  const attributedCost = ads.brand.cost + ads.nonBrand.cost
  const brandShare = attributedCost > 0 ? ads.brand.cost / attributedCost : 0
  if (ads.brand.cost >= 10 && brandShare >= 0.3) {
    out.push({
      area: "ads",
      severity: "opportunity",
      title: `${Math.round(brandShare * 100)} % päringutega seostatud Ads-kulust läheb brändipäringutele`,
      detail: `Brändi-klikid oleks enamasti tulnud ka orgaaniliselt (pos 1). Brändikulu ${ads.brand.cost.toFixed(2).replace(".", ",")} € vs mitte-brändi ${ads.nonBrand.cost.toFixed(2).replace(".", ",")} €. Otsingupäringute andmed katavad ${t.cost > 0 ? Math.round((attributedCost / t.cost) * 100) : 0} % kogukulust (${t.cost.toFixed(2).replace(".", ",")} €) — ülejäänu on Google'i privaatsuskünnise tõttu jaotamata, mitte brändikulu.`,
      action: "Kaalu brändikampaania eelarve kärpimist miinimumini ja raha suunamist mitte-brändi teenusepäringutesse, kus orgaaniline positsioon on nõrk (vt peatabel pos 10+).",
    })
  }

  /* 30.10.2026 kinnitus: strateegilistesse märksõnaperekondadesse kuuluvaid
   * termineid (nt „koristusteenus tallinnas") EI lipitata raiskajateks ka
   * konversioonideta nädalal — need on teadlikud sihtmärksõnad, mille kohta
   * käivad QS-/maandumislehe hoiatused. Lipitame ainult mittesiht-terminid. */
  const wasted = ads.topTerms
    .filter((x) => !isBrand(x.term) && !matchesKeywordFamily(x.term) && x.cost >= 10 && x.conversions === 0)
    .slice(0, 5)
  if (wasted.length > 0) {
    const list = wasted.map((x) => `„${x.term}" (${x.cost.toFixed(2).replace(".", ",")} €)`).join(", ")
    out.push({
      area: "ads",
      severity: "warning",
      title: `${wasted.length} mitte-brändi päringut kulutavad raha ilma konversioonideta`,
      detail: `${list}. (Strateegiliste perekondade tuumikterminid on arvestusest väljas — neid hinnatakse QS- ja maandumislehe-insight'idega.)`,
      action: "Kui päringud ei sobi teenusevalikusse, lisa negatiivseteks märksõnadeks; kui sobivad, aga ei konverteeri, vaata maandumislehe pakkumist.",
    })
  }

  const winners = ads.topTerms.filter((x) => !isBrand(x.term) && x.conversions >= 1).slice(0, 5)
  if (winners.length > 0) {
    const list = winners.map((x) => `„${x.term}" (${x.conversions} konv, ${x.cost.toFixed(2).replace(".", ",")} €)`).join(", ")
    out.push({
      area: "ads",
      severity: "opportunity",
      title: "Konverteerivad mitte-brändi päringud — kandke orgaanikasse",
      detail: list,
      action: "Kontrolli, kas neil päringutel on orgaaniline leht ja positsioon. Kui orgaaniline koht on nõrk, täienda lehte või loo eraldi sihtleht — Ads tõestab, et päring konverteerib.",
    })
  }

  const lowQs = ads.keywords.filter((k) => k.qualityScore !== null && k.qualityScore <= 4 && k.impressions >= 20).slice(0, 4)
  for (const k of lowQs) {
    out.push({
      area: "ads",
      severity: "warning",
      title: `Quality Score ${k.qualityScore}/10: „${k.keyword}"`,
      detail: `${k.impressions} näitamist, CPC tõenäoliselt ülehinnatud madala kvaliteedi tõttu.`,
      action: "Kontrolli oodatud CTR-i, reklaami asjakohasust ja maandumislehte — lisa märksõna reklaami pealkirja ja maandumislehe pealkirja.",
    })
  }
}

function isBrand(term: string): boolean {
  return /\bsps\b|sps[\s-]?(grupp|group)/i.test(term)
}

/** Kas otsingutermin kuulub mõnda jälgitavasse märksõnaperekonda (teadlik sihtmärksõna). */
function matchesKeywordFamily(term: string): boolean {
  return KEYWORD_FAMILIES.some((f) => f.pattern.test(term))
}

/** Võrdlusperioodi silt (dd.mm–dd.mm) päringute aknas dateeritud kujul.
 *  „Eelmine nädal" üksi läks vastuollu eelmise raporti enda numbriga, sest
 *  päringute aken jookseb genereerimishetkeni ja võrdlusaken ei kattu
 *  täpselt sellega, mida eelmine e-kiri näitas (11.12.2026 tagasiside). */
function prevWindowLabel(forms: FormsData): string {
  const w = forms.window
  if (!w?.prevStart || !w?.prevEnd) return "Eelmine nädal"
  const f = (d: string) => {
    const [, m, day] = d.split("-")
    return `${day}.${m}`
  }
  return `Eelmine periood (${f(w.prevStart)}–${f(w.prevEnd)})`
}

/** Märkus arvestusest välja jäetud ridade kohta (testpäringud + tööotsingud). */
function excludedNote(c: FormsPeriod): string {
  const parts: string[] = []
  if (c.tests) parts.push(`${c.tests} testpäring${c.tests === 1 ? "" : "ut"}`)
  if (c.jobSeekers) parts.push(`${c.jobSeekers} tööotsing${c.jobSeekers === 1 ? "" : "ut"}`)
  return parts.length ? ` Arvestusest on välja jäetud ${parts.join(" ja ")}.` : ""
}

function formsInsights(forms: FormsData, ads: AdsData | null, out: Insight[]): void {
  const c = forms.current
  const p = forms.previous
  const contactOnly = c.contactOnly ?? 0
  const contactOnlyNote = contactOnly > 0
    ? ` Neist ${contactOnly} on ainult kontaktandmete jätmised (ilma teenuse kirjelduseta) — ei ole hinnapäringud.`
    : ""

  if (c.contact < WEEKLY_CONTACT_GOAL) {
    out.push({
      area: "forms",
      severity: "warning",
      title: `Kontaktpäringuid tuli ${c.contact} (eesmärk ≥${WEEKLY_CONTACT_GOAL}/nädal = ≥15/kuu)`,
      detail: `${prevWindowLabel(forms)}: ${p.contact}. Päris päringud (DB) on konversioonide tõde — GA4 key events'i ei kasutata topelt-loenduse tõttu.${contactOnlyNote}${excludedNote(c)}`,
      action: "Kui liiklus on korras, aga päringuid pole, on probleem konversioonis: lihtsusta vormi (vähem välju), too kontaktandmed lehe üles ja lisa usaldussignaale (klientide logod, arvustused).",
    })
  } else {
    out.push({
      area: "forms",
      severity: "positive",
      title: `Kontaktpäringuid tuli ${c.contact} (eesmärk ≥${WEEKLY_CONTACT_GOAL}/nädal täidetud)`,
      detail: `${prevWindowLabel(forms)}: ${p.contact}${c.feeTotal > 0 ? ` · tasu kokku ${c.feeTotal.toFixed(2).replace(".", ",")} €` : ""}${c.profitTotal > 0 ? ` · kasum ${c.profitTotal.toFixed(2).replace(".", ",")} €` : ""}.${contactOnlyNote}${excludedNote(c)}`,
      action: "Hoia kursis, millistelt lehtedelt päringud tulevad (lehe-tabel allpool) — tugevda neid lehti veelgi.",
    })
  }

  /* Põhieesmärk (strategy.ts): regulaarse hoolduskoristuse B2B-päringud eraldi.
   * Kliendi palve 23.10.2026: siseruumide hoolduskoristus ja välikoristus eraldi. */
  const leads = forms.leads ?? []
  if (c.contact > 0) {
    const yes = leads.filter((l) => l.maintenance === "yes")
    const likely = leads.filter((l) => l.maintenance === "likely")
    const outdoor = leads.filter((l) => l.maintenance !== "no" && l.serviceKind === "outdoor").length
    const indoor = yes.length + likely.length - outdoor
    const splitNote = yes.length + likely.length > 0 ? ` — neist siseruumides ${indoor}, välikoristust ${outdoor}` : ""
    const fmtLead = (l: (typeof leads)[number]) =>
      `${l.company || "—"} (${l.maintenance === "yes" ? "regulaarne" : l.maintenance === "likely" ? "tõenäoline" : "ühekordne/muu"}${l.maintenance !== "no" && l.serviceKind === "outdoor" ? ", välikoristus" : ""}${l.viaAds ? ", Ads" : ""})`
    const count = yes.length + likely.length
    out.push({
      area: "forms",
      severity: count > 0 ? "positive" : "warning",
      title: `Regulaarse hoolduskoristuse päringuid: ${count} (${yes.length} selget${likely.length > 0 ? ` + ${likely.length} tõenäolist` : ""}${splitNote}) ${c.contact} kontaktist`,
      detail:
        leads.length > 0
          ? leads.slice(0, 6).map(fmtLead).join("; ") + "."
          : "Päringuid sel nädalal ei olnud.",
      action:
        count > 0
          ? "Vasta hoolduspäringutele objekti ülevaatuse ja lepingulise pakkumisega — need on korduvate püsimaksetega põhieesmärk."
          : "Hoolduspäringuid ei tulnud — kontrolli, kas Ads'i hoolduskoristuse märksõnad ja sihtleht on aktiivsed ning kas /koristusteenus/hoolduskoristus/ on menüüst ja hubidest leitav.",
    })
  }

  if (c.gclidLeads > 0 && ads?.available && ads.totals.conversions === 0) {
    out.push({
      area: "forms",
      severity: "warning",
      title: `Ads'i raport näitab 0 konversiooni, kuid päringute andmebaasis on ${c.gclidLeads} Ads-päringut`,
      detail:
        "Erinevus tuleb nõusolekurežiimist: reklaamiküpsised (ad_storage) on kuni bänneri nõustumiseni keelatud ja enamik külastajaid bänneriga ei tegele — Google ei saa neid konversioone omistada, kuigi vorm laekus (gclid salvestub meie andmebaasi nõusolekust sõltumatult). GA4-s on form_submit-sündmused olemas. Ads'i „Conversions“-veerg on seega alampiir, mitte mõõtmistõrge.",
      action: "Hinda Ads'i tulemuslikkust päringute tabeli (DB) järgi, mitte Ads'i konversiooniveeru järgi. Konversioonide täpsemaks omistamiseks aitab nõusoleku määra tõstmine (bänneri sõnumi testimine).",
    })
  }

  /* Vastupidine kontroll (11.12.2026): Ads raporteerib konversioone, aga DB-s
   * pole ühtki gclid-päringut. Konversioonid võivad olla telefoni/e-posti
   * klikid või sekundaarsed toimingud, mitte vormid — seda ei tohi lugeda
   * vormipäringuteks ega jätta ka vaikides kõrvale. */
  if (ads?.available && ads.totals.conversions > 0 && c.gclidLeads === 0) {
    out.push({
      area: "forms",
      severity: "warning",
      title: `Ads raporteerib ${ads.totals.conversions} konversiooni, aga päringute andmebaasis pole ühtki Ads-päringut (gclid 0)`,
      detail:
        "Konversioonid võivad olla telefoni/e-posti klikid või sekundaarsed toimingud, mitte vormipäringud. Nõusolekuta külastajalt gclid-i ei salvestu, seega ei saa kõiki vorme Adsiga siduda.",
      action:
        "Vaata Ads'is konversioonide jaotust (Vormipäring vs Telefon/E-post vs muu). Kui tegu on vormikonversioonidega, otsi päring andmebaasist üles (nimi/e-post) ja hinda käsitsi.",
    })
  }

  if (c.gclidLeads > 0 && ads?.available && ads.totals.cost > 0) {
    const cpl = ads.totals.cost / c.gclidLeads
    /* Kliendi palve 06.11.2026: Ads'i maksumus ainult SISERUUMIDE (äripindade)
     * hoolduspäringutelt — välikoristuse päringud tuuakse eraldi välja. */
    const maintAds = leads.filter((l) => l.maintenance !== "no" && l.serviceKind !== "outdoor" && l.viaAds).length
    const outdoorAds = leads.filter((l) => l.maintenance !== "no" && l.serviceKind === "outdoor" && l.viaAds).length
    const maintNote = ` Adsiga seotud (gclid/allikas) äripindade hoolduskoristuse-suunalisi: ${maintAds}${maintAds > 0 ? ` — maksumus ${(ads.totals.cost / maintAds).toFixed(2).replace(".", ",")} €/päring` : ""}${outdoorAds > 0 ? `; lisaks ${outdoorAds} välikoristuse päring (eraldi, ei lähe maksumuse arvestusse)` : ""}.`
    out.push({
      area: "forms",
      severity: cpl > 80 ? "warning" : "positive",
      title: `Ads tootis ${c.gclidLeads} päringut — hind ${cpl.toFixed(2).replace(".", ",")} €/päring`,
      detail: `Ads-kulu nädalas ${ads.totals.cost.toFixed(2).replace(".", ",")} €, gclid-ga seotud kontaktpäringud ${c.gclidLeads}.${maintNote} Märkus: gclid puudub, kui reklaamipõhine nõusolek puudub — tegelik arv võib olla suurem.`,
      action: cpl > 80
        ? "Päringu hind on kõrge: kontrolli otsinguterminite tabelit ja lisa mitte-konverteerivad terminid negatiivseteks; suuna eelarve konverteerivatele terminitele."
        : "Päringu hind on tasuv — skaleeri: tõsta eelarvet kampaaniatel, mis neid päringuid toovad.",
    })
  } else if (ads?.available && ads.totals.clicks >= 20 && c.gclidLeads === 0 && c.contact === 0) {
    out.push({
      area: "forms",
      severity: "negative",
      title: `Ads tõi ${ads.totals.clicks} klikki, aga päringuid on 0`,
      detail: "Klikid ei muutu päringuteks — kas maandumisleht või vorm on probleem (või nõusoleku tõttu puudub gclid ja seost ei mõõdeta).",
      action: "Testi vormi käsitsi, kontrolli maandumislehe laadimiskiirust mobiilis ja too telefoninumber silmatorkavamalt esile.",
    })
  }

  const total = c.contact + c.career + c.spam
  if (total > 0 && c.spam / total >= 0.5) {
    out.push({
      area: "forms",
      severity: "warning",
      title: `Spämmi osakaal ${Math.round((c.spam / total) * 100)} % vormidest`,
      detail: `${c.spam} spämm-päringut ${total}-st — Turnstile + sisufilter töötavad, aga rünnak on kasvanud.`,
      action: "Kui spämm kordub samadelt domeenidelt, lisa need lib/spam.ts blokinimekirja; kaalu Turnstile'i nähtavat režiimi ajutiselt.",
    })
  }
}

/**
 * Geo-grid (Google Maps / GBP kohalik nähtavus) leiud (lisatud 28.12.2026).
 * Varem kandis geo-gridi-andmeid ainult e-kirja sektsioon: narratiiv ega
 * reeglipõhised leiud ei maininud neid üldse, kuigi nt „kontori koristus"
 * 0/27 on põhieesmärgi seisukohast kriitiline. Mõõdab Maps'i/äriprofiili
 * nähtavust — need ei pea kattuma GSC orgaanilise otsingu positsioonidega.
 */
function geogridInsights(geogrid: GeoGridData, out: Insight[]): void {
  const withTotal = geogrid.keywords
    .map((k) => ({ k, total: k.points.length }))
    .filter((x) => x.total > 0)

  const weak = withTotal
    .map((x) => ({ ...x, coverage: x.k.summary.found / x.total }))
    .filter((x) => x.coverage < 0.25)
    .sort((a, b) => a.coverage - b.coverage)

  for (const { k, total, coverage } of weak.slice(0, 3)) {
    const pct = Math.round(coverage * 100)
    const deltaText = k.deltaAvgRank !== undefined
      ? ` (muutus ${k.deltaAvgRank > 0 ? "+" : ""}${fmtPos(k.deltaAvgRank)} kohta vs eelmine nädal)`
      : ""
    out.push({
      area: "seo",
      severity: k.summary.found === 0 ? "warning" : "opportunity",
      title: k.summary.found === 0
        ? `Kaardi nähtavus puudub: „${k.keyword}" pole üheski mõõtepunktis top-20 seas (0/${total})`
        : `Kaardi nähtavus nõrk: „${k.keyword}" leitud ${k.summary.found}/${total} mõõtepunktis (${pct} %)`,
      detail: `Google Maps'i top-20-s leitud ${k.summary.found}/${total} punktis, top-10-s ${k.summary.top10}${k.summary.top3 > 0 ? `, top-3-s ${k.summary.top3}` : ""}, keskmine koht ${fmtPos(k.summary.avgRank)}${deltaText}. Leidmata punkt loetakse kohaks 21. Geo-grid mõõdab Google Maps'i / äriprofiili nähtavust ja ei pea kattuma GSC orgaanilise otsingu positsioonidega.`,
      action: `Tugevda kohalikku nähtavust märksõnale „${k.keyword}": (1) Google Business Profile — lisa/ täpsusta teenust ja kategooriat, avalda GBP-postitusi sama teemaga, küsi arvustusi; (2) hoia NAP-andmed ühtsed (Google, Wikidata, kataloogid); (3) kontrolli, et sihtleht katab selle päringu selgelt (pealkiri, H1, hinnad, FAQ) ja et lehelt leiab kergesti pakkumise küsimise.`,
    })
  }

  const improved = withTotal
    .map((x) => ({ ...x, coverage: x.k.summary.found / x.total }))
    .filter((x) => (x.k.deltaTop10 ?? 0) >= 3 || (x.k.deltaAvgRank ?? 0) <= -2)
  for (const { k, total, coverage } of improved.slice(0, 2)) {
    out.push({
      area: "seo",
      severity: "positive",
      title: `Kaardi nähtavus paranes: „${k.keyword}" (keskmine koht ${fmtPos(k.summary.avgRank)})`,
      detail: `${k.summary.found}/${total} mõõtepunktis top-20-s (${Math.round(coverage * 100)} %), top-10-s ${k.summary.top10}${k.deltaAvgRank !== undefined ? ` (muutus ${fmtPos(k.deltaAvgRank)} kohta vs eelmine nädal)` : ""}${k.deltaTop10 !== undefined ? `, top-10 muutus ${k.deltaTop10 > 0 ? "+" : ""}${k.deltaTop10}` : ""}.`,
      action: "Kinnita suund: jätka sama märksõnaga sisu ja GBP-postitusi; ära muuda GBP kategooriaid enne, kui tulemus on kinnitust saanud.",
    })
  }
}

/**
 * AI-nähtavuse leiud (lisatud 28.12.2026): peamine leid on keeleline lõhe
 * (nt openai ET 0/7, EN 2/3, RU 2/2) ja see, milliseid AI-teenuseid ei
 * mõõdetud (API võti puudub). Varem oli digestis ainult provider/mentioned/asked.
 */
function aiVisibilityInsights(ai: AiVisibilityData, out: Insight[]): void {
  const providers = ai.providers.filter((p) => p.asked > 0)
  if (providers.length === 0) return

  const totalMentioned = providers.reduce((s, p) => s + p.mentioned, 0)
  const totalAsked = providers.reduce((s, p) => s + p.asked, 0)
  const skipped = ALL_AI_PROVIDER_IDS.filter((id) => !ai.providers.some((p) => p.provider === id))
  const skippedNote = skipped.length > 0
    ? ` Mõõdetud: ${providers.map((p) => p.provider).join(", ")}. Mõõtmata (API võti puudub): ${skipped.join(", ")}.`
    : ""

  const localeRows = providers.flatMap((p) =>
    summarizeProviderLocales(p).map((b) => ({ provider: p.provider, ...b })),
  )
  const zero = localeRows.filter((r) => r.asked >= 2 && r.mentioned === 0)
  const breakdown = providers
    .map((p) =>
      `${p.provider} ${summarizeProviderLocales(p).map((b) => `${b.locale.toUpperCase()} ${b.mentioned}/${b.asked}`).join(", ")}`,
    )
    .join("; ")

  if (zero.length > 0) {
    const zeroList = zero.map((r) => `${r.provider} ${r.locale.toUpperCase()} 0/${r.asked}`).join(", ")
    const locales = [...new Set(zero.map((r) => r.locale.toUpperCase()))].join("/")
    out.push({
      area: "seo",
      severity: "warning",
      title: `AI-nähtavus: SPS jääb mainimata ${zeroList} (kokku ${totalMentioned}/${totalAsked})`,
      detail: `Keeleline jaotus: ${breakdown}. Kui AI vastuses meid eraldi keeles ei mainita, ei jõua me selle keele küsimustest ka viiteid.${skippedNote}`,
      action: `Tugevda ${locales}-keelseid masinloetavaid signaale: ${locales}-keelne FAQ-skeem ja teenuselehe sisu (hind, maht, protsess), ühtsed ettevõtte andmed (nimi, aadress, teenused) GBP-s, Wikidata kirjes ja kataloogides, ning ${locales}-keelne llms.txt. Kontrolli ka, et teenuseleht vastab samadele küsimustele, mida inimesed AI-lt küsivad.`,
    })
  } else if (totalMentioned > 0) {
    out.push({
      area: "seo",
      severity: "positive",
      title: `AI-nähtavus: SPS mainitud ${totalMentioned}/${totalAsked} päringus`,
      detail: `Keeleline jaotus: ${breakdown}.${skippedNote}`,
      action: "Hoia AI vastustes viidatud lehed värskena (hinnad, FAQ, teenuste kirjeldused) ja jälgi, kas mainimised püsivad.",
    })
  }
}

function strategyInsights(snapshot: ReportSnapshot, out: Insight[]): void {
  const { gsc, ads, forms } = snapshot

  /* Content gap: families with impressions but no strong owned page above pos 20.
   * Kui leht on olemas ja maandub õigele lehele, soovita tugevdada seda; kui
   * maandub valele, suuna õigele; kui sihtmärki pole, kaalu uut lehte/blogi. */
  if (gsc) {
    const gaps = gsc.families.filter((f) =>
      f.current.impressions >= 25 &&
      (f.current.position === null || f.current.position > 20))
    if (gaps.length > 0) {
      const wrongTarget = gaps.filter((f) => f.targetPage && f.carrierMatchesTarget === false)
      const needsStrength = gaps.filter((f) => !(f.targetPage && f.carrierMatchesTarget === false))
      const parts: string[] = []
      if (wrongTarget.length > 0) {
        parts.push(
          `Maandub valele lehele: ${wrongTarget.map((f) => `„${f.label}" → ${f.targetPage}`).join("; ")}. Suuna siselingid märksõna-ankruga sihtlehele ja tugevda seal sisu.`
        )
      }
      if (needsStrength.length > 0) {
        parts.push(
          `Nõrk positsioon: ${needsStrength.map((f) => `„${f.label}" (${f.current.impressions} näitamist, pos ${fmtPos(f.current.position)})`).join(", ")}.`
        )
      }
      out.push({
        area: "strategy",
        severity: "opportunity",
        title: `Sisuauk: ${gaps.length} perekond on nähtav, aga positsioon >20`,
        detail: parts.join(" "),
        action: wrongTarget.length > 0 && needsStrength.length === 0
          ? "Suuna siselingid täpse märksõna-ankruga õigele lehele ja tugevda sihtlehe sisu/title/meta. Kui leht on juba tugev, aga positsioon ei liigu, kaalu uut blogipostitust infootsingute jaoks."
          : wrongTarget.length > 0
            ? "Suuna vale maanduja asemel siselingid õigele lehele; tugevda nii õiget sihtlehte kui ka nõrka olemasolevat lehte (sisu, title/meta, FAQ). Uus leht/blogi ainult siis, kui praegune leht ei kata päringu kavatsust."
            : "Loo eraldi teenuseleht või kirjuta blogipostitus, mis vastab päringu kavatsusele; lingi hub-lehelt ja menüüst. Blogi sobib infootsingutele („kuidas“, „hind“), teenuseleht ostsooviga päringutele.",
      })
    }
  }

  /* Seasonal / channel diversification nudges, grounded in the data. */
  if (ads?.available && forms) {
    const totalLeads = forms.current.contact
    const adsShare = ads.totals.cost > 0 && forms.current.gclidLeads > 0
      ? forms.current.gclidLeads / Math.max(totalLeads, 1)
      : 0
    if (adsShare >= 0.5 && totalLeads > 0) {
      out.push({
        area: "strategy",
        severity: "opportunity",
        title: `Üle poole päringutest sõltub tasulisest liiklusest`,
        detail: `gclid-päringud ${forms.current.gclidLeads} / ${totalLeads} kokku (alampiir — nõusolekuta klikke ei mõõdeta). Tasulise liikluse sõltuvus on risk.`,
        action: `Tasakaalusta: (1) SEO — käeulatus-perekondade sisu; (2) e-posti kampaania olemasolevatele klientidele (hooajaline hoolduskoristuse pakkumine); (3) kaalu Meta/Facebook kampaaniat ${TARGET_REGION} B2B sihtrühmale (kinnisvarahaldurid, korteriühistud — põhieesmärk on hoolduskoristuse lepingud) — madalam CPC kui otsingus.`,
      })
    }
  }

  if (forms && forms.current.contact === 0 && forms.previous.contact === 0) {
    out.push({
      area: "strategy",
      severity: "opportunity",
      title: "Kaks nädalat ilma kontaktpäringuteta — vaja aktiivset nõudluse loomist",
      detail: "Orgaaniline + tasuline liiklus ei too praegu päringuid.",
      action: `Aktiivsed kanalid: saada olemasolevatele klientidele e-kiri (sügishooaja hoolduskoristuse pakkumine), loo Meta-kampaania ${TARGET_REGION} kinnisvarahalduritele ja korteriühistutele (hoolduskoristus) ja vaata üle avalehe pakkumine.`,
    })
  }
}

export function buildInsights(snapshot: ReportSnapshot): Insight[] {
  const out: Insight[] = []
  if (snapshot.gsc) gscInsights(snapshot.gsc, out)
  if (snapshot.ga4) ga4Insights(snapshot.ga4, out, snapshot.pageViews)
  if (snapshot.geogrid) geogridInsights(snapshot.geogrid, out)
  if (snapshot.aiVisibility) aiVisibilityInsights(snapshot.aiVisibility, out)
  if (snapshot.ads) adsInsights(snapshot.ads, out)
  if (snapshot.forms) formsInsights(snapshot.forms, snapshot.ads, out)
  strategyInsights(snapshot, out)

  const order: Record<Insight["severity"], number> = { negative: 0, warning: 1, opportunity: 2, positive: 3 }
  return out.sort((a, b) => order[a.severity] - order[b.severity])
}
