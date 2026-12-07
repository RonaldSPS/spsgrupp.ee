/**
 * GBP postitus brauseri-automaatikaga (GBP API projektil on 429-kvoot —
 * seetõttu käib haldus püsiva Chrome'i profiiliga, vt AGENTS.md).
 *
 *   npx tsx scripts/gbp-post.ts --check              # ainult olek + screenshot
 *   npx tsx scripts/gbp-post.ts --publish            # avaldab kalendri JÄRGMISE nädala postituse
 *   npx tsx scripts/gbp-post.ts --publish --week=2026-11-02
 *
 * Turvameetmed: enne avaldamist tehakse igast sammust screenshot tmp/gbp-*.png
 * ja kontrollitakse, et valitud asukoht on SPS Grupp (konto haldab ka võrsaid
 * profiile). Photo jääb vahele, kui kalendris pole faili rada (foto tuleb
 * kliendilt). --publish nõuab, et profiil oleks sisse logitud.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"

const PROFILE_DIR = path.join(process.cwd(), ".secrets", "gbp-profile")
const SHOTS = path.join(process.cwd(), "tmp")
const GBP_LOCATION_ID = "79940120818315771" // SPS Grupp (AGENTS.md)

const args = process.argv.slice(2)
const MODE = args.includes("--publish") ? "publish" : args.includes("--explore") ? "explore" : "check"
const weekArg = args.find((a) => a.startsWith("--week="))?.split("=")[1]

interface GbpCalendarWeek {
  weekStart: string
  theme: string
  post?: { text: string; ctaUrl?: string; photoIdea?: string }
}

function pickWeek(): GbpCalendarWeek {
  const cal = JSON.parse(readFileSync("data/gbp-calendar.json", "utf8"))
  const weeks: GbpCalendarWeek[] = cal.weeks
  if (weekArg) {
    const w = weeks.find((w) => w.weekStart === weekArg)
    if (!w) throw new Error(`Nädalat ${weekArg} pole kalendris`)
    return w
  }
  // Järgmine nädal (raporti loogika: reedeti postitatakse järgmise nädala oma)
  const now = new Date()
  const day = now.getDay() === 0 ? 7 : now.getDay()
  const nextMonday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + (8 - day)))
  const iso = nextMonday.toISOString().slice(0, 10)
  const w = weeks.find((w) => w.weekStart === iso)
  if (!w) throw new Error(`Järgmist nädalat (${iso}) pole kalendris`)
  return w
}

async function main() {
  const { chromium } = await import("playwright-core")
  mkdirSync(SHOTS, { recursive: true })
  if (!existsSync(PROFILE_DIR)) throw new Error(".secrets/gbp-profile puudub — käsitsi sisselogimine on tegemata")

  const week = pickWeek()
  console.log(`Režiim: ${MODE}; kalendrinädal ${week.weekStart} — „${week.theme}"`)

  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
    headless: false,
    viewport: { width: 1366, height: 900 },
    locale: "et-EE",
    args: ["--disable-blink-features=AutomationControlled"],
  })
  const page = ctx.pages()[0] ?? (await ctx.newPage())

  // Avame esmalt kontojõ armatuurlaua — sealt leiame SPS Grupi asukoha
  await page.goto("https://business.google.com/", {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  })
  await page.waitForTimeout(6000)
  await page.screenshot({ path: path.join(SHOTS, "gbp-01-opened.png"), fullPage: true })
  console.log("URL peale avamist:", page.url())

  if (/accounts\.google\.com|consent\.google\.com|signin/i.test(page.url())) {
    const consent = /consent\.google\.com/i.test(page.url())
    console.error(consent
      ? "GOOGLE'I NÕUSOLEKUEKRAAN — ava brauser käsitsi, tee nõusolekuvalik ja logi SPS-i kontoga sisse, seejärel jooksuta uuesti."
      : "PROFIIL POLE SISSE LOGITUD — ava brauser käsitsi, logi sisse, ja jooksuta uuesti.")
    await page.screenshot({ path: path.join(SHOTS, "gbp-login-needed.png") })
    await ctx.close()
    process.exit(2)
  }

  if (MODE === "check" || MODE === "explore") {
    // Ava SPS GRUPP OÜ rida (konto haldab ka võrseid profiile — vali täpse nimega)
    const row = page.getByText("SPS GRUPP", { exact: false }).first()
    await row.waitFor({ timeout: 20000 })
    await row.click()
    await page.waitForTimeout(6000)
    await page.screenshot({ path: path.join(SHOTS, "gbp-02-business.png"), fullPage: true })
    // Ava „Postitused" vaade
    const postsBtn = page.getByRole("button", { name: /^Postitused$/ }).first()
    if (await postsBtn.isVisible().catch(() => false)) {
      await postsBtn.click()
      await page.waitForTimeout(5000)
      await page.screenshot({ path: path.join(SHOTS, "gbp-03-posts.png"), fullPage: false })
      console.log("Postituste vaade avatud.")
    } else {
      console.log('„Postitused" nuppu ei leitud — vaata gbp-02-business.png')
    }
    console.log("CHECK OK — SPS avatud. URL:", page.url())
    await ctx.close()
    return
  }

  /* ---------- publish ---------- */
  const post = week.post
  if (!post?.text) throw new Error("Sellel nädalal pole kalendris postitusteksti")

  // Ava SPS GRUPP OÜ (konto haldab ka võrseid profiile — vali täpse nimega)
  const row = page.getByText("SPS GRUPP", { exact: false }).first()
  await row.waitFor({ timeout: 20000 })
  await row.click()
  await page.waitForTimeout(6000)

  // „Postitused" → uuenduste paneel on iframe (/local/business/<id>/promote/updates)
  const postsBtn = page.getByRole("button", { name: /^Postitused$/ }).first()
  await postsBtn.waitFor({ timeout: 20000 })
  await postsBtn.click()
  await page.waitForTimeout(6000)
  await page.screenshot({ path: path.join(SHOTS, "gbp-03-posts.png"), fullPage: false })

  const bizFrame = page.frames().find((f) => f.url().includes(`/local/business/${GBP_LOCATION_ID}/`))
  if (!bizFrame) {
    console.error("TURVAPEATUS: SPS äri-freimi ei leitud — EI avalda. Freimid:", page.frames().map((f) => f.url().slice(0, 100)))
    await ctx.close()
    process.exit(4)
  }

  const createBtn = bizFrame.getByRole("button", { name: /lisa postitus/i }).first()
  await createBtn.waitFor({ timeout: 20000 })
  await createBtn.click()
  await page.waitForTimeout(4000)
  await page.screenshot({ path: path.join(SHOTS, "gbp-04-dialog.png") })

  // Tekstiväli (uuenduse dialoogis on textarea — samuti freimi sees)
  const textbox = bizFrame.locator("textarea").first()
  await textbox.waitFor({ timeout: 15000 })
  await textbox.fill(post.text)
  await page.waitForTimeout(800)

  // CTA-nupp lingiga („+ Nupp" → rippmenüü „Lisateave" + link).
  // Google'i valik on role=menuitem; tavalise tekstilokatsiooni klõps jääb
  // menüü <li> elemendi alla ja CTA jääb märkamatult lisamata.
  if (post.ctaUrl) {
    const addBtn = bizFrame.getByText(/^\+?\s*Nupp$/i).first()
    await addBtn.waitFor({ timeout: 10000 })
    await addBtn.click()
    await page.waitForTimeout(1000)
    await bizFrame.getByText("Puudub", { exact: true }).first().click()
    await bizFrame.getByRole("menuitem", { name: "Lisateave", exact: true }).click()
    const linkField = bizFrame.locator('input[type="url"]').first()
    await linkField.waitFor({ timeout: 10000 })
    await linkField.fill(post.ctaUrl)
    if (await linkField.inputValue() !== post.ctaUrl) throw new Error("CTA lingi täitmine ebaõnnestus")
  }
  await page.screenshot({ path: path.join(SHOTS, "gbp-05-filled.png") })

  // Turvakontroll: tekst ja CTA peavad päriselt väljadel olema.
  const fieldValue = await textbox.inputValue().catch(() => "")
  const ctaValue = post.ctaUrl
    ? await bizFrame.locator('input[type="url"]').first().inputValue().catch(() => "")
    : post.ctaUrl
  if (!fieldValue.includes(post.text.slice(0, 40)) || (post.ctaUrl && ctaValue !== post.ctaUrl)) {
    console.error("TURVAPEATUS: tekst või CTA link ei ole korrektselt täidetud — EI avalda. Vaata tmp/gbp-05-filled.png")
    await ctx.close()
    process.exit(3)
  }

  console.log("Tekst + CTA täidetud (verifitseeritud). Avaldan 15 s pärast — katkesta Ctrl+C, kui midagi on vale.")
  await page.waitForTimeout(15000)

  const publishBtn = bizFrame.getByRole("button", { name: /^postitus$/i }).first()
  await publishBtn.waitFor({ timeout: 15000 })
  await publishBtn.click()
  await page.waitForTimeout(8000)

  // Google pakub postitust ka teistele kontoprofiilidele. Seda EI tohi teha:
  // sulge kopeerimisdialoog alati „Jäta vahele" kaudu, valimata ühtegi profiili.
  const copyDialog = bizFrame.getByText("Postituse kopeerimine", { exact: true })
  if (await copyDialog.isVisible().catch(() => false)) {
    await bizFrame.getByRole("button", { name: "Jäta vahele", exact: true }).click()
    await page.waitForTimeout(3000)
  }
  await page.screenshot({ path: path.join(SHOTS, "gbp-06-published.png") })
  console.log("AVALDATUD (kontrolli tmp/gbp-06-published.png). URL:", page.url())
  await ctx.close()
}

main().catch((e) => {
  console.error("GBP postituse viga:", e instanceof Error ? e.message : e)
  process.exit(1)
})
