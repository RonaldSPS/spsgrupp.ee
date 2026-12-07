import test from "node:test"
import assert from "node:assert/strict"
import { buildReportEmail } from "../reporting/email-html"
import type { StoredReport } from "../reporting/types"

function report(over: Partial<StoredReport["snapshot"]>): StoredReport {
  return {
    id: 1,
    weekStart: "2026-11-20",
    weekEnd: "2026-11-26",
    createdAt: "2026-11-27T06:00:00.000Z",
    snapshot: {
      generatedAt: "2026-11-27T06:00:00.000Z",
      period: { start: "2026-11-20", end: "2026-11-26", prevStart: "2026-11-13", prevEnd: "2026-11-19" },
      ga4: null,
      gsc: null,
      ads: null,
      forms: null,
      errors: [],
      ...over,
    },
    insights: [],
    narrative: "",
    emailSentAt: null,
    emailError: "",
  }
}

const skippedNote = "AI-nähtavuse mõõtmine jäeti vahele — API võtmed puuduvad"

test("report email explains explicitly when AI visibility was skipped for missing keys", async () => {
  const email = await buildReportEmail(report({ aiVisibilityStatus: "skipped_no_keys" }), "https://example.test/report/1")
  assert.ok(email.html.includes(skippedNote))
  assert.ok(email.text.includes(skippedNote))
})

test("AI visibility data keeps its existing rendering instead of the skipped note", async () => {
  const email = await buildReportEmail(report({
    aiVisibilityStatus: "skipped_no_keys",
    aiVisibility: {
      generatedAt: "2026-11-27T06:00:00.000Z",
      providers: [{ provider: "openai", asked: 1, mentioned: 1, failed: 0, prompts: [] }],
      topCompetitors: [],
      topDomains: [],
    },
  }), "https://example.test/report/1")
  assert.ok(email.html.includes("AI-nähtavus — kas AI-otsingud SPS-i soovitavad?"))
  assert.ok(email.html.includes("1/1"))
  assert.ok(!email.html.includes(skippedNote))
  assert.ok(!email.text.includes(skippedNote))
})
