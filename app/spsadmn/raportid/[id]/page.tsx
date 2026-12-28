"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import type { Insight, OfflineConversionUploadStatus, StoredReport } from "@/lib/reporting/types"
import { markdownToHtml, splitAdsConversions, maintenanceCostLine, changesFallbackLines } from "@/lib/reporting/email-html"
import { AI_PROMPT_BY_ID, classifyAiSourceDomain } from "@/lib/reporting/ai-visibility"
import GeoGridSection from "./GeoGridSection"

interface ReportSummary {
  id: number
  weekEnd: string
  stats: { gscClicksPerDay: number | null; sessions: number | null; adsCost: number | null; contacts: number | null }
}

const SEV_META: Record<Insight["severity"], { label: string; classes: string }> = {
  negative: { label: "Kriitiline", classes: "bg-red-100 text-red-700" },
  warning: { label: "Tähelepanu", classes: "bg-amber-100 text-amber-800" },
  opportunity: { label: "Võimalus", classes: "bg-blue-100 text-blue-700" },
  positive: { label: "Positiivne", classes: "bg-green-100 text-green-700" },
}

const AREA_LABELS: Record<Insight["area"], string> = {
  seo: "SEO / Search Console",
  ads: "Google Ads",
  ga4: "Liiklus (GA4)",
  forms: "Päringud",
  strategy: "Strateegia",
}

const AREA_ORDER: Insight["area"][] = ["seo", "ads", "ga4", "forms", "strategy"]

const r1 = (n: number) => Math.round(n * 10) / 10
const fmtPos = (p: number | null | undefined) => (p === null || p === undefined ? "–" : r1(p).toFixed(1).replace(".", ","))
/** GSC absoluutsest maandumislehe URL-ist loetav tee (dekodeeritud). */
const shortPath = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname)
  } catch {
    return url
  }
}
const fmtMoney = (n: number) => `${n.toFixed(2).replace(".", ",")} €`
const fmtPct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)} %`)
const fmtConv = (n: number) => n.toFixed(1).replace(".", ",")

/** Ads konversioonitoimingu kategooria → inimloetav silt (eristus: vorm vs telefon/e-post klikk). */
const CONV_CATEGORY_LABELS: Record<string, string> = {
  SUBMIT_LEAD_FORM: "Vormipäring",
  CONTACT: "Telefon/e-post klikk",
  PHONE_CALL_LEAD: "Telefonikõne",
  PAGE_VIEW: "Lehevaatamine",
  PURCHASE: "Ost",
  DEFAULT: "Määramata",
}

/** ▲ improved · ■ stable (±2) · ▼ dropped — the manual reports' convention. */
function posArrow(cur: number | null, prev: number | null): { symbol: string; classes: string } {
  if (cur === null || prev === null) return { symbol: "–", classes: "text-[#5a6474]" }
  const delta = prev - cur
  if (delta >= 2) return { symbol: "▲", classes: "text-green-600" }
  if (delta <= -2) return { symbol: "▼", classes: "text-red-600" }
  return { symbol: "■", classes: "text-[#5a6474]" }
}

function Delta({ cur, prev, invert = false, suffix = "%" }: { cur: number; prev: number; invert?: boolean; suffix?: string }) {
  if (prev === 0) return <span className="text-[#5a6474]">eelmine: 0</span>
  // invert=true (nt positsioon, kus väiksem on parem): kuvame muutuse PARANEMISENA —
  // positiivne % = roheline ▲ (tulemus paranes), negatiivne % = punane ▼ (halvenes).
  const raw = ((cur - prev) / prev) * 100
  const pct = Math.round(invert ? -raw : raw)
  const cls = pct === 0 ? "text-[#5a6474]" : pct > 0 ? "text-green-600" : "text-red-600"
  const arrow = pct === 0 ? "■" : pct > 0 ? "▲" : "▼"
  return <span className={cls}>{arrow} {pct > 0 ? "+" : ""}{pct} {suffix} vs eelmine nädal</span>
}

function Card({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="bg-[#f8fafc] border border-[#e5eaf0] rounded-xl p-4">
      <div className="text-[13px] text-[#5a6474]">{label}</div>
      <div className="text-[24px] font-bold text-[#17345a] my-1">{value}</div>
      {children && <div className="text-[13px]">{children}</div>}
    </div>
  )
}

/** Tiny inline-SVG bar trend of the last N weekly values. */
function Trend({ label, values }: { label: string; values: (number | null)[] }) {
  const nums = values.filter((v): v is number => v !== null)
  if (nums.length < 2) return null
  const max = Math.max(...nums, 1)
  const w = 120
  const h = 36
  const bw = w / nums.length
  return (
    <div className="bg-[#f8fafc] border border-[#e5eaf0] rounded-xl p-4">
      <div className="text-[13px] text-[#5a6474] mb-1">{label}</div>
      <svg width={w} height={h} className="block" role="img" aria-label={label}>
        {nums.map((v, i) => {
          const bh = Math.max(2, (v / max) * (h - 4))
          return <rect key={i} x={i * bw + 1} y={h - bh} width={bw - 2} height={bh} rx={2} fill={i === nums.length - 1 ? "#17345a" : "#3abeff"} />
        })}
      </svg>
      <div className="text-[13px] text-[#17345a] font-medium mt-1">viimane: {r1(nums[nums.length - 1]).toString().replace(".", ",")}</div>
    </div>
  )
}

export default function ReportDetailPage() {
  const params = useParams()
  const id = Number(params?.id)
  const [report, setReport] = useState<StoredReport | null>(null)
  const [trend, setTrend] = useState<ReportSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  const [emailMessage, setEmailMessage] = useState("")
  const [offlineRun, setOfflineRun] = useState<{ loading: boolean; error: string; result: (OfflineConversionUploadStatus & { dryRun?: boolean }) | null }>({
    loading: false,
    error: "",
    result: null,
  })

  const runOfflineConversions = async (dryRun: boolean) => {
    setOfflineRun({ loading: true, error: "", result: null })
    try {
      const res = await fetch("/api/spsadmn/offline-conversions/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setOfflineRun({ loading: false, error: data.error || "Üleslaadimine ebaõnnestus", result: null })
        return
      }
      const status: OfflineConversionUploadStatus & { dryRun?: boolean } = {
        lastRunAt: new Date().toISOString(),
        formSuccess: data.formResults?.success ?? data.uploaded ?? 0,
        formErrors: data.formResults?.errors ?? 0,
        wonSuccess: data.wonResults?.success ?? data.wonUploaded ?? 0,
        wonErrors: data.wonResults?.errors ?? 0,
        hasErrors: (data.formResults?.errors ?? 0) > 0 || (data.wonResults?.errors ?? 0) > 0 || (data.errors?.length ?? 0) > 0,
        requestId: data.requestId || null,
        status: (data.formResults?.errors ?? 0) > 0 || (data.wonResults?.errors ?? 0) > 0
          ? ((data.formResults?.success ?? 0) + (data.wonResults?.success ?? 0) > 0 ? "partial" : "failed")
          : "ok",
        note: dryRun
          ? `Dry-run: leiti ${data.candidates} vormipäringut ja ${data.wonCandidates} võidetud lepingut. Andmeid EI saadetud Google'ile.`
          : `Üleslaadimine õnnestus. Google töötleis ${(data.formResults?.success ?? data.uploaded ?? 0) + (data.wonResults?.success ?? data.wonUploaded ?? 0)} sündmust.`,
        dryRun,
      }
      setOfflineRun({ loading: false, error: "", result: status })
      // Refresh the report so the persisted status appears in the snapshot.
      const fresh = await fetch(`/api/spsadmn/reports/${id}`).then((r) => r.json()).catch(() => null)
      if (fresh?.report) setReport(fresh.report)
    } catch {
      setOfflineRun({ loading: false, error: "Võrgu- või serveriviga", result: null })
    }
  }

  const resendEmail = async () => {
    setSending(true)
    setEmailMessage("")
    try {
      const res = await fetch(`/api/spsadmn/reports/${id}`, { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.email?.success) {
        setEmailMessage(`E-kiri saadetud: ${data.email.recipients}`)
        const fresh = await fetch(`/api/spsadmn/reports/${id}`).then((r) => r.json()).catch(() => null)
        if (fresh?.report) setReport(fresh.report)
      } else {
        setEmailMessage(`Viga: ${data.email?.error || data.error || "saatmine ebaõnnestus"}`)
      }
    } catch {
      setEmailMessage("Viga: e-kirja saatmine ebaõnnestus")
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    if (!Number.isFinite(id)) return
    Promise.all([
      fetch(`/api/spsadmn/reports/${id}`).then((r) => r.json()),
      fetch("/api/spsadmn/reports").then((r) => r.json()),
    ])
      .then(([detail, list]) => {
        if (detail.report) setReport(detail.report)
        else setError(detail.error || "Raportit ei leitud")
        setTrend((list.reports ?? []).slice(0, 8).reverse())
      })
      .catch(() => setError("Raporti laadimine ebaõnnestus"))
      .finally(() => setLoading(false))
  }, [id])

  const narrativeHtml = useMemo(() => (report?.narrative ? markdownToHtml(report.narrative) : ""), [report])
  const changesSummaryHtml = useMemo(
    () => (report?.snapshot.changes?.summary ? markdownToHtml(report.snapshot.changes.summary) : ""),
    [report],
  )

  if (loading) return <p className="text-[15px] text-[#5a6474]">Laadin...</p>
  if (error || !report) return <p className="text-[15px] text-red-600">{error || "Raportit ei leitud"}</p>

  const s = report.snapshot
  const insightsByArea = new Map<Insight["area"], Insight[]>()
  for (const ins of report.insights) {
    insightsByArea.set(ins.area, [...(insightsByArea.get(ins.area) ?? []), ins])
  }

  const prevQueryMap = new Map((s.gsc?.prevQueries ?? []).map((q) => [q.query, q]))
  const families = (s.gsc?.families ?? []).filter((f) => f.current.impressions > 0 || f.previous.impressions > 0)
  const adsConvSplit = s.ads?.available ? splitAdsConversions(s.ads) : null
  const maintCost = maintenanceCostLine(s.forms?.leads ?? [], s.ads)
  const formsExcluded = (() => {
    const cur = s.forms?.current
    const parts: string[] = []
    if ((cur?.jobSeekers ?? 0) > 0) parts.push(`${cur!.jobSeekers} tööotsing${cur!.jobSeekers === 1 ? "" : "ut"} (ei ole hinnapäring)`)
    if ((cur?.tests ?? 0) > 0) parts.push(`${cur!.tests} testpäring${cur!.tests === 1 ? "" : "ut"}`)
    return parts.length ? `Arvestusest on välja jäetud ${parts.join(" ja ")}.` : null
  })()

  return (
    <div className="max-w-[1100px]">
      <Link href="/spsadmn/raportid/" className="text-[15px] text-[#1d4ed8] hover:underline">← Kõik raportid</Link>

      <div className="flex items-start justify-between flex-wrap gap-3 mt-3 mb-6">
        <div>
          <h1 className="text-[24px] sm:text-[28px] font-bold text-[#17345a]">
            Nädalaraport {s.period.start.split("-").reverse().join(".")} – {s.period.end.split("-").reverse().join(".")}
          </h1>
          <p className="text-[15px] text-[#5a6474] mt-1">
            Võrdlusperiood {s.period.prevStart.split("-").reverse().join(".")} – {s.period.prevEnd.split("-").reverse().join(".")} ·
            genereeritud {new Date(report.createdAt).toLocaleString("et-EE")} ·{" "}
            {report.emailSentAt
              ? <span className="text-[#2d9e6b]">e-kiri saadetud {new Date(report.emailSentAt).toLocaleString("et-EE")}</span>
              : report.emailError
                ? <span className="text-red-600">e-kirja viga: {report.emailError}</span>
                : "e-kirja pole saadetud"}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <button
            onClick={resendEmail}
            disabled={sending}
            className="bg-[#17345a] text-white py-2 px-5 rounded-xl text-[15px] font-medium hover:bg-[#1e4a7a] transition-colors disabled:opacity-60"
          >
            {sending ? "Saadan…" : report.emailSentAt ? "Saada e-kiri uuesti" : "Saada e-kiri"}
          </button>
          {emailMessage && (
            <p className={`text-[15px] ${emailMessage.startsWith("Viga") ? "text-red-600" : "text-[#2d9e6b]"}`}>{emailMessage}</p>
          )}
        </div>
      </div>

      {s.errors.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-5">
          <p className="text-[15px] text-amber-800 font-medium">Osad andmeallikad ebaõnnestusid:</p>
          <ul className="text-[14px] text-amber-800 list-disc pl-5 mt-1">
            {s.errors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </div>
      )}

      {/* Scorecards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {s.gsc && (
          <>
            <Card label="GSC klikke/päevas" value={r1(s.gsc.current.clicks / s.gsc.current.days).toFixed(1).replace(".", ",")}>
              <Delta cur={s.gsc.current.clicks / s.gsc.current.days} prev={s.gsc.previous.clicks / s.gsc.previous.days} />
            </Card>
            <Card label="Näitamisi/päevas" value={String(Math.round(s.gsc.current.impressions / s.gsc.current.days))}>
              <Delta cur={s.gsc.current.impressions / s.gsc.current.days} prev={s.gsc.previous.impressions / s.gsc.previous.days} />
            </Card>
            <Card label="Keskmine positsioon" value={fmtPos(s.gsc.current.position)}>
              <Delta cur={s.gsc.current.position} prev={s.gsc.previous.position} invert suffix="%" />
            </Card>
            <Card label="CTR" value={`${(s.gsc.current.ctr * 100).toFixed(1).replace(".", ",")} %`}>
              <span className="text-[#5a6474]">eelmine: {(s.gsc.previous.ctr * 100).toFixed(1).replace(".", ",")} %</span>
            </Card>
          </>
        )}
        {s.ga4 && (
          <>
            <Card label="Sessioonid (GA4)" value={String(Math.round(s.ga4.current.sessions))}>
              <Delta cur={s.ga4.current.sessions} prev={s.ga4.previous.sessions} />
            </Card>
            <Card label="Kasutajad" value={String(Math.round(s.ga4.current.users))}>
              <Delta cur={s.ga4.current.users} prev={s.ga4.previous.users} />
            </Card>
            <Card label="Kaasatus" value={`${(s.ga4.current.engagementRate * 100).toFixed(1).replace(".", ",")} %`}>
              <span className="text-[#5a6474]">eelmine: {(s.ga4.previous.engagementRate * 100).toFixed(1).replace(".", ",")} %</span>
            </Card>
          </>
        )}
        {s.pageViews && (
          <Card label="Lehevaatamised (küpsisevaba)" value={String(s.pageViews.current.views)}>
            <Delta cur={s.pageViews.current.views} prev={s.pageViews.previous.views} />
            <span className="text-[#5a6474]"> · {s.pageViews.current.visitors} külastajat</span>
          </Card>
        )}
        {s.ads?.available && (
          <Card label="Ads kulu" value={fmtMoney(s.ads.totals.cost)}>
            <span className="text-[#5a6474]">
              {s.ads.totals.clicks} klikki ·{" "}
              {adsConvSplit?.hasData
                ? `konv (Ads): vorm ${fmtConv(adsConvSplit.form)} · tel/e-post ${fmtConv(adsConvSplit.contact)}${adsConvSplit.other > 0 ? ` · muu ${fmtConv(adsConvSplit.other)}` : ""}`
                : `${fmtConv(s.ads.totals.conversions)} konv (Ads)`}
              {(s.forms?.current.gclidLeads ?? 0) > 0 ? ` · ${s.forms?.current.gclidLeads} päringut (DB)` : ""}
            </span>
          </Card>
        )}
        {s.forms && (
          <>
            <Card label="Kontaktpäringud" value={String(s.forms.current.contact)}>
              <Delta cur={s.forms.current.contact} prev={s.forms.previous.contact} suffix="" />
            </Card>
            <Card label="Tööavaldused" value={String(s.forms.current.career)}>
              <span className="text-[#5a6474]">spämm: {s.forms.current.spam} · gclid-päringuid: {s.forms.current.gclidLeads}</span>
            </Card>
          </>
        )}
        {s.offlineConversions && (
          <Card
            label="Google&apos;i konversioonid"
            value={s.offlineConversions.status === "missing" ? "–" : String(s.offlineConversions.formSuccess + s.offlineConversions.wonSuccess)}
          >
            <span className={s.offlineConversions.status === "ok" ? "text-green-700" : s.offlineConversions.status === "partial" ? "text-amber-700" : "text-red-700"}>
              {s.offlineConversions.status === "ok" ? "✓ Saadetud" : s.offlineConversions.status === "partial" ? "⚠ Osaliselt" : s.offlineConversions.status === "failed" ? "✕ Tõrge" : "? Puudub"}
              {s.offlineConversions.lastRunAt && (
                <> · viimane: {new Date(s.offlineConversions.lastRunAt).toLocaleString("et-EE", { timeZone: "Europe/Tallinn", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "")}</>
              )}
            </span>
          </Card>
        )}
      </div>

      {/* 8-week trends */}
      {trend.length > 1 && (
        <div className="bg-white rounded-2xl p-5 mb-6">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-3">Trend (viimased {trend.length} nädalat)</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Trend label="GSC klikke/päevas" values={trend.map((t) => t.stats.gscClicksPerDay)} />
            <Trend label="Sessioonid" values={trend.map((t) => t.stats.sessions)} />
            <Trend label="Ads kulu €" values={trend.map((t) => t.stats.adsCost)} />
            <Trend label="Kontaktpäringud" values={trend.map((t) => t.stats.contacts)} />
          </div>
        </div>
      )}

      {/* LLM narrative */}
      {narrativeHtml && (
        <div className="bg-white rounded-2xl p-6 mb-6">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-2">Analüüs ja soovitused</h2>
          {/* LLM-generated Estonian narrative, sanitized via escapeHtml in markdownToHtml */}
          <div dangerouslySetInnerHTML={{ __html: narrativeHtml }} />
        </div>
      )}

      {/* Lehekülje arendus — git-põhine muudatuste kokkuvõte alates eelmisest raportist */}
      {s.changes && (
        <div className="bg-white rounded-2xl p-6 mb-6">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">
            Lehekülje arendus (alates {s.changes.since.slice(0, 10).split("-").reverse().join(".")})
          </h2>
          <p className="text-[13px] text-[#5a6474] mb-3">
            Automaatne kokkuvõte lehel tehtud muudatustest kahe raporti vahel ({s.changes.commits} muudatust).
          </p>
          {s.changes.commits === 0 ? (
            <>
              <p className="text-[15px] text-[#2d3748]">Ülevaatusperioodil leheküljel muudatusi ei tehtud.</p>
              {s.changes.stale && (
                <p className="text-[15px] text-[#92400e] mt-1">
                  Hoiatus: muudatuste andmeallikas on perioodi algusest vanem
                  {s.changes.historyGeneratedAt
                    ? ` (viimati genereeritud ${s.changes.historyGeneratedAt.slice(0, 10).split("-").reverse().join(".")})`
                    : ""} — 0 muudatust ei tõesta, et muudatusi siiski ei tehtud.
                </p>
              )}
            </>
          ) : changesSummaryHtml ? (
            /* LLM kliendikeelne kokkuvõte, sanitized via escapeHtml in markdownToHtml */
            <div dangerouslySetInnerHTML={{ __html: changesSummaryHtml }} />
          ) : (
            <ul className="list-disc pl-5 flex flex-col gap-1">
              {changesFallbackLines(s.changes).map((line, i) => (
                <li key={i} className="text-[15px] text-[#2d3748]">{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Insights */}
      {report.insights.length > 0 && (
        <div className="bg-white rounded-2xl p-6 mb-6">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-4">Leiud ja järgmised sammud</h2>
          {AREA_ORDER.filter((a) => insightsByArea.has(a)).map((area) => (
            <div key={area} className="mb-5 last:mb-0">
              <h3 className="text-[16px] font-bold text-[#17345a] mb-2">{AREA_LABELS[area]}</h3>
              <div className="flex flex-col gap-2">
                {(insightsByArea.get(area) ?? []).map((ins, i) => (
                  <div key={i} className="border border-[#edf0f4] rounded-xl p-4">
                    <span className={`inline-block text-[12px] font-bold rounded-lg px-2 py-0.5 mb-1.5 ${SEV_META[ins.severity].classes}`}>
                      {SEV_META[ins.severity].label}
                    </span>
                    <div className="text-[15px] font-bold text-[#17345a]">{ins.title}</div>
                    <div className="text-[14px] text-[#4a5568] mt-1">{ins.detail}</div>
                    <div className="text-[14px] text-[#1d4ed8] mt-1.5"><strong>Järgmine samm:</strong> {ins.action}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Keyword families */}
      {families.length > 0 && (
        <div className="bg-white rounded-2xl p-6 mb-6 overflow-x-auto">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">Märksõnade peatabel</h2>
          <p className="text-[13px] text-[#5a6474] mb-3">▲ tõus ≥2 kohta · ■ stabiilne · ▼ langus · positsioon = GSC orgaanilise otsingu näitamistega kaalutud keskmine (mitte Maps) · &lt;10 näitamist = müra · Maandumisleht: ✓ = õige leht, ⚠ = vale leht (õige näidatud)</p>
          <table className="w-full text-[14px] min-w-[720px]">
            <thead>
              <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                <th className="py-2 pr-3 font-medium">Märksõnapere</th>
                <th className="py-2 pr-3 font-medium text-right">Pos (7p)</th>
                <th className="py-2 pr-3 font-medium text-right">Eelmine</th>
                <th className="py-2 pr-3 font-medium text-center">Muutus</th>
                <th className="py-2 pr-3 font-medium text-right">Näitamised</th>
                <th className="py-2 pr-3 font-medium text-right">Klikid</th>
                <th className="py-2 font-medium">Maandumisleht</th>
              </tr>
            </thead>
            <tbody>
              {families.map((f) => {
                const arrow = posArrow(f.current.position, f.previous.position)
                const noise = f.current.impressions < 10 && f.previous.impressions < 10
                return (
                  <tr key={f.id} className="border-b border-[#f4f6f9] last:border-0">
                    <td className="py-2 pr-3 font-medium text-[#17345a]">{f.label}{noise && <span className="text-[#9aa5b1] font-normal"> (müra)</span>}</td>
                    <td className="py-2 pr-3 text-right">{fmtPos(f.current.position)}</td>
                    <td className="py-2 pr-3 text-right text-[#5a6474]">{fmtPos(f.previous.position)}</td>
                    <td className={`py-2 pr-3 text-center ${arrow.classes}`}>{arrow.symbol}</td>
                    <td className="py-2 pr-3 text-right">{f.current.impressions}</td>
                    <td className="py-2 pr-3 text-right">{f.current.clicks}</td>
                    <td className="py-2 text-[13px]">
                      {f.carrier ? (
                        <span className={f.carrierMatchesTarget === true ? "text-green-700" : f.carrierMatchesTarget === false ? "text-amber-700" : "text-[#5a6474]"} title={f.carrier.page}>
                          {shortPath(f.carrier.page)}
                          {f.carrierMatchesTarget === true && " ✓"}
                          {f.carrierMatchesTarget === false && f.targetPage ? ` ⚠ → peaks: ${f.targetPage}` : ""}
                        </span>
                      ) : (
                        <span className="text-[#9aa5b1]">–</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Geo-grid: kaardi nähtavus (Maps-positsioon mõõtepunktide kaupa) */}
      <GeoGridSection geogrid={s.geogrid} />

      {/* AI-nähtavus: kas AI-otsingud SPS-i soovitavad (12 fikseeritud päringut, ai-visibility.ts) */}
      {s.aiVisibilityStatus === "skipped_no_keys" && !(s.aiVisibility && s.aiVisibility.providers.length > 0) && (
        <div className="bg-white rounded-2xl p-6 mb-6">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">AI-nähtavus</h2>
          <p className="text-[15px] text-[#5a6474]">AI-nähtavuse mõõtmine jäeti vahele — API võtmed puuduvad</p>
        </div>
      )}
      {s.aiVisibility && s.aiVisibility.providers.length > 0 && (
        <div className="bg-white rounded-2xl p-6 mb-6 overflow-x-auto">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">AI-nähtavus — kas AI-otsingud SPS-i soovitavad?</h2>
          <p className="text-[13px] text-[#5a6474] mb-3">
            Iga nädal esitatakse 12 fikseeritud päringut (ET/EN/RU) AI-otsingutele. See on kolmas, eraldi mõõdik:
            Geo-grid mõõdab Maps&apos;i, top-päringud orgaanilist otsingut — see siin AI-vestluste vastuseid.
          </p>
          <table className="w-full text-[15px] mb-4">
            <thead>
              <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                <th className="py-2 pr-3 font-medium">Teenus</th>
                <th className="py-2 font-medium text-right">SPS mainitud</th>
              </tr>
            </thead>
            <tbody>
              {s.aiVisibility.providers.map((p) => (
                <tr key={p.provider} className="border-b border-[#f4f6f9] last:border-0">
                  <td className="py-2 pr-3 font-medium text-[#17345a]">{p.provider}</td>
                  <td className="py-2 text-right">
                    {p.mentioned}/{p.asked}
                    {p.deltaMentioned !== undefined && (
                      <span className={`text-[13px] ${p.deltaMentioned > 0 ? "text-green-700" : p.deltaMentioned < 0 ? "text-red-700" : "text-[#9aa5b1]"}`}>
                        {" "}({p.deltaMentioned > 0 ? "+" : ""}{p.deltaMentioned})
                      </span>
                    )}
                    {p.failed > 0 && <span className="text-[13px] text-amber-700"> · {p.failed} ebaõnnestus</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3 className="text-[15px] font-bold text-[#17345a] mb-2">Milliste päringute peale SPS-i mainiti?</h3>
          <div className="space-y-2 mb-4">
            {s.aiVisibility.providers.flatMap((p) =>
              p.prompts.map((pr) => (
                <div key={`${p.provider}-${pr.id}`} className="border-b border-[#f4f6f9] last:border-0 pb-2">
                  <div className="text-[14px] text-[#17345a]">
                    <span className="text-[#9aa5b1] uppercase text-[12px]">{pr.locale}</span>{" "}
                    {AI_PROMPT_BY_ID[pr.id]?.text ?? pr.id}
                    {s.aiVisibility!.providers.length > 1 && <span className="text-[#9aa5b1] text-[12px]"> ({p.provider})</span>}
                  </div>
                  <div className="text-[13px] mt-0.5">
                    {pr.sps === null ? (
                      <span className="text-amber-700">päring ebaõnnestus</span>
                    ) : pr.sps ? (
                      <span className="text-green-700 font-medium">✓ SPS-i mainitud</span>
                    ) : (
                      <span className="text-[#9aa5b1]">SPS-i ei mainitud</span>
                    )}
                    {pr.competitors.length > 0 && (
                      <span className="text-[#9aa5b1]"> · konkurente samas vastuses: {pr.competitors.join(", ")}</span>
                    )}
                  </div>
                  {pr.snippet && (
                    <div className="text-[13px] text-[#4a5568] italic mt-0.5">„{pr.snippet}“</div>
                  )}
                </div>
              )),
            )}
          </div>

          {s.aiVisibility.topCompetitors.length > 0 && (
            <p className="text-[14px] text-[#4a5568] mb-3">
              <strong>Konkurente mainiti vastustes:</strong>{" "}
              {s.aiVisibility.topCompetitors.slice(0, 8).map(([n, c]) => `${n} (${c})`).join(", ")}
            </p>
          )}

          <h3 className="text-[15px] font-bold text-[#17345a] mb-2">Milliseid allikaid AI vastustes tsiteerib?</h3>
          {(() => {
            const buckets: Record<string, [string, number][]> = { own: [], platform: [], thirdparty: [], competitor: [], unknown: [] }
            for (const [domain, count] of s.aiVisibility!.topDomains) buckets[classifyAiSourceDomain(domain)].push([domain, count])
            const row = (label: string, note: string, list: [string, number][], classes: string) =>
              list.length > 0 ? (
                <div className="mb-2">
                  <span className={`text-[14px] font-medium ${classes}`}>{label}:</span>{" "}
                  <span className="text-[14px] text-[#4a5568]">{list.slice(0, 8).map(([d, c]) => `${d} (${c})`).join(", ")}</span>
                  <div className="text-[13px] text-[#5a6474]">{note}</div>
                </div>
              ) : null
            return (
              <>
                {row("Meie leht", "AI loeb spsgrupp.ee juba — sisu on masinloetav. Hoia hinnad/KKK/teenuste kirjeldused värskena.", buckets.own, "text-green-700")}
                {row("Platvormid, mida ise haldame", "Halda aktiivselt: Google Business Profile (arvustused + postitused), LinkedIn, Wikidata kirje (kavand olemas).", buckets.platform, "text-blue-700")}
                {row("Kolmandad kohad — siin SAAB nähtavust kasvatada", "Tegevus: vii SPS-i kirjed ajakohaseks ja hangu mainimisi/arvustusi/artikleid just nendes kohtades.", buckets.thirdparty, "text-green-700")}
                {row("Konkurentide endi lehed", "Neid mõjutada ei saa — AI lihtsalt loeb nende lehti. Vastukaal: kata meie lehel samad teemad (hinnad, KKK, teenuste detailid) vähemalt sama põhjalikult.", buckets.competitor, "text-amber-800")}
                {row("Muud / tundmatud", "Kontrolli käsitsi: kataloog/portaal → lisa kirje; konkurent → sama vastukaal kui eelmises punktis.", buckets.unknown, "text-[#5a6474]")}
              </>
            )
          })()}
        </div>
      )}

      {/* Top queries */}
      {s.gsc && s.gsc.topQueries.length > 0 && (
        <div className="bg-white rounded-2xl p-6 mb-6 overflow-x-auto">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">Top päringud — Google&apos;i orgaaniline otsing (näitamiste järgi)</h2>
          <p className="text-[13px] text-[#5a6474] mb-3">
            Search Console&apos;i andmed orgaanilisest veebiotsingust (pos = näitamistega kaalutud keskmine kogu perioodi kohta).
            See on teine mõõdik kui ülal oleval kaardil: Maps&apos;i positsiooni määrab äriprofiil ja otsija asukoht, orgaanilise positsiooni veebileht — need numbrid ei pea kattuma.
          </p>
          <table className="w-full text-[14px] min-w-[620px]">
            <thead>
              <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                <th className="py-2 pr-3 font-medium">Päring</th>
                <th className="py-2 pr-3 font-medium text-right">Näitamised</th>
                <th className="py-2 pr-3 font-medium text-right">Klikid</th>
                <th className="py-2 pr-3 font-medium text-right">CTR</th>
                <th className="py-2 pr-3 font-medium text-right">Pos</th>
                <th className="py-2 font-medium text-right">Eelmine pos</th>
              </tr>
            </thead>
            <tbody>
              {s.gsc.topQueries.slice(0, 20).map((q) => {
                const prev = prevQueryMap.get(q.query)
                const arrow = posArrow(q.position, prev?.position ?? null)
                return (
                  <tr key={q.query} className="border-b border-[#f4f6f9] last:border-0">
                    <td className="py-2 pr-3 text-[#17345a]">{q.query}</td>
                    <td className="py-2 pr-3 text-right">{q.impressions}</td>
                    <td className="py-2 pr-3 text-right">{q.clicks}</td>
                    <td className="py-2 pr-3 text-right">{(q.ctr * 100).toFixed(1).replace(".", ",")} %</td>
                    <td className="py-2 pr-3 text-right">{fmtPos(q.position)} <span className={arrow.classes}>{arrow.symbol}</span></td>
                    <td className="py-2 text-right text-[#5a6474]">{prev ? fmtPos(prev.position) : "–"}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* New queries */}
      {s.gsc && s.gsc.newQueries.length > 0 && (
        <div className="bg-white rounded-2xl p-6 mb-6 overflow-x-auto">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">Uued päringud (võimalikud uued märksõnad)</h2>
          <p className="text-[13px] text-[#5a6474] mb-3">Ilmunud sel nädalal (eelmisel praktiliselt puudusid), brändipäringud välja arvatud.</p>
          <table className="w-full text-[14px] min-w-[480px]">
            <thead>
              <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                <th className="py-2 pr-3 font-medium">Päring</th>
                <th className="py-2 pr-3 font-medium text-right">Näitamised</th>
                <th className="py-2 font-medium text-right">Pos</th>
              </tr>
            </thead>
            <tbody>
              {s.gsc.newQueries.map((q) => (
                <tr key={q.query} className="border-b border-[#f4f6f9] last:border-0">
                  <td className="py-2 pr-3 text-[#17345a]">{q.query}</td>
                  <td className="py-2 pr-3 text-right">{q.impressions}</td>
                  <td className="py-2 text-right">{fmtPos(q.position)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Ads campaigns */}
      {s.ads?.available && s.ads.campaigns.length > 0 && (
        <div className="bg-white rounded-2xl p-6 mb-6 overflow-x-auto">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-3">Google Ads kampaaniad</h2>
          <table className="w-full text-[14px] min-w-[760px]">
            <thead>
              <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                <th className="py-2 pr-3 font-medium">Kampaania</th>
                <th className="py-2 pr-3 font-medium text-right">Kulu</th>
                <th className="py-2 pr-3 font-medium text-right">Klikid</th>
                <th className="py-2 pr-3 font-medium text-right">CPC</th>
                <th className="py-2 pr-3 font-medium text-right">Konv</th>
                <th className="py-2 pr-3 font-medium text-right">Näitam. osa</th>
                <th className="py-2 pr-3 font-medium text-right">Kaotatud (koht)</th>
                <th className="py-2 font-medium text-right">Kaotatud (eelarve)</th>
              </tr>
            </thead>
            <tbody>
              {s.ads.campaigns.map((c) => (
                <tr key={c.name} className="border-b border-[#f4f6f9] last:border-0">
                  <td className="py-2 pr-3 text-[#17345a] font-medium">{c.name}</td>
                  <td className="py-2 pr-3 text-right">{fmtMoney(c.cost)}</td>
                  <td className="py-2 pr-3 text-right">{c.clicks}</td>
                  <td className="py-2 pr-3 text-right">{fmtMoney(c.avgCpc)}</td>
                  <td className="py-2 pr-3 text-right">{c.allConversions.toFixed(1).replace(".", ",")}</td>
                  <td className="py-2 pr-3 text-right">{fmtPct(c.impressionShare)}</td>
                  <td className="py-2 pr-3 text-right">{fmtPct(c.rankLostIS)}</td>
                  <td className="py-2 text-right">{fmtPct(c.budgetLostIS)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[13px] text-[#5a6474] mt-3">
            Brändi päringud: {fmtMoney(s.ads.brand.cost)} / {s.ads.brand.clicks} klikki · mitte-brändi: {fmtMoney(s.ads.nonBrand.cost)} / {s.ads.nonBrand.clicks} klikki.
            {s.ads.totals.cost > 0 ? ` Otsingupäringute andmed katavad ${Math.round(((s.ads.brand.cost + s.ads.nonBrand.cost) / s.ads.totals.cost) * 100)} % kogukulust — ülejäänud osa jaotab Google privaatsuskünnise tõttu („Muud otsingupäringud"), see EI OLE brändi- ega konkurentide kulu.` : ""}
            „Kaotatud (koht)“ = konkurentsikaotus (ad rank), „kaotatud (eelarve)“ = eelarve piirang.
          </p>
        </div>
      )}

      {/* Ads conversions by action — hinnapäringud vs telefon/e-post klikid (kliendi palve 01.10.2026) */}
      {s.ads?.available && s.ads.conversionBreakdown !== undefined && (
        <div className="bg-white rounded-2xl p-6 mb-6 overflow-x-auto">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-1">Ads konversioonid toiminguti</h2>
          <p className="text-[13px] text-[#5a6474] mb-3">
            Ainult primaarsed toimingud (Adsi „Conversions“ veerg). „Vormipäring“ = päris hinnapäring; „Telefon/e-post klikk“ EI OLE päring. Päringute tõde on andmebaasi tabel allpool.
          </p>
          <table className="w-full text-[14px] min-w-[480px]">
            <thead>
              <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                <th className="py-2 pr-3 font-medium">Toiming</th>
                <th className="py-2 pr-3 font-medium">Tüüp</th>
                <th className="py-2 font-medium text-right">Konv (nädal)</th>
              </tr>
            </thead>
            <tbody>
              {s.ads.conversionBreakdown.map((b) => (
                <tr key={`${b.name}-${b.category}`} className="border-b border-[#f4f6f9] last:border-0">
                  <td className="py-2 pr-3 text-[#17345a]">{b.name}</td>
                  <td className="py-2 pr-3 text-[#4a5568]">{CONV_CATEGORY_LABELS[b.category] ?? b.category}</td>
                  <td className="py-2 text-right">{fmtConv(b.conversions)}</td>
                </tr>
              ))}
              {s.ads.conversionBreakdown.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-2 text-[#5a6474]">Primaarseid konversioone sel perioodil ei registreeritud.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Forms */}
      {s.forms && (
        <div className="bg-white rounded-2xl p-6 mb-6">
          <h2 className="text-[18px] font-bold text-[#17345a] mb-3">Päringud (andmebaas = tõde)</h2>

          {/* Offline conversions status — always visible so admin sees what is/is not sent to Google */}
          <div className="rounded-xl border border-[#dbeafe] bg-[#f4f9ff] p-4 mb-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#17345a] mb-1">
                  Google&apos;i offline-konversioonid
                  {s.offlineConversions && (
                    <span className={`ml-2 inline-block text-[12px] font-bold rounded-lg px-2 py-0.5 ${s.offlineConversions.status === "ok" ? "bg-green-100 text-green-700" : s.offlineConversions.status === "partial" ? "bg-amber-100 text-amber-800" : s.offlineConversions.status === "failed" ? "bg-red-100 text-red-700" : "bg-slate-100 text-[#5a6474]"}`}>
                      {s.offlineConversions.status === "ok" ? "✓ Saadetud" : s.offlineConversions.status === "partial" ? "⚠ Osaliselt" : s.offlineConversions.status === "failed" ? "✕ Tõrge" : "? Puudub"}
                    </span>
                  )}
                </h3>
                {s.offlineConversions ? (
                  <>
                    <p className="text-[14px] text-[#4a5568] max-w-[720px]">{s.offlineConversions.note}</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-[14px]">
                      <div><span className="text-[#5a6474]">Vormipäringud:</span> <strong className="text-[#17345a]">{s.offlineConversions.formSuccess} OK</strong>{s.offlineConversions.formErrors > 0 && <span className="text-red-700"> / {s.offlineConversions.formErrors} viga</span>}</div>
                      <div><span className="text-[#5a6474]">Võidetud lepingud:</span> <strong className="text-[#17345a]">{s.offlineConversions.wonSuccess} OK</strong>{s.offlineConversions.wonErrors > 0 && <span className="text-red-700"> / {s.offlineConversions.wonErrors} viga</span>}</div>
                      {s.offlineConversions.requestId && (
                        <div className="col-span-2">
                          <span className="text-[#5a6474]">Request ID:</span>{" "}
                          <code className="text-[13px] text-[#17345a] bg-white px-1.5 py-0.5 rounded border border-[#d7e7fa]">{s.offlineConversions.requestId}</code>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-[14px] text-[#4a5568]">
                    Ühtegi üleslaadimist pole veel logitud. Igapäevane cron jooksutab seda 05:00 UTC.
                    Kui soovid kohe näha, mis Google&apos;ile saadetaks, tee dry-run või laadi üles käsitsi.
                  </p>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  onClick={() => runOfflineConversions(true)}
                  disabled={offlineRun.loading}
                  className="bg-white border border-[#17345a] text-[#17345a] py-2 px-4 rounded-xl text-[14px] font-medium hover:bg-[#f8fafc] transition-colors disabled:opacity-60"
                >
                  {offlineRun.loading ? "Töötlen…" : "Dry-run"}
                </button>
                <button
                  onClick={() => runOfflineConversions(false)}
                  disabled={offlineRun.loading}
                  className="bg-[#17345a] text-white py-2 px-4 rounded-xl text-[14px] font-medium hover:bg-[#1e4a7a] transition-colors disabled:opacity-60"
                >
                  {offlineRun.loading ? "Töötlen…" : "Laadi üles"}
                </button>
              </div>
            </div>

            {offlineRun.result && (
              <div className={`mt-3 rounded-lg p-3 text-[14px] ${offlineRun.result.dryRun ? "bg-white border border-[#d7e7fa]" : offlineRun.result.status === "ok" ? "bg-green-50 border border-green-200" : offlineRun.result.status === "partial" ? "bg-amber-50 border border-amber-200" : "bg-red-50 border border-red-200"}`}>
                <strong className="text-[#17345a]">{offlineRun.result.dryRun ? "Dry-run tulemus" : "Live-tulemus"}:</strong>{" "}
                {offlineRun.result.note}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-1">
                  <div>Vormipäringud: <strong>{offlineRun.result.formSuccess} OK</strong>{offlineRun.result.formErrors > 0 && <span className="text-red-700"> / {offlineRun.result.formErrors} viga</span>}</div>
                  <div>Võidetud lepingud: <strong>{offlineRun.result.wonSuccess} OK</strong>{offlineRun.result.wonErrors > 0 && <span className="text-red-700"> / {offlineRun.result.wonErrors} viga</span>}</div>
                  {offlineRun.result.requestId && <div className="col-span-2">Request ID: <code className="text-[13px]">{offlineRun.result.requestId}</code></div>}
                </div>
              </div>
            )}
            {offlineRun.error && (
              <div className="mt-3 rounded-lg p-3 text-[14px] bg-red-50 border border-red-200 text-red-700">
                {offlineRun.error}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Card label="Kontaktpäringud" value={String(s.forms.current.contact)}>
              <span className="text-[#5a6474]">eelmine nädal: {s.forms.previous.contact}</span>
            </Card>
            <Card label="Tööavaldused" value={String(s.forms.current.career)}>
              <span className="text-[#5a6474]">eelmine nädal: {s.forms.previous.career}</span>
            </Card>
            <Card label="Spämm" value={String(s.forms.current.spam)}>
              <span className="text-[#5a6474]">eelmine nädal: {s.forms.previous.spam}</span>
            </Card>
            <Card label="Tasu / kasum (nädal)" value={`${fmtMoney(s.forms.current.feeTotal)} / ${fmtMoney(s.forms.current.profitTotal)}`}>
              <span className="text-[#5a6474]">gclid-päringuid: {s.forms.current.gclidLeads}</span>
            </Card>
          </div>
          {s.forms.topPages.length > 0 && (
            <>
              <h3 className="text-[15px] font-bold text-[#17345a] mb-2">Päringud lehe kaupa</h3>
              <table className="w-full text-[14px]">
                <tbody>
                  {s.forms.topPages.map((p) => (
                    <tr key={p.pageUrl} className="border-b border-[#f4f6f9] last:border-0">
                      <td className="py-1.5 pr-3 text-[#17345a] break-all">{p.pageUrl}</td>
                      <td className="py-1.5 text-right w-16">{p.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {(s.forms.leads ?? []).length > 0 && (
            <div className="mt-5">
              <h3 className="text-[15px] font-bold text-[#17345a] mb-1">Nädala päringud (hoolduskoristuse klassifikatsioon)</h3>
              <p className="text-[13px] text-[#5a6474] mb-2">
                Põhieesmärk eraldi välja toodud: „regulaarne hooldus“ = selge korduvus sõnumis, „tõenäoliselt regulaarne“ = ettevõtte äripinna koristus ilma ühekordse märgita. „· välikoristus“ = välialade hooldus (kõnniteed, hoovid, parklad, muru, lumi) — kajastub siseruumide hoolduskoristusest eraldi.
              </p>
              {s.forms.window && (
                <p className="text-[13px] text-[#5a6474] mb-2">
                  Päringute aken: {s.forms.window.start} – {s.forms.window.end} (kõik päringud kuni raporti koostamiseni; Google&apos;i statistika lõppeb ~2 päeva varem).
                </p>
              )}
              {(s.forms.current.contactOnly ?? 0) > 0 && (
                <p className="text-[15px] text-[#5a6474] mb-2">
                  Kontaktpäringutest {s.forms.current.contactOnly} on ainult kontaktandmete jätmised (ilma teenuse kirjelduseta) — ei ole hinnapäringud.
                </p>
              )}
              {formsExcluded && (
                <p className="text-[13px] text-[#5a6474] mb-2">{formsExcluded}</p>
              )}
              {maintCost && (
                <p className="text-[14px] text-[#17345a] bg-[#f0f7ff] border border-[#d7e7fa] rounded-lg px-3 py-2 mb-2">{maintCost}</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-[14px] min-w-[640px]">
                  <thead>
                    <tr className="text-left text-[#5a6474] border-b border-[#edf0f4]">
                      <th className="py-2 pr-3 font-medium">Kuupäev</th>
                      <th className="py-2 pr-3 font-medium">Ettevõte</th>
                      <th className="py-2 pr-3 font-medium">Hooldus?</th>
                      <th className="py-2 pr-3 font-medium">Allikas</th>
                      <th className="py-2 font-medium">Sõnum (lühidalt)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(s.forms.leads ?? []).map((l) => (
                      <tr key={l.id} className="border-b border-[#f4f6f9] last:border-0 align-top">
                        <td className="py-2 pr-3 text-[#5a6474] whitespace-nowrap">{l.createdAt.slice(0, 10).split("-").reverse().join(".")}</td>
                        <td className="py-2 pr-3 font-medium text-[#17345a]">{l.company || "—"}</td>
                        <td className="py-2 pr-3">
                          <span className={`inline-block text-[12px] font-bold rounded-lg px-2 py-0.5 ${l.maintenance === "yes" ? "bg-green-100 text-green-700" : l.maintenance === "likely" ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-[#5a6474]"}`}>
                            {l.maintenance === "yes" ? "Regulaarne hooldus" : l.maintenance === "likely" ? "Tõenäoliselt regulaarne" : "Ühekordne/muu"}
                            {l.maintenance !== "no" && l.serviceKind === "outdoor" ? " · välikoristus" : ""}
                            {l.contactOnly ? " · ainult kontaktandmed" : ""}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-[#4a5568]">{l.viaAds ? "Google Ads" : l.source ? l.source : "–"}</td>
                        <td className="py-2 text-[#4a5568]">{l.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* GA4 channels + top pages */}
      {s.ga4 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <div className="bg-white rounded-2xl p-6">
            <h2 className="text-[18px] font-bold text-[#17345a] mb-3">Kanalid (GA4)</h2>
            <table className="w-full text-[14px]">
              <tbody>
                {s.ga4.channels.map((c) => (
                  <tr key={c.channel} className="border-b border-[#f4f6f9] last:border-0">
                    <td className="py-1.5 pr-3 text-[#17345a]">{c.channel}</td>
                    <td className="py-1.5 pr-3 text-right w-20">{Math.round(c.sessions)}</td>
                    <td className="py-1.5 text-right w-24 text-[#5a6474]">{Math.round(c.keyEvents)} key ev</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bg-white rounded-2xl p-6">
            <h2 className="text-[18px] font-bold text-[#17345a] mb-3">Top lehed (GA4)</h2>
            <table className="w-full text-[14px]">
              <tbody>
                {s.ga4.topPages.slice(0, 10).map((p) => (
                  <tr key={p.path} className="border-b border-[#f4f6f9] last:border-0">
                    <td className="py-1.5 pr-3 text-[#17345a] break-all">{p.path}</td>
                    <td className="py-1.5 text-right w-16">{Math.round(p.sessions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Küpsisevaba liiklus (page_views) — consent-sõltumatu ristkontroll GA4-le */}
      {s.pageViews && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <div className="bg-white rounded-2xl p-6">
            <h2 className="text-[18px] font-bold text-[#17345a] mb-1">Liiklus (küpsisevaba)</h2>
            <p className="text-[14px] text-[#5a6474] mb-3">Serveripoolne mõõtmine, mis ei sõltu küpsisebänneri valikust. {s.pageViews.current.views} vaatamist · {s.pageViews.current.visitors} päevast unikaalset külastajat (eelmine nädal: {s.pageViews.previous.views} / {s.pageViews.previous.visitors}).</p>
            <table className="w-full text-[14px]">
              <tbody>
                {s.pageViews.referrers.map((r) => (
                  <tr key={r.host || "direct"} className="border-b border-[#f4f6f9] last:border-0">
                    <td className="py-1.5 pr-3 text-[#17345a] break-all">{r.host || "Otse/teadmata"}</td>
                    <td className="py-1.5 text-right w-16">{r.views}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bg-white rounded-2xl p-6">
            <h2 className="text-[18px] font-bold text-[#17345a] mb-3">Top lehed (küpsisevaba)</h2>
            <table className="w-full text-[14px]">
              <tbody>
                {s.pageViews.topPaths.map((p) => (
                  <tr key={p.path} className="border-b border-[#f4f6f9] last:border-0">
                    <td className="py-1.5 pr-3 text-[#17345a] break-all">{p.path}</td>
                    <td className="py-1.5 text-right w-16">{p.views}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
