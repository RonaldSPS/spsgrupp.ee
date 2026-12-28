/**
 * Kohalik (Google Maps) nähtavus Tallinnas ja Harjumaa tööstuspiirkondades.
 *
 * Sõltumatu selle arvuti asukohast: Places API (New) Text Search teeb igas
 * punktis päringu koordinaatide-biasega (~1,5 km), sama metoodika nagu
 * iganädalases raportis (lib/reporting/geogrid.ts). Erinevalt veebiotsingu
 * SERP-i vaatamisest ei sõltu tulemus arvuti IP-lt määratud asukohast.
 *
 *   npm run report:geogrid:industrial
 *   npx tsx scripts/geogrid-industrial-report.ts --keyword="akende pesu"
 *
 * Väljund: märksõna kaupa iga mõõtepunkti koht (top-20; „—" = ei esine
 * top-20 seas), koondnäitajad (leitud/total, top-3, top-10, keskmine koht)
 * ja enim esinevad konkurendid. Tulemus salvestatakse ka faili
 * tmp/geogrid-industrial-<YYYY-MM-DD>.json.
 *
 * Env (.env.local): GOOGLE_MAPS_API_KEY või teenuskonto OAuth (sama mis
 * iganädalasel geo-grid'il). Eeldus: „Places API (New)" on GCP projektis
 * lubatud + billing aktiivne.
 */

import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"

function loadEnvLocal() {
  if (!existsSync(".env.local")) return
  for (const line of readFileSync(".env.local", "utf-8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const eq = trimmed.indexOf("=")
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim()
    if (key && process.env[key] === undefined) process.env[key] = value
  }
}
loadEnvLocal()

import { GEOGRID_DEFAULT_KEYWORDS, GEOGRID_POINTS } from "../lib/reporting/geogrid"

/**
 * Tallinn + Harjumaa tööstus- ja äripiirkonnad (mõõtepunktide võtmed
 * lib/reporting/geogrid.ts GEOGRID_POINTS hulgast). Hõlmab linnaosi,
 * tööstusalasid (Ülemiste, Lasnamäe, Lasnamäe/Vao, Iru/Priisle, Muuga/Maardu,
 * Maardu, Saku, Saue, Jüri, Kiili, Peetri, Männiku, Kopli, Põhja-Tallinn)
 * ja lähivaldu.
 */
export const INDUSTRIAL_POINT_KEYS = [
  "kesklinn", "kristiine", "mustamae", "haabersti", "pirita", "tabasalu",
  "ulemiste", "lasnamae", "vao", "tallinn-ida", "muuga", "maardu-linn",
  "kopli", "pohja-tallinn", "tallinn-louna", "saku", "saue", "juri", "kiili", "peetri",
]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface Candidate {
  displayName?: { text?: string }
  websiteUri?: string
}

function isOurs(c: Candidate): boolean {
  try {
    const h = c.websiteUri ? new URL(c.websiteUri).hostname.toLowerCase() : ""
    if (h === "spsgrupp.ee" || h.endsWith(".spsgrupp.ee")) return true
  } catch {
    /* ignore */
  }
  return (c.displayName?.text ?? "").toLowerCase().includes("sps grupp")
}

async function search(keyword: string, lat: number, lng: number, apiKey: string): Promise<Candidate[]> {
  const body = {
    textQuery: keyword,
    languageCode: "et",
    regionCode: "ee",
    maxResultCount: 20,
    rankPreference: "RELEVANCE",
    locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: 1500 } },
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": "places.id,places.displayName,places.websiteUri",
      },
      body: JSON.stringify(body),
    })
    if (res.ok) {
      const data = (await res.json()) as { places?: Candidate[] }
      return data.places ?? []
    }
    if (attempt === 3) throw new Error(`Places ${res.status}: ${(await res.text()).slice(0, 200)}`)
    await sleep(1500 * attempt)
  }
  return []
}

async function main() {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim()
  if (!apiKey) throw new Error("GOOGLE_MAPS_API_KEY puudub (.env.local)")

  const keywordArg = process.argv.find((a) => a.startsWith("--keyword="))?.slice("--keyword=".length).trim()
  const keywords = keywordArg ? [keywordArg] : GEOGRID_DEFAULT_KEYWORDS
  const points = GEOGRID_POINTS.filter((p) => INDUSTRIAL_POINT_KEYS.includes(p.key))

  console.log(`Kohalik nähtavus: ${keywords.length} märksõna × ${points.length} mõõtepunkti (Tallinn + Harjumaa tööstuspiirkonnad)\n`)
  const result: {
    measuredAt: string
    keywords: Record<string, {
      found: number
      total: number
      top3: number
      top10: number
      avgRank: number
      rows: { key: string; label: string; lat: number; lng: number; rank: number | null; top3: string[] }[]
    }>
  } = { measuredAt: new Date().toISOString(), keywords: {} }

  for (const kw of keywords) {
    const rows: { key: string; label: string; lat: number; lng: number; rank: number | null; top3: string[] }[] = []
    const competitors = new Map<string, { count: number; best: number }>()

    for (const p of points) {
      const places = await search(kw, p.lat, p.lng, apiKey)
      const idx = places.findIndex(isOurs)
      const rank = idx === -1 ? null : idx + 1
      rows.push({ key: p.key, label: p.label, lat: p.lat, lng: p.lng, rank, top3: places.slice(0, 3).map((x) => x.displayName?.text ?? "?") })
      places.forEach((c, i) => {
        if (isOurs(c)) return
        const name = c.displayName?.text ?? "?"
        const cur = competitors.get(name) ?? { count: 0, best: 99 }
        cur.count += 1
        cur.best = Math.min(cur.best, i + 1)
        competitors.set(name, cur)
      })
      await sleep(140)
    }

    const found = rows.filter((r) => r.rank !== null)
    const top10 = found.filter((r) => r.rank! <= 10).length
    const top3 = found.filter((r) => r.rank! <= 3).length
    const avgRank = rows.reduce((s, r) => s + (r.rank ?? 21), 0) / rows.length
    result.keywords[kw] = {
      found: found.length,
      total: rows.length,
      top3,
      top10,
      avgRank: Math.round(avgRank * 100) / 100,
      rows,
    }

    console.log(`== „${kw}" ==`)
    console.log(`   leitud ${found.length}/${rows.length} · top-3 ${top3} · top-10 ${top10} · keskm. koht ${avgRank.toFixed(1)} (leidmata punkt = 21)`)
    for (const r of rows) {
      console.log(`   ${r.label.padEnd(22)} ${r.rank === null ? "  —" : String(r.rank).padStart(3)}   top-3: ${r.top3.join(", ")}`)
    }
    const top = [...competitors.entries()].sort((a, b) => b[1].count - a[1].count || a[1].best - b[1].best).slice(0, 10)
    console.log("   enim esinevad konkurendid (esinemised / parim koht):")
    for (const [name, v] of top) console.log(`     ${v.count}× (parim #${v.best}) ${name}`)
    console.log("")
  }

  mkdirSync("tmp", { recursive: true })
  const outFile = path.join("tmp", `geogrid-industrial-${new Date().toISOString().slice(0, 10)}.json`)
  writeFileSync(outFile, JSON.stringify(result, null, 2), "utf-8")
  console.log(`Salvestatud: ${outFile}`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : err)
  process.exit(1)
})
