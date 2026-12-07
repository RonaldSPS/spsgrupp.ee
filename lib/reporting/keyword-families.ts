/**
 * The tracked keyword families (märksõnaperekonnad) — same set as the manual
 * weekly reports in raportid/ (see RAPORTI-KOOSTAMINE-JUHEND.md §4 "Märksõnade
 * peatabel", 21 peret) plus the RU/EN/ehitusprahi clusters the reports track
 * in §6. Matching is case-insensitive substring/regex on the GSC query;
 * families may overlap on purpose (a parent family includes its variants).
 *
 * Position per family = impression-weighted average across matching queries
 * (same methodology as the manual reports).
 */

import type { GscQuery, GscQueryPage, KeywordFamilyStat } from "./types"

interface KeywordFamilyDef {
  id: string
  label: string
  pattern: RegExp
  /** Soovitud (kanooniline) maandumisleht — kliendi direktiiv: märksõna peab
   * suunama ÕIGELE lehele, mitte naaberlehele või blogile. */
  target?: string
}

/**
 * Pere → õige maandumisleht (ET tee; RU/EN perekondadel lokaliseeritud tee).
 * Allikas: kliendi direktiiv 16.10.2026 („hoolduskoristus" peab maanduma
 * hoolduskoristuse lehele, „koristusteenused" hub'i — mitte kontori-koristus).
 */
const FAMILY_TARGET_PAGES: Record<string, string> = {
  koristusfirma: "/",
  "koristusfirma-tallinnas": "/",
  "kontori-koristus": "/koristusteenus/kontori-koristus",
  kontorikoristus: "/koristusteenus/kontori-koristus",
  "buroode-koristus": "/koristusteenus/kontori-koristus",
  hoolduskoristus: "/koristusteenus/hoolduskoristus",
  puhastusteenused: "/puhastusteenused",
  "puhastusteenused-tallinnas": "/puhastusteenused",
  koristusteenused: "/koristusteenus",
  "koristusteenused-tallinnas": "/koristusteenus",
  puhastusfirma: "/puhastusteenused",
  "aripindade-koristus": "/koristusteenus/hoolduskoristus",
  "akende-pesu": "/koristusteenus/valikoristus/akende-pesu",
  "akende-pesu-tallinnas": "/koristusteenus/valikoristus/akende-pesu",
  suurpuhastus: "/puhastusteenused/suurpuhastus",
  "porandate-suvapesu": "/puhastusteenused/porandate-hooldus",
  fassaadipesu: "/koristusteenus/valikoristus/fassaadipesu",
  eripuhastustood: "/puhastusteenused",
  toostuskoristus: "/koristusteenus/tootmishoonete-koristus",
  "ehitusprahi-aravedu": "/ehitusprahi-aravedu",
  "ru-kliining": "/ru/услуги-по-уборке-в-таллинне",
  "en-cleaning-company": "/en/",
  "en-cleaning-services": "/en/cleaning-services-in-tallinn",
  "en-facade-cleaning": "/en/outdoor-cleaning-and-grounds-care/facade-cleaning",
}

/** Normaliseeri lehe URL võrdluseks: pathname, dekodeeritud, ilma lõpu-kaldkriipsuta, lowercase. */
function normalizePagePathname(pageUrl: string): string {
  let path = pageUrl
  try {
    path = new URL(pageUrl).pathname
  } catch {
    /* already a path */
  }
  try {
    path = decodeURIComponent(path)
  } catch {
    /* keep as-is */
  }
  path = path.toLowerCase().replace(/\/+$/, "")
  return path === "" ? "/" : path
}

/** Kas GSC maandumisleht (absoluutne URL) vastab pere sihtlehele (tee). */
export function pageMatchesTarget(pageUrl: string, target: string): boolean {
  return normalizePagePathname(pageUrl) === normalizePagePathname(target)
}

export const KEYWORD_FAMILIES: KeywordFamilyDef[] = [
  { id: "koristusfirma", label: "koristusfirma", pattern: /koristus\s?firma|koristusfirma/i },
  { id: "koristusfirma-tallinnas", label: "koristusfirma tallinnas", pattern: /koristus\s?firma.*tallinn|tallinn.*koristus\s?firma/i },
  { id: "kontori-koristus", label: "kontori koristus", pattern: /kontori\w*\s+(korist|puhast)/i },
  { id: "kontorikoristus", label: "kontorikoristus", pattern: /kontorikoristus/i },
  { id: "buroode-koristus", label: "büroode koristus", pattern: /büroo\w*\s+(korist|puhast)/i },
  { id: "hoolduskoristus", label: "hoolduskoristus", pattern: /hoolduskoristus/i },
  { id: "puhastusteenused", label: "puhastusteenused", pattern: /puhastusteenus/i },
  { id: "puhastusteenused-tallinnas", label: "puhastusteenused tallinnas", pattern: /puhastusteenus\w*.*tallinn|tallinn.*puhastusteenus/i },
  { id: "koristusteenused", label: "koristusteenused", pattern: /koristusteenus/i },
  { id: "koristusteenused-tallinnas", label: "koristusteenused tallinnas", pattern: /koristusteenus\w*.*tallinn|tallinn.*koristusteenus/i },
  { id: "puhastusfirma", label: "puhastusfirma", pattern: /puhastusfirma|puhastus\s?firma/i },
  { id: "aripindade-koristus", label: "äripindade koristus", pattern: /äripind|kaubanduspind|arihoone/i },
  { id: "akende-pesu", label: "akende pesu", pattern: /akende?\w*\s+(pesu|pesemine|puhast)|aknapesu|akende pesu/i },
  { id: "akende-pesu-tallinnas", label: "akende pesu tallinnas", pattern: /(akende?\w*\s+(pesu|pesemine|puhast)|aknapesu).*tallinn|tallinn.*(akende|akna)/i },
  { id: "suurpuhastus", label: "suurpuhastus", pattern: /suurpuhastus/i },
  { id: "porandate-suvapesu", label: "põrandate süvapesu", pattern: /põrand\w*\s+(süva|süvapuhastus|süvapesu)|süvapesu/i },
  { id: "fassaadipesu", label: "fassaadipesu", pattern: /fassaadi?\w*\s*pesu/i },
  { id: "eripuhastustood", label: "eripuhastustööd", pattern: /eripuhastus/i },
  { id: "toostuskoristus", label: "tööstuskoristus", pattern: /tööstus\w*\s*(korist|puhast)/i },
  { id: "ehitusprahi-aravedu", label: "ehitusprahi/jäätmete äravedu", pattern: /äravedu|ära\s?vedu|ehituspraht|ehitusprahi|ehitusjäätme|konteineri?\w*\s+(rent|tellim)|prahi/i },
  { id: "ru-kliining", label: "клининг (RU)", pattern: /клининг|уборка|мойка окон|вывоз мусора/i },
  { id: "en-cleaning-company", label: "cleaning company (EN)", pattern: /cleaning\s+compan(?:y|ies)\b/i },
  { id: "en-cleaning-services", label: "cleaning services (EN)", pattern: /cleaning\s+services?\b/i },
  { id: "en-facade-cleaning", label: "facade cleaning (EN)", pattern: /facade\s+cleaning\b/i },
]

/** Impression-weighted average position of matching rows (null when no impressions). */
function aggregate(rows: GscQuery[]): { impressions: number; clicks: number; position: number | null } {
  let impressions = 0
  let clicks = 0
  let weightedPos = 0
  for (const row of rows) {
    impressions += row.impressions
    clicks += row.clicks
    if (row.impressions > 0) weightedPos += row.position * row.impressions
  }
  return {
    impressions,
    clicks,
    position: impressions > 0 ? weightedPos / impressions : null,
  }
}

/** Maandumisleht: the page carrying the most impressions in a query×page row set. */
function dominantPage(rows: GscQueryPage[]): { page: string; impressions: number } | null {
  const byPage = new Map<string, number>()
  for (const r of rows) byPage.set(r.page, (byPage.get(r.page) ?? 0) + r.impressions)
  let best: { page: string; impressions: number } | null = null
  for (const [page, impressions] of byPage) {
    if (!best || impressions > best.impressions) best = { page, impressions }
  }
  return best
}

export function computeFamilyStats(
  current: GscQuery[],
  previous: GscQuery[],
  queryPageCurrent: GscQueryPage[] = [],
  queryPagePrevious: GscQueryPage[] = [],
): KeywordFamilyStat[] {
  return KEYWORD_FAMILIES.map((fam) => {
    const target = fam.target ?? FAMILY_TARGET_PAGES[fam.id] ?? null
    const carrier = dominantPage(queryPageCurrent.filter((r) => fam.pattern.test(r.query)))
    return {
      id: fam.id,
      label: fam.label,
      current: aggregate(current.filter((q) => fam.pattern.test(q.query))),
      previous: aggregate(previous.filter((q) => fam.pattern.test(q.query))),
      carrier,
      prevCarrier: dominantPage(queryPagePrevious.filter((r) => fam.pattern.test(r.query))),
      targetPage: target,
      carrierMatchesTarget: carrier && target ? pageMatchesTarget(carrier.page, target) : null,
    }
  })
}

/** Brand queries (excluded from "new keyword" discovery - not interesting). */
const BRAND_RE = /\bsps\b|sps[\s-]?(grupp|group)/i

/** Shared brand convention for query discovery and GSC attribution. */
export function isBrandQuery(query: string): boolean {
  return BRAND_RE.test(query)
}

/** Queries with real impressions now that were absent/invisible in the previous period. */
export function findNewQueries(
  current: GscQuery[],
  previous: GscQuery[],
  minImpressions = 10,
  queryPage: GscQueryPage[] = [],
): GscQuery[] {
  const prevByQuery = new Map(previous.map((q) => [q.query, q.impressions]))
  return current
    .filter((q) => q.impressions >= minImpressions)
    .filter((q) => (prevByQuery.get(q.query) ?? 0) < minImpressions / 2)
    .filter((q) => !isBrandQuery(q.query))
    .sort((a, b) => b.impressions - a.impressions)
    .map((q) => {
      const carrier = dominantPage(queryPage.filter((r) => r.query === q.query))
      return carrier ? { ...q, page: carrier.page } : q
    })
}
