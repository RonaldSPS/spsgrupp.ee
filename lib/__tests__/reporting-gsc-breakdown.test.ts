import test from "node:test"
import assert from "node:assert/strict"
import { computeGscQueryBreakdown } from "../reporting/gsc"
import { computeFamilyStats } from "../reporting/keyword-families"
import { buildDigest } from "../reporting/llm"
import { gscQueryBreakdownSection } from "../reporting/email-html"
import type { GscData, GscQuery, GscQueryBreakdown, GscQueryPage, GscTotals, ReportSnapshot } from "../reporting/types"

function totals(clicks: number, impressions: number): GscTotals {
  return { clicks, impressions, ctr: impressions > 0 ? clicks / impressions : 0, position: 10, days: 7 }
}

function query(query: string, clicks: number, impressions: number, position = 10): GscQuery {
  return { query, clicks, impressions, ctr: impressions > 0 ? clicks / impressions : 0, position }
}

function queryPage(query: string, page: string, impressions: number): GscQueryPage {
  return { query, page, clicks: 0, impressions, position: 10 }
}

const breakdown: { current: GscQueryBreakdown; previous: GscQueryBreakdown } = {
  current: {
    brand: { clicks: 15, impressions: 150 },
    nonBrand: { clicks: 35, impressions: 350 },
    unattributed: { clicks: 50, impressions: 500 },
  },
  previous: {
    brand: { clicks: 20, impressions: 200 },
    nonBrand: { clicks: 60, impressions: 600 },
    unattributed: { clicks: 40, impressions: 400 },
  },
}

test("GSC query breakdown: brand/non-brand and GSC-omitted queries reconcile to overall totals", () => {
  const current = computeGscQueryBreakdown(totals(100, 1000), [
    query("sps grupp", 10, 100),
    query("sps group cleaning", 5, 50),
    query("kontori koristus", 30, 300),
    query("facade cleaning tallinn", 5, 50),
  ])
  assert.deepEqual(current, breakdown.current)
  assert.equal(current.brand.clicks + current.nonBrand.clicks + current.unattributed.clicks, 100)
  assert.equal(current.brand.impressions + current.nonBrand.impressions + current.unattributed.impressions, 1000)

  const previous = computeGscQueryBreakdown(totals(120, 1200), [
    query("spsgrupp", 20, 200),
    query("puhastusteenused", 60, 600),
  ])
  assert.deepEqual(previous, breakdown.previous)
  assert.equal(previous.brand.clicks + previous.nonBrand.clicks + previous.unattributed.clicks, 120)
  assert.equal(previous.brand.impressions + previous.nonBrand.impressions + previous.unattributed.impressions, 1200)
})

test("GSC query breakdown survives topQueries truncation in the LLM digest and email display", () => {
  const gsc: GscData = {
    current: totals(100, 1000),
    previous: totals(120, 1200),
    queryBreakdown: breakdown,
    topQueries: [query("kontori koristus", 30, 300)],
    prevQueries: [],
    topPages: [],
    families: [],
    newQueries: [],
  }
  const snapshot = {
    generatedAt: "2026-11-27T06:00:00.000Z",
    period: { start: "2026-11-20", end: "2026-11-26", prevStart: "2026-11-13", prevEnd: "2026-11-19" },
    ga4: null,
    gsc,
    ads: null,
    forms: null,
    errors: [],
  } satisfies ReportSnapshot
  const digest = buildDigest(snapshot, [])
  assert.deepEqual(digest.gsc?.queryBreakdown, breakdown)
  assert.equal(digest.gsc?.topQueries.length, 1)

  const section = gscQueryBreakdownSection(breakdown)
  assert.ok(section.html.includes("GSC-st välja jäetud päringud"))
  assert.ok(section.html.includes("50"))
  assert.ok(section.html.includes("Eelm. klikid"))
  assert.ok(section.text.some((line) => line.includes("klikid 50 / 40")))
})

test("EN keyword families separate company, services and facade intent with their real target pages", () => {
  const current = [
    query("cleaning company tallinn", 3, 30, 5),
    query("cleaning services tallinn", 4, 40, 6),
    query("facade cleaning tallinn", 2, 20, 7),
  ]
  const queryPages = [
    queryPage("cleaning company tallinn", "https://spsgrupp.ee/en/", 30),
    queryPage("cleaning services tallinn", "https://spsgrupp.ee/en/cleaning-services-in-tallinn/", 40),
    queryPage("facade cleaning tallinn", "https://spsgrupp.ee/en/outdoor-cleaning-and-grounds-care/facade-cleaning/", 20),
  ]
  const stats = computeFamilyStats(current, [], queryPages, [])
  const en = stats.filter((family) => family.id.startsWith("en-"))
  assert.deepEqual(en.map((family) => family.id), [
    "en-cleaning-company",
    "en-cleaning-services",
    "en-facade-cleaning",
  ])
  assert.ok(!stats.some((family) => family.id === "en-cleaning"))

  const company = en.find((family) => family.id === "en-cleaning-company")!
  const services = en.find((family) => family.id === "en-cleaning-services")!
  const facade = en.find((family) => family.id === "en-facade-cleaning")!
  assert.equal(company.current.impressions, 30)
  assert.equal(company.targetPage, "/en/")
  assert.equal(services.current.impressions, 40)
  assert.equal(services.targetPage, "/en/cleaning-services-in-tallinn")
  assert.equal(facade.current.impressions, 20)
  assert.equal(facade.targetPage, "/en/outdoor-cleaning-and-grounds-care/facade-cleaning")
  assert.ok(en.every((family) => family.carrierMatchesTarget === true))
})

test("EN split preserves intentional overlaps for multi-intent queries", () => {
  const stats = computeFamilyStats([
    query("facade cleaning services for offices", 1, 10),
    query("cleaning company tallinn", 1, 10),
  ], [])
  const matching = (id: string) => stats.find((family) => family.id === id)!.current.impressions
  assert.equal(matching("en-facade-cleaning"), 10)
  assert.equal(matching("en-cleaning-services"), 10)
  assert.equal(matching("en-cleaning-company"), 10)
})
