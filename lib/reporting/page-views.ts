/**
 * Küpsisevaba liikluse tõmme nädalaraporti jaoks (page_views tabel, 0023).
 * GA4 sõltub consent-valikust (analytics_storage denied → sessioonid kaovad),
 * page_views ei sõltu: see on serveri poolt mõõdetud lehevaatamine, seega
 * usaldusväärne liiklusnäitaja ka küpsisebänneri-järgses maailmas.
 *
 * Ainult DB-s (JSON fallback puudub) — kui DATABASE_URL puudub või baas ei
 * vasta, jääb sektsioon raportist välja ja viga läheb snapshot.errors'isse.
 */

import { and, gte, lt, sql } from "drizzle-orm"
import type { ReportPeriod } from "./google-auth"
import type { PageViewsData, PageViewsDay, PageViewsPath, PageViewsReferrer } from "./types"

/** Kuupäevapiirid Europe/Tallinn järgi (Google'i raportid on samas ajavööndis). */
function periodBounds(start: string, endInclusive: string) {
  const from = sql`(${start}::date)::timestamp AT TIME ZONE 'Europe/Tallinn'`
  const to = sql`((${endInclusive}::date + 1)::timestamp AT TIME ZONE 'Europe/Tallinn')`
  return { from, to }
}

export async function pullPageViews(period: ReportPeriod): Promise<PageViewsData> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set")
  const { db } = await import("@/lib/db")
  const { pageViews } = await import("@/lib/db/schema")

  const currentBounds = periodBounds(period.start, period.end)
  const previousBounds = periodBounds(period.prevStart, period.prevEnd)
  const currentWhere = and(gte(pageViews.createdAt, currentBounds.from), lt(pageViews.createdAt, currentBounds.to))
  const previousWhere = and(gte(pageViews.createdAt, previousBounds.from), lt(pageViews.createdAt, previousBounds.to))

  const totalsFor = async (where: ReturnType<typeof and>) => {
    const rows = await db
      .select({
        views: sql<number>`count(*)::int`,
        visitors: sql<number>`count(distinct ${pageViews.dailyVisitorHash})::int`,
      })
      .from(pageViews)
      .where(where)
    return { views: Number(rows[0]?.views ?? 0), visitors: Number(rows[0]?.visitors ?? 0) }
  }

  const [current, previous, dailyRows, referrerRows, pathRows] = await Promise.all([
    totalsFor(currentWhere),
    totalsFor(previousWhere),
    db
      .select({
        date: sql<string>`to_char(${pageViews.createdAt} AT TIME ZONE 'Europe/Tallinn', 'YYYY-MM-DD')`,
        views: sql<number>`count(*)::int`,
        visitors: sql<number>`count(distinct ${pageViews.dailyVisitorHash})::int`,
      })
      .from(pageViews)
      .where(currentWhere)
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db
      .select({ host: pageViews.referrerHost, views: sql<number>`count(*)::int` })
      .from(pageViews)
      .where(currentWhere)
      .groupBy(pageViews.referrerHost)
      .orderBy(sql`count(*) desc`)
      .limit(10),
    db
      .select({ path: pageViews.path, views: sql<number>`count(*)::int` })
      .from(pageViews)
      .where(currentWhere)
      .groupBy(pageViews.path)
      .orderBy(sql`count(*) desc`)
      .limit(10),
  ])

  const daily: PageViewsDay[] = dailyRows.map((r) => ({ date: r.date, views: Number(r.views), visitors: Number(r.visitors) }))
  const referrers: PageViewsReferrer[] = referrerRows.map((r) => ({ host: r.host, views: Number(r.views) }))
  const topPaths: PageViewsPath[] = pathRows.map((r) => ({ path: r.path, views: Number(r.views) }))

  return { current, previous, daily, referrers, topPaths }
}
