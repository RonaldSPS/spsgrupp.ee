import test from "node:test"
import assert from "node:assert/strict"
import {
  buildSiteChanges,
  classifyCommit,
  cleanSubject,
  filterCommits,
  selectWindowCommits,
  summarizeSiteChanges,
} from "../reporting/changes"
import type { GitHistoryCommit } from "../reporting/changes"

function makeCommit(over: Partial<GitHistoryCommit>): GitHistoryCommit {
  return {
    hash: "abc1234",
    date: "2026-10-06T10:00:00+03:00",
    subject: "feat(content): näidis",
    files: [{ s: "M", p: "lib/reporting/generate.ts" }],
    ...over,
  }
}

/* ---------- filterCommits: aken (since, until] ---------- */

test("filterCommits: since on välja jäetud, until kaasa arvatud", () => {
  const commits = [
    makeCommit({ hash: "a", date: "2026-10-03T06:00:00+03:00" }), // == since -> välja
    makeCommit({ hash: "b", date: "2026-10-05T12:00:00+03:00" }),
    makeCommit({ hash: "c", date: "2026-10-10T06:00:00+03:00" }), // == until -> sees
    makeCommit({ hash: "d", date: "2026-10-10T06:00:01+03:00" }), // > until -> välja
  ]
  const out = filterCommits(commits, "2026-10-03T06:00:00+03:00", "2026-10-10T06:00:00+03:00")
  assert.deepEqual(out.map((c) => c.hash), ["b", "c"])
})

/* ---------- classifyCommit: blog > content > seo > technical ---------- */

test("classifyCommit: prepared/posts + blogi generated failid -> blog", () => {
  assert.equal(
    classifyCommit(makeCommit({ files: [{ s: "A", p: "wordpress_migration/prepared/posts/post-9003.json" }] })),
    "blog",
  )
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "app/(et)/blog/posts.generated.ts" }] })), "blog")
})

test("classifyCommit: lehe definitsioonid, messages ja komponendid -> content", () => {
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "lib/pages/definitions/hoolduskoristus.ts" }] })), "content")
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "messages/et.json" }] })), "content")
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "app/components/templates/ServiceDetailTemplate.tsx" }] })), "content")
})

test("classifyCommit: proxy/next.config/sitemap -> seo", () => {
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "proxy.ts" }] })), "seo")
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "next.config.ts" }] })), "seo")
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "app/sitemap.ts" }] })), "seo")
})

test("classifyCommit: blog võidab contenti üle (posts.generated + messages samas commitis)", () => {
  assert.equal(
    classifyCommit(makeCommit({ files: [
      { s: "M", p: "app/(et)/blog/posts.generated.ts" },
      { s: "M", p: "messages/et.json" },
    ] })),
    "blog",
  )
})

test("classifyCommit: ülejäänud (nt reporting/sisu-tehnika) -> technical", () => {
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "lib/reporting/insights.ts" }] })), "technical")
  assert.equal(classifyCommit(makeCommit({ files: [{ s: "M", p: "scripts/i18n-validate.ts" }] })), "technical")
})

/* ---------- cleanSubject ---------- */

test("cleanSubject: eemaldab conventional-commit prefixi ja kapitaliseerib", () => {
  assert.equal(cleanSubject("feat(seo): avalehe H1/H2 geo-fookus"), "Avalehe H1/H2 geo-fookus")
  assert.equal(cleanSubject("fix(forms): päringu allika jälgimine"), "Päringu allika jälgimine")
})

test("cleanSubject: lõikab pika selgituse em-dash'i järel ära", () => {
  assert.equal(cleanSubject("feat(blog): kaks oktoobri artiklit — pikk selgitus detailidega"), "Kaks oktoobri artiklit")
})

test("cleanSubject: prefixita subject jääb alles, kapitaliseerituna", () => {
  assert.equal(cleanSubject("uuendatud hinnainfo"), "Uuendatud hinnainfo")
})

/* ---------- selectWindowCommits: järelhaave (30.10.2026) ---------- */

test("selectWindowCommits: ilma catchUp-kontekstita = filterCommits", () => {
  const commits = [
    makeCommit({ hash: "a", date: "2026-10-03T06:00:00+03:00" }),
    makeCommit({ hash: "b", date: "2026-10-05T12:00:00+03:00" }),
  ]
  const out = selectWindowCommits(commits, "2026-10-03T06:00:00+03:00", "2026-10-10T06:00:00+03:00")
  assert.deepEqual(out.map((c) => c.hash), ["b"])
})

test("selectWindowCommits: aknast ja varasematest raportitest vahele jäänud commit tõstetakse järele", () => {
  // Stsenaarium 30.10.2026 raportist: mega-commit ca8da6e (26.10) jäi aknasse,
  // aga git-history fail seda ei sisaldanud -> raport näitas vaid 8d0107f.
  // Järgmise raporti aken on (30.10, 6.11] — ca8da6e peab järelhaavena kaasa tulema.
  const commits = [
    makeCommit({ hash: "new1", date: "2026-11-04T10:00:00+02:00", subject: "feat(content): uus sisutöö" }),
    makeCommit({ hash: "ca8da6e", date: "2026-10-26T23:19:56+02:00", subject: "feat(turundus): kliendi 26.10 audit — pikk selgitus" }),
    makeCommit({ hash: "8d0107f", date: "2026-10-23T15:12:56+03:00", subject: "feat(turundus): nadalaraporti leiud — pikk selgitus" }),
  ]
  const out = selectWindowCommits(
    commits,
    "2026-10-30T06:00:00.000Z",
    "2026-11-06T06:00:00.000Z",
    { shownHashes: new Set(["8d0107f"]) }, // eelmine raport näitas seda
  )
  assert.deepEqual(out.map((c) => c.hash), ["new1", "ca8da6e"])
})

test("selectWindowCommits: üleminek ilma hash'ideta — dedupe cleaned-subject'i kaudu", () => {
  const commits = [
    makeCommit({ hash: "new1", date: "2026-11-04T10:00:00+02:00", subject: "feat(content): uus sisutöö" }),
    makeCommit({ hash: "ca8da6e", date: "2026-10-26T23:19:56+02:00", subject: "feat(turundus): kliendi 26.10 audit — pikk selgitus" }),
    makeCommit({ hash: "8d0107f", date: "2026-10-23T15:12:56+03:00", subject: "feat(turundus): nadalaraporti 15.-21.10 leiud + kliendi kiri 23.10 — pikk selgitus" }),
  ]
  const out = selectWindowCommits(
    commits,
    "2026-10-30T06:00:00.000Z",
    "2026-11-06T06:00:00.000Z",
    { shownHashes: new Set(), shownItems: ["Nadalaraporti 15.-21.10 leiud + kliendi kiri 23.10"] },
  )
  assert.deepEqual(out.map((c) => c.hash), ["new1", "ca8da6e"])
})

test("selectWindowCommits: väga vanad commitid (>21p) ja liiga varased ei tõuseta", () => {
  const commits = [
    makeCommit({ hash: "new1", date: "2026-11-04T10:00:00+02:00" }),
    makeCommit({ hash: "old", date: "2026-10-01T10:00:00+03:00" }), // > 21p enne until
  ]
  const out = selectWindowCommits(
    commits,
    "2026-10-30T06:00:00.000Z",
    "2026-11-06T06:00:00.000Z",
    { shownHashes: new Set() },
  )
  assert.deepEqual(out.map((c) => c.hash), ["new1"])
})

test("buildSiteChanges: salvestab commitide hash'id", () => {
  const out = buildSiteChanges(
    [makeCommit({ hash: "abc1234" }), makeCommit({ hash: "def5678" })],
    "2026-10-01T00:00:00+03:00",
    "2026-10-08T00:00:00+03:00",
  )
  assert.deepEqual(out.commitHashes, ["abc1234", "def5678"])
})

test("buildSiteChanges: grupid, count'id ja uute postituste dedupe", () => {
  const commits = [
    makeCommit({
      hash: "a",
      subject: "feat(blog): kaks artiklit — detailid",
      files: [{ s: "A", p: "wordpress_migration/prepared/posts/post-9003.json" }],
      newPosts: ["Mis on hoolduskoristus?"],
    }),
    makeCommit({
      hash: "b",
      subject: "feat(blog): sama postitus teisest harust",
      files: [{ s: "A", p: "wordpress_migration/prepared/posts/post-9003.json" }],
      newPosts: ["Mis on hoolduskoristus?"],
    }),
    makeCommit({ hash: "c", subject: "feat(content): hinnainfo uuendatud", files: [{ s: "M", p: "lib/pages/definitions/kontori-koristus.ts" }] }),
    makeCommit({ hash: "d", subject: "fix(ads): offline import", files: [{ s: "M", p: "lib/reporting/offline-conversions.ts" }] }),
  ]
  const out = buildSiteChanges(commits, "2026-10-01T00:00:00+03:00", "2026-10-08T00:00:00+03:00")
  assert.equal(out.commits, 4)
  assert.deepEqual(out.newBlogPosts, ["Mis on hoolduskoristus?"])
  assert.deepEqual(
    out.groups.map((g) => [g.key, g.count]),
    [["blog", 2], ["content", 1], ["technical", 1]],
  )
})

test("buildSiteChanges: tühi aken -> 0 commiti ja tühjad grupid", () => {
  const out = buildSiteChanges([], "2026-10-01T00:00:00+03:00", "2026-10-08T00:00:00+03:00")
  assert.equal(out.commits, 0)
  assert.deepEqual(out.groups, [])
  assert.deepEqual(out.newBlogPosts, [])
})

test("buildSiteChanges: märgib aegunud git-ajaloo (historyGeneratedAt enne akent)", () => {
  const stale = buildSiteChanges(
    [],
    "2026-12-18T06:00:00.000Z",
    "2026-12-25T06:00:00.000Z",
    "2026-12-07T10:06:52.495Z",
  )
  assert.equal(stale.stale, true)
  assert.equal(stale.historyGeneratedAt, "2026-12-07T10:06:52.495Z")

  const fresh = buildSiteChanges(
    [],
    "2026-12-18T06:00:00.000Z",
    "2026-12-25T06:00:00.000Z",
    "2026-12-25T05:00:00.000Z",
  )
  assert.equal(fresh.stale, undefined)
  assert.equal(fresh.historyGeneratedAt, "2026-12-25T05:00:00.000Z")
})

/* ---------- summarizeSiteChanges: ilma LLM-võtmeta null ---------- */

test("summarizeSiteChanges: ilma ANTHROPIC/DEEPSEEK võtmeta tagastab null", async () => {
  const prevAnthropic = process.env.ANTHROPIC_API_KEY
  const prevDeepseek = process.env.DEEPSEEK_API_KEY
  delete process.env.ANTHROPIC_API_KEY
  delete process.env.DEEPSEEK_API_KEY
  try {
    const changes = buildSiteChanges([makeCommit({})], "2026-10-01T00:00:00+03:00", "2026-10-08T00:00:00+03:00")
    assert.equal(await summarizeSiteChanges(changes), null)
  } finally {
    if (prevAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = prevAnthropic
    if (prevDeepseek !== undefined) process.env.DEEPSEEK_API_KEY = prevDeepseek
  }
})
