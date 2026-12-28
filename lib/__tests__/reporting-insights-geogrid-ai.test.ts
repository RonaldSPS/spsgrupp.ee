import test from "node:test"
import assert from "node:assert/strict"
import { buildInsights } from "../reporting/insights"
import { buildDigest } from "../reporting/llm"
import { summarizeProviderLocales } from "../reporting/ai-visibility"
import type {
  AiVisibilityData,
  FormsData,
  GeoGridData,
  GeoGridKeywordRun,
  ReportSnapshot,
} from "../reporting/types"

function makeSnapshot(over: Partial<ReportSnapshot>): ReportSnapshot {
  return {
    generatedAt: "2026-12-25T06:00:00.000Z",
    period: { start: "2026-12-17", end: "2026-12-23", prevStart: "2026-12-10", prevEnd: "2026-12-16" },
    ga4: null,
    gsc: null,
    ads: null,
    forms: null,
    errors: [],
    ...over,
  }
}

function geoRun(
  keyword: string,
  found: number,
  opts: { total?: number; deltaAvgRank?: number; deltaTop10?: number } = {},
): GeoGridKeywordRun {
  const total = opts.total ?? 27
  const points = Array.from({ length: total }, (_, i) => ({
    key: `p${i}`,
    label: `Punkt ${i}`,
    lat: 59.4,
    lng: 24.7,
    rank: i < found ? i + 1 : null,
  }))
  return {
    keyword,
    measuredAt: "2026-12-25T05:00:00.000Z",
    points,
    summary: {
      found,
      top3: Math.min(found, 3),
      top10: Math.min(found, 10),
      avgRank: found === 0 ? 21 : 12,
    },
    ...(opts.deltaAvgRank !== undefined ? { deltaAvgRank: opts.deltaAvgRank } : {}),
    ...(opts.deltaTop10 !== undefined ? { deltaTop10: opts.deltaTop10 } : {}),
  }
}

function geoData(keywords: GeoGridKeywordRun[]): GeoGridData {
  return { keywords }
}

function aiData(provider: string, rows: { locale: string; sps: boolean | null }[]): AiVisibilityData {
  return {
    generatedAt: "2026-12-25T06:00:00.000Z",
    providers: [
      {
        provider,
        asked: rows.filter((r) => r.sps !== null).length,
        mentioned: rows.filter((r) => r.sps === true).length,
        failed: rows.filter((r) => r.sps === null).length,
        prompts: rows.map((r, i) => ({
          id: `${provider}-${i}`,
          locale: r.locale,
          sps: r.sps,
          competitors: [],
          domains: [],
        })),
      },
    ],
    topCompetitors: [],
    topDomains: [],
  }
}

/* ---------- Geo-grid leiud ---------- */

test("geogrid insights: 0/27 annab hoiatuse ja nimetab katvuse", () => {
  const insights = buildInsights(makeSnapshot({ geogrid: geoData([geoRun("kontori koristus", 0)]) }))
  const hit = insights.find((i) => i.title.includes("Kaardi nähtavus puudub"))
  assert.ok(hit, "0/27 peab andma hoiatava leiu")
  assert.equal(hit!.severity, "warning")
  assert.ok(hit!.title.includes("0/27"))
  assert.ok(hit!.detail.includes("top-20-s leitud 0/27"))
  assert.ok(hit!.detail.includes("ei pea kattuma GSC"))
})

test("geogrid insights: 3/27 on nõrk (11 %) ja opportunity", () => {
  const insights = buildInsights(makeSnapshot({ geogrid: geoData([geoRun("hoolduskoristus", 3)]) }))
  const hit = insights.find((i) => i.title.includes("Kaardi nähtavus nõrk"))
  assert.ok(hit, "3/27 peab andma nõrga nähtavuse leiu")
  assert.equal(hit!.severity, "opportunity")
  assert.ok(hit!.title.includes("3/27"))
  assert.ok(hit!.title.includes("11 %"))
})

test("geogrid insights: 27/27 ei anna nõrga nähtavuse hoiatust", () => {
  const insights = buildInsights(makeSnapshot({ geogrid: geoData([geoRun("koristusfirma", 27)]) }))
  assert.equal(insights.some((i) => i.title.includes("Kaardi nähtavus")), false)
})

test("geogrid insights: paranemine (deltaAvgRank -3) annab positiivse leiu", () => {
  const insights = buildInsights(
    makeSnapshot({ geogrid: geoData([geoRun("hoolduskoristus", 5, { deltaAvgRank: -3, deltaTop10: 4 })]) }),
  )
  const hit = insights.find((i) => i.title.includes("Kaardi nähtavus paranes"))
  assert.ok(hit, "paranemine peab andma positiivse leiu")
  assert.equal(hit!.severity, "positive")
})

/* ---------- AI-nähtavuse leiud ---------- */

test("summarizeProviderLocales: jaotab mainimised ET/EN/RU kaupa", () => {
  const out = summarizeProviderLocales({
    prompts: [
      { locale: "et", sps: false },
      { locale: "et", sps: false },
      { locale: "en", sps: true },
      { locale: "en", sps: false },
      { locale: "en", sps: true },
      { locale: "ru", sps: true },
      { locale: "ru", sps: null }, // viga -> ei lähe asked hulka
    ],
  })
  assert.deepEqual(out, [
    { locale: "et", mentioned: 0, asked: 2 },
    { locale: "en", mentioned: 2, asked: 3 },
    { locale: "ru", mentioned: 1, asked: 1 },
  ])
})

test("ai visibility insights: keeleline lõhe (ET 0/2) on warning ja märgib mõõtmata teenused", () => {
  const ai = aiData("openai", [
    { locale: "et", sps: false },
    { locale: "et", sps: false },
    { locale: "en", sps: true },
    { locale: "en", sps: true },
  ])
  const insights = buildInsights(makeSnapshot({ aiVisibility: ai }))
  const hit = insights.find((i) => i.title.includes("AI-nähtavus: SPS jääb mainimata"))
  assert.ok(hit, "ET 0/2 peab andma hoiatava leiu")
  assert.equal(hit!.severity, "warning")
  assert.ok(hit!.title.includes("openai ET 0/2"))
  assert.ok(hit!.title.includes("kokku 2/4"))
  assert.ok(hit!.detail.includes("Mõõtmata (API võti puudub): perplexity, gemini"))
  assert.ok(hit!.action.includes("ET-keelseid") || hit!.action.includes("ET-keelseid masinloetavaid"))
})

test("ai visibility insights: kui kõik keeled mainivad, on leid positiivne", () => {
  const ai = aiData("openai", [
    { locale: "et", sps: true },
    { locale: "en", sps: true },
  ])
  const insights = buildInsights(makeSnapshot({ aiVisibility: ai }))
  const hit = insights.find((i) => i.title.includes("AI-nähtavus: SPS mainitud"))
  assert.ok(hit)
  assert.equal(hit!.severity, "positive")
})

/* ---------- Digest ---------- */

test("buildDigest: geogrid, AI keelejaotus, puuduvad teenused ja changes stale jõuavad digesti", () => {
  const snapshot = makeSnapshot({
    geogrid: geoData([geoRun("kontori koristus", 0, { deltaAvgRank: 0 })]),
    aiVisibility: aiData("openai", [
      { locale: "et", sps: false },
      { locale: "et", sps: false },
      { locale: "en", sps: true },
    ]),
    changes: {
      since: "2026-12-18T06:00:00.000Z",
      until: "2026-12-25T06:00:00.000Z",
      commits: 0,
      newBlogPosts: [],
      groups: [],
      historyGeneratedAt: "2026-12-07T10:06:52.495Z",
      stale: true,
    },
  })
  const digest = buildDigest(snapshot, [])
  assert.equal(digest.geogrid?.[0].keyword, "kontori koristus")
  assert.equal(digest.geogrid?.[0].found, 0)
  assert.equal(digest.geogrid?.[0].total, 27)
  assert.deepEqual(digest.aiVisibility?.[0].byLocale, [
    { locale: "et", mentioned: 0, asked: 2 },
    { locale: "en", mentioned: 1, asked: 1 },
  ])
  assert.deepEqual(digest.aiVisibilitySkippedProviders, ["perplexity", "gemini"])
  assert.deepEqual(digest.changes, {
    commits: 0,
    stale: true,
    historyGeneratedAt: "2026-12-07",
  })
})

/* ---------- Päringute klassifikatsioon narratiivis ---------- */

test("forms insights: contactOnly arv on detailis eraldi välja toodud", () => {
  const forms: FormsData = {
    current: {
      contact: 3,
      career: 1,
      spam: 0,
      gclidLeads: 0,
      maintenanceLeads: 0,
      maintenanceIndoor: 0,
      maintenanceOutdoor: 0,
      feeTotal: 0,
      profitTotal: 0,
      contactOnly: 2,
    },
    previous: {
      contact: 7,
      career: 0,
      spam: 0,
      gclidLeads: 1,
      maintenanceLeads: 0,
      feeTotal: 0,
      profitTotal: 0,
    },
    topPages: [],
    leads: [
      {
        id: 1,
        createdAt: "2026-12-23T00:00:00.000Z",
        company: "",
        maintenance: "no",
        viaAds: false,
        source: "direct",
        pageUrl: "https://spsgrupp.ee/",
        summary: "WhatsApp +79156095894",
        contactOnly: true,
      },
    ],
  }
  const insights = buildInsights(makeSnapshot({ forms }))
  const contactInsight = insights.find((i) => i.title.includes("Kontaktpäringuid tuli"))
  assert.ok(contactInsight, "kontaktpäringute leid peab olema")
  assert.ok(contactInsight!.detail.includes("Neist 2 on ainult kontaktandmete jätmised"))

  const digest = buildDigest(makeSnapshot({ forms }), insights)
  assert.equal(digest.forms?.contactOnly, 2)
  assert.equal(digest.forms?.leads[0].contactOnly, true)
})
