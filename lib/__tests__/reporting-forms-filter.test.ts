import test from "node:test"
import assert from "node:assert/strict"
import { classifyMaintenance, classifyServiceKind, isContactOnly, isJobSeeker, isTestSubmission } from "../reporting/forms"
import type { FormSubmission } from "../form-submissions"

function makeSubmission(over: Partial<FormSubmission>): FormSubmission {
  return {
    id: 1, form: "contact", locale: "et", name: "", email: "", phone: "", company: "",
    message: "", region: "", workload: "", workTime: "", attachmentName: "",
    attachmentUrl: "", fee: "", profit: "", notes: "", isSpam: false, pageUrl: "",
    gclid: "", source: "", analyticsConsent: "", adsConsent: "", consentRecordedAt: "", consentVersion: "",
    channel: "form", serviceKind: "", salesStatus: "",
    leadQuality: "", areaSize: "", wonAt: "", createdAt: "2026-09-25T00:00:00.000Z",
    ...over,
  }
}

/* ---------- isTestSubmission (mõõtmistestid ei ole müügipäringud) ---------- */

test("isTestSubmission: sõnaselged mõõtmistestid filtreeritakse", () => {
  assert.equal(
    isTestSubmission(makeSubmission({ message: "Mõõtmise test, palun mitte müügipäringuna töödelda" })),
    true,
  )
  assert.equal(
    isTestSubmission(makeSubmission({ message: "Tere! See on mõõtmise testimine — palun mitte käsitleda hinnapäringuna." })),
    true,
  )
})

test("isTestSubmission: päris äripäringut ei filtreerita pelga gtm_debug URL-i tõttu", () => {
  assert.equal(
    isTestSubmission(makeSubmission({
      company: "Karnaluks OÜ",
      message: "Soovime 1300 m² kaubanduspinnale regulaarset koristust 3x nädalas. Palun hinnapakkumine.",
      pageUrl: "https://spsgrupp.ee/koristusteenus/?gtm_debug=measurement-check",
    })),
    false,
  )
})

/* ---------- isJobSeeker (kliendi palve 02.10.2026: tööotsingud arvestusest välja) ---------- */

test("isJobSeeker: tööportaali viide (tootukassa.ee) + pelk ametinimetus -> tööotsing", () => {
  assert.equal(
    isJobSeeker(makeSubmission({ message: "Housekeeping", source: "referral:tootukassa.ee" })),
    true,
  )
})

test("isJobSeeker: pelk ametinimetus sõnumis on üksi tööotsing", () => {
  assert.equal(isJobSeeker(makeSubmission({ message: "Housekeeping", source: "organic:google" })), true)
  assert.equal(isJobSeeker(makeSubmission({ message: "Koristaja", source: "" })), true)
  assert.equal(isJobSeeker(makeSubmission({ message: "Уборщица", source: "" })), true)
})

test("isJobSeeker: selge tööotsingu fraas", () => {
  assert.equal(
    isJobSeeker(makeSubmission({ message: "Tere, otsin tööd koristajana Tallinnas. Kas Teil on vabu töökohti?" })),
    true,
  )
})

test("isJobSeeker: career-vormi rida EI filtreeru (see on seaduslik tööavaldus)", () => {
  assert.equal(
    isJobSeeker(makeSubmission({ form: "career", message: "Otsin tööd koristajana", source: "referral:tootukassa.ee" })),
    false,
  )
})

test("isJobSeeker: tavaline äripäring ei filtreeru", () => {
  assert.equal(
    isJobSeeker(makeSubmission({
      company: "Karnaluks OÜ",
      message: "Otsime koristusfirmat 1300 m² kaubanduspinnale, 3x nädalas.",
      source: "organic:google",
    })),
    false,
  )
})

test("isJobSeeker: cv.ee viide on tööotsing ka pikema sõnumiga", () => {
  assert.equal(
    isJobSeeker(makeSubmission({ message: "Sooviksin Teie ettevõttes tööd saada.", source: "referral:cv.ee" })),
    true,
  )
})

/* 26.10.2026: #67 Ridoy Ahmed — ametlik kaaskiri ("Application for the Position
 * of…", "Hiring Manager") kontaktivormis jäi liigitamata ja läks hinnapäringuteks. */
test("isJobSeeker: ametlik kaaskiri kontaktivormis on tööotsing", () => {
  assert.equal(
    isJobSeeker(makeSubmission({
      message:
        "RIDOY AHMED\nEmail: redoyahmed4050@gmail.com\nTo: Hiring Manager\nCompany Name: sps group\nSubject: Application for the Position of Cleaner\n\nI am writing to apply for the cleaner position...",
      source: "direct",
    })),
    true,
  )
  assert.equal(
    isJobSeeker(makeSubmission({
      message: "I am interested in a Cleaner / Housekeeping position with your company. I have 2-3 years of experience.",
      source: "",
    })),
    true,
  )
})

/* ---------- classifyMaintenance (karmistatud 02.10.2026: ühekordsed ei ole "tõenäoliselt regulaarne") ---------- */

test("classifyMaintenance: ühekordne tänavakivide pesu korteriühistule -> no (Siili 13 juhtum)", () => {
  assert.equal(
    classifyMaintenance(
      "Siili 13 kü",
      "Soovime küsida hinnapakkumist korteriühistu territooriumil asuvate asfalt- ja tänavakivipindade professionaalseks puhastamiseks. Pindadele on tekkinud sammal ja mustus.",
    ),
    "no",
  )
})

test("classifyMaintenance: selge korduvuse viide -> yes (ka väikese objekti korral)", () => {
  assert.equal(
    classifyMaintenance(
      "OÜ STFF Stafferty",
      "Alates uuest aastast kolime uude kontoriruumi ning sooviksime saada hinnapakkumist regulaarsele koristusteenusele. Kontori pindala on ligikaudu 50 m² ning sooviksime koristust 2x nädalas.",
    ),
    "yes",
  )
})

test("classifyMaintenance: korduvus võidab ühekordse signaali (akende pesu 1x kuus)", () => {
  assert.equal(
    classifyMaintenance("Büroo OÜ", "Soovime pakkumist akende pesule 1x kuus, lepinguliselt."),
    "yes",
  )
})

test("classifyMaintenance: äripind ilma ühekordse märgita on endiselt likely", () => {
  assert.equal(
    classifyMaintenance("Kauplus X OÜ", "Soovime hinnapakkumist kaupluse koristusele, pind 400 m²."),
    "likely",
  )
})

test("classifyMaintenance: fassaadipesu on ühekordne, fassaadi hooldus lepinguliselt on yes", () => {
  assert.equal(classifyMaintenance("KÜ Aia 5", "Soovime fassaadi survepesu pakkumist."), "no")
  assert.equal(classifyMaintenance("KÜ Aia 5", "Soovime fassaadiklaaside pesu regulaarselt, kord kvartalis."), "yes")
})

/* ---------- classifyServiceKind (kliendi palve 23.10.2026: siseruumide hoolduskoristus vs välikoristus eraldi) ---------- */

test("classifyServiceKind: Kiwa-tüüpi välikoristuse päring -> outdoor", () => {
  const kiwa =
    "Soovime hinnapakkumist kõnnitee, hoovi, sissepääsuvärava ja -ala välikoristuse kohta. Siseruume ei ole vaja koristada. " +
    "Oleme huvitatud välikoristusest suveperioodil 2x nädalas ja talve perioodil 3 kuni 5x nädalas. " +
    "Lisaks muruala niitmine vastavalt vajadusele ning lehtede koristamine."
  assert.equal(classifyServiceKind(kiwa), "outdoor")
})

test("classifyServiceKind: kontori regulaarne koristus -> indoor", () => {
  assert.equal(
    classifyServiceKind("Tere! Otsime kontorile Tallinna kesklinnas korralist koristust, umbes 180 m2, kaks korda nädalas."),
    "indoor",
  )
})

test("classifyServiceKind: lumekoristus/libedusetõrje on välikoristus", () => {
  assert.equal(classifyServiceKind("Soovime parkla lumekoristust ja libedusetõrjet kogu talveks, lepinguliselt."), "outdoor")
})

test("classifyServiceKind: kumbki signaal puudub -> null (aggregaadis indoor)", () => {
  assert.equal(classifyServiceKind("Palun hinnapakkumist."), null)
})

/* ---------- isContactOnly (28.12.2026: ainult kontaktandmetega päringud) ---------- */

test("isContactOnly: ainult WhatsAppi/MAX-i kontaktandmed ilma teenuse kirjelduseta", () => {
  assert.equal(
    isContactOnly(makeSubmission({ message: "If you can＇t reach me by phone, message me on MAX or WhatsApp +79156095894" })),
    true,
  )
  assert.equal(
    isContactOnly(makeSubmission({ message: "Hello, if I don＇t answer your call please message me on MAX or WhatsApp +79009695737" })),
    true,
  )
})

test("isContactOnly: teenuse kirjeldusega päring ei ole contactOnly", () => {
  assert.equal(
    isContactOnly(makeSubmission({ message: "Soovime kontorile regulaarset koristust, helistage +37255555555" })),
    false,
  )
  assert.equal(
    isContactOnly(makeSubmission({ message: "Tere, soovin akende pesu. Kontakt: info@example.com" })),
    false,
  )
})

test("isContactOnly: suitsuhaisu päring ei ole contactOnly", () => {
  assert.equal(
    isContactOnly(makeSubmission({
      message: "Ahju küttes jäi siiber kinni ja terve ahjuga ühendatud ala suitsuhaisuga koos, mitu päeva tuulutatud ja osonaatoriga proovitud aga suitsuhais on endiselt olemas",
    })),
    false,
  )
})

test("isContactOnly: career-vormi rida ei ole contactOnly", () => {
  assert.equal(isContactOnly(makeSubmission({ form: "career", message: "WhatsApp +37255555555" })), false)
})
