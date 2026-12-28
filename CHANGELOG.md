# Changelog — SPS Grupp veebileht ja nädalaraport

See fail on kestev ajalugu kõigile järgmistele vestlustele ja agentidele: mida on tehtud, miks, milliseid faile muudetud ja millised testid jooksutatud.

**Reeglid iga järgmise vestluse jaoks**

1. Loe enne tööd viimased kirjed sellest failist ja `AGENTS.md`-st.
2. Pärast tööd lisa uus kirje **kõige uuema kirje ette** (kõige uuem üleval).
3. Kirje sisaldab: kuupäev, kasutaja palve lühidalt, tehtud muudatused failiteede kaupa, jooksutatud testid ja nende tulemus, lahtised punktid / mida EI tehtud.
4. Ära kustuta vanu kirjeid — parandused ja tagasivõtmised kirjelda uue kirje sees.

---

## 2026-12-28 (3) — Asukohapõhine mõõtmine Tallinnas ja Harjumaa tööstuspiirkondades + GBP teenuste nimekirja kontroll

**Kasutaja palve:** „Live-SERP (Google, et/ee, asukoht Metsakasti) — meil on vaja mõõta tulemusi Tallinnas ning Harjumaa tööstuspiirkondades. Selle arvuti asukoht pole hea mõõtepunkt. Kas saad ka selle ära teha? — Käsitsi jääb: GBP teenuste nimekiri".

### Asukohapõhine mõõtmine

**Proovitud ja miks see ei töötanud veebiotsingus:**
- Google'i `uule` parameeter (kanooniline kodeering `w+CAIQICI` + pikkuse täht `table[len]` + base64(location)) prooviti sisse logitud Chrome'i profiilis `.secrets/gbp-profile` — Google seda ei rakendanud: tulemused ja jaluses näidatud asukoht („Metsakasti, Harju maakond") jäid samaks.
- Värske mitte-sisse-logitud Playwright-kontekst (geolocation Tallinn) sai Google'ilt „ebaharilik liiklus" (captcha) lehe — kasutatav ei olnud.
- Veebiotsingu orgaanilised tulemused on Eestis riigi tasemel (`hl=et&gl=ee`) samad; asukohast sõltub eelkõige **kohalik „Kohad" plokk / Google Maps**, mida saab mõõta täpselt koordinaatide järgi.

**Lahendus (tehtud):** uus püsiv skript `scripts/geogrid-industrial-report.ts` + npm käsk `npm run report:geogrid:industrial`. See kasutab Places API (New) Text Search'it iga punkti täpsete koordinaatidega (1,5 km asukohabias, sama metoodika nagu iganädalases geo-grid'is `lib/reporting/geogrid.ts`), seega **tulemus ei sõltu selle arvuti asukohast**. Mõõdetakse 20 punktis: Kesklinn, Kristiine, Mustamäe (kontor), Haabersti, Pirita, Tabasalu, Ülemiste, Lasnamäe, Lasnamäe/Vao, Iru/Priisle, Muuga/Maardu, Maardu, Kopli, Põhja-Tallinn, Männiku, Saku, Saue, Jüri, Kiili, Peetri. Vaikimisi 4 märksõna (`GEOGRID_DEFAULT_KEYWORDS`), `--keyword="..."` vaba märksõna. Väljund sisaldab märksõna kaupa iga punkti kohta (koht top-20 / —), koondnäitajaid ja tüüpilisemaid konkurente; JSON salvestatakse `tmp/geogrid-industrial-<kuupäev>.json` (tmp on gitignored).

**Mõõtmise tulemus (28.12.2026, 20 punkti, Places API):**

| märksõna | leitud | top-3 | top-10 | keskm. koht | tööstuspiirkondades (14 punkti) |
|---|---|---|---|---|---|
| koristusfirma | 20/20 | 0 | 14 | 9,2 | 14/14 |
| hoolduskoristus | 7/20 | 0 | 0 | 19,7 | 3/14 (Põhja-Tallinn 19, Kopli 18, Männiku 17) |
| koristusteenus | 6/20 | 0 | 0 | 19,8 | 4/14 (Põhja-Tallinn 20, Saue 19, Kopli 19, Männiku 18) |
| kontori koristus | **0/20** | 0 | 0 | 21,0 | 0/14 |

(Places API kohalikud tulemused kõiguvad veidi jooksude vahel: kaks järjestikust jooksu 28.12 andsid hoolduskoristusele 6–7/20 ja koristusfirmale top-10 13–14. Tabelis on teine, salvestatud jooks `tmp/geogrid-industrial-2026-12-28.json`.)

- `hoolduskoristus` leiti ainult Kesklinn (20), Kristiine (14), Mustamäe (13), Haabersti (19), Põhja-Tallinn (19), Kopli (18), Männiku (17) — **Ülemistes, Lasnamäel, Lasnamäe/Vaol, Iru/Priisles, Muugas/Maardus, Maardus, Sakus, Saues, Jüris, Kiilis ja Peetris ei kordagi**.
- `kontori koristus` 0/20 kõikjal; top-3 hõivavad Kontori Koristus Tallinnas (20× #1) ja Kontori koristusteenused (10× #1), lisaks Clean Works OÜ, Lux Puhastus OÜ, Koristus24 OÜ, Eliitserv Koristusteenus.
- `hoolduskoristus` top-3 kõikjal: KoristusGuru, Pedant Puhastusteenus | Kodukoristus, Kodukoristus, Lavida clean, Eliitserv Koristusteenus, Lux Puhastus OÜ, Koristus24 OÜ.
- `koristusteenus` top-3 kõikjal: Eliitserv Koristusteenus (20× #1), Koristus24 OÜ, KoristusGuru, Kodukoristus, Pedant Puhastusteenus | Kodukoristus, WiseClean | Kodukoristus Tallinnas, Lux Puhastus OÜ jt.
- **Järeldus:** SPS-i kohalik nähtavus põhineb peaaegu ainult „koristusfirma" / brändi-tüüpi otsingul; teenuse-spetsiifilised päringud (`hoolduskoristus`, `kontori koristus`, `koristusteenus`) on Tallinnas ja eriti tööstuspiirkondades praktiliselt nähtamatud. Prioriteet on GBP teenuste/postituste/arvustuste ja kohalike allikate tugevdamine (vt ka punkti 2 auditit).
- Mõõtmine salvestatud: `tmp/geogrid-industrial-2026-12-28.json`.

### GBP teenuste nimekiri — kontrollitud, juba olemas

GBP redigeerimisdialoog avatakse „Teenuste muutmine" nupust; teenuste loend tuleb iframe'ist `https://www.google.com/local/business/79940120818315771/editprofile/services?...`. Seis 28.12.2026: **kategooria „Puhastusteenindus" (peamine) all on juba 18 teenust/alamkategooriat**:
- Kontorite ja töökohtade puhastus
- Kaubanduspindade koristus
- Akende pesuteenus
- Vaipade puhastusteenused
- Desinfitseerimisteenus
- Põrandate hooldus
- Igapäevane hoolduskoristus
- Ehitusjärgne koristusteenus
- Tootmishoonete koristus
- Survepesu teenused
- Tervishoiuasutuste puhastusteenused
- Haridusasutuste puhastusteenused
- Hotellide ja majutusasutuste puhastusteenused
- Toitlustusettevõtete puhastusteenus
- Eskalaatorite süvapuhastus
- Suitsu- ja tulekahjustuste puhastus
- Puhastusteenused (kirjelduses ka suurpuhastus)
- Kontori koristus (ainult nimi, ilma kirjelduseta)
- Lisaks kategooriad: Majahoidja teenus, Lumetõrjeteenus, Vaipade puhastus, Aknapesuteenus, Grafiti puhastamine, Survepesu, Puhastustoodete tarnija.

**Järeldus:** teenuste nimekiri EI ole puudu — see oli eelmises kirjes ekslik „käsitsi jääb" hinnang, sest GBP API andis kvoodi tõttu 429 ega näidanud teenuseid. Ainus soovituslik käsitsi täiendus on lisada eraldi teenusena **„Suurpuhastus"** (praegu mainitud ainult „Puhastusteenused" kirjelduses) ja täiendada „Kontori koristus" kirjeldust. Muudatusi live-GBP-s ei tehtud (automaatne teenuste lisamise dialoog ei olnud usaldusväärselt automatiseeritav; teenuste loend on juba põhjalik).

### Jooksutatud testid

- `npx tsc --noEmit` → vigadeta.
- `npm test` → **235 pass, 0 fail** (muudatused ei puudutanud testitud mooduleid; uus skript on CLI).

### Muudetud/loodud failid

- `scripts/geogrid-industrial-report.ts` (uus skript: Tallinn + Harjumaa tööstuspiirkonnad, 20 punkti, Places API)
- `package.json` (uus npm-käsk `report:geogrid:industrial`)
- `AGENTS.md` (käsu kirjeldus)
- `CHANGELOG.md` (see kirje)
- Ajutised skriptid `.tmp-*` kustutati; `tmp/geogrid-industrial-2026-12-28.json` on mõõtmise tõend (gitignored).

---

**Kasutaja palve:** „Tee punktid 1-4. Vaata, 4 punkti osas, mida annaks ära teha" (viide eelmise kirje ülevaatuse soovitustele 1–4).

### Punkt 1 — „0 klikki hea positsiooni juures" diagnoos (GSC + live SERP)

**Järeldus: probleem on kolmeosaline ja suuresti ei ole see title'ide puudujääk.**

1. **Ühe päeva anomaalia 23.12.2026:** saidi päevased näitamised 17.–22.12 olid 349–680, aga 23.12 oli **1164 näitamist ja ainult 2 klikki** (0,17 % CTR). Sama päev andis nt „kontori koristus" 224 näitamist (ülejäänud päevadel ~4–9), „hoolduskoristus" 272, „koristusteenus" 109, „suurpuhastus" 174, „koristusteenused" 44. 990/1164 olid desktop. Tegu on ootamatu hüppega kõigis päringutes korraga; vajab käsitsi kontrolli (rank-tracker / automatiseeritud liiklus / Google'i andmeanomaalia). Sama muster esines 90 päeva lõikes ka varem (nt 21.10 suurpuhastus 217 näitamist nädalas). **Kuna see päev on ~29 % nädala näitamistest, moonutas see nädala CTR-i ja keskmist positsiooni.**
2. **Brändifikatsioon:** 90 päeval (25.09–23.12) tulid peaaegu kõik klikid brändipäringutest: „sps grupp" 172, „sps grupp oü" 98, „sps" 61, „sps group" 13. Viimase 28 päeva 112 klikist olid brändiga ~93. Mittebrändi klikid: nt „lammutustööd" 6, „plaatimistööd" 6, „уборка ... таллинне" 3–6, „ehitusjärgne koristus" 4, „koristusfirma" 4, „suurpuhastus" 3, „katuse remont" 2.
3. **Live-SERP (kontrollitud 28.12.2026, Google, hl=et, gl=ee, asukoht Metsakasti):**
   - **„kontori koristus"**: SPS on orgaanikas **#2**, aga: 6 sponsitud tulemust (sh SPS ise → /koristusteenus/hoolduskoristus/), lokaalne „Kohad" plokk (SPS puudub), **AI ülevaade** (viitab Lavida Clean + veel 2), siis #1 CleanWise „… | alates 65 €" ja #2 SPS. Google **asendas SPS-i title'i H1-ga „Kontori koristus Tallinnas ja Harjumaal"** (hind/2026/24h kadus SERP-ist).
   - **„hoolduskoristus"**: SPS on orgaanikas #6 ja see on blogipostitus `/blog/mis-on-hoolduskoristus-ja-mida-see-ettevottele-tahendab/` (mitte teenuseleht). AI ülevaade kohal.
   - **„koristusteenus"**: SPS orgaanikas olemas, aga Google näitas vana title'i „Puhastusteenused Tallinnas" ja vana kirjeldust („vähemalt 1000 m²"), mida lehel enam ei ole — Google'i vahemälu/snippet on aegunud. AI ülevaade kohal.
   - **„suurpuhastus"**, **„ehitusprahi äravedu"**: SPS ei olnud top-8 orgaanikas; 90 päeva keskmine positsioon suurpuhastus 16,7 (nädalapositsioon 14,9) ja ehitusprahi äravedu 15,7 (nädalapositsioon 9,6).
4. **GSC URL Inspection API (11 URL-i):** kõik kontrollitud lehed on `PASS / Submitted and indexed / robots ALLOWED / fetch SUCCESSFUL`, kanoonilised õiged. Viimased crawl'id 22.–27.12.2026 (hoolduskoristus 22.12, kontori-koristus 27.12, blogi postitus 22.12). Indekseerimise riket EI ole.
5. **CLI: `scripts/tmp-gsc-*.ts` ajutised skriptid kustutati pärast kasutamist.**

### Punkt 1 koodimuudatus: raport märgib nüüd ühe päeva anomaalia

- `lib/reporting/types.ts`: uus `GscDaily { date, clicks, impressions, position }` ja `GscData.daily?: GscDaily[]` (valikuline — vanad snapshotid ühilduvad).
- `lib/reporting/gsc.ts`: `pullGsc` teeb lisaks päringu `dimensions: ["date"]` jooksva perioodi kohta (rowLimit 100) ja salvestab `daily` kasvavas kuupäevajärjekorras.
- `lib/reporting/insights.ts`: `gscInsights` lisab hoiatuse, kui:
  - päevi ≥ 5,
  - suurim päev on ≥ 2× päevane mediaan, ≥ 200 näitamist ja ≥ 20 % kogu nädala näitamistest,
  - suurima päeva CTR < 0,5 % ja nädala CTR sellest suurem.
  - Pealkiri: `Näitamiste hüpe 23.12 (1164 näitamist, 2 klikki) moonutab nädala CTR-i`; detailis mediaan, osakaal, ülejäänud päevade näitamised/klikid/CTR; tegevuses palutakse kontrollida GSC kuupäevade lõikes enne CTR-i/positsiooni järeldusi.
- `lib/reporting/insights.ts`: madala CTR-i insights lisab sihtlehe praeguse title'i; kui title sisaldab juba aastat/hinda/piirkonda, soovitab enne ümberkirjutust diagnoosida intent, seade/riik ja tegelik SERP.

### Punkt 2 — GBP / kohalik nähtavus

**Audit (read-only, püsiv Chrome'i profiil `.secrets/gbp-profile`; GBP API-l on kvoot 0 ja annab 429):**
- Profiil: **SPS GRUPP OÜ**, Mustamäe tee 46, 10621 Tallinn; telefon 662 3328; veebisait spsgrupp.ee; teeninduspiirkond Tallinn, Harju maakond, Kesklinna linnaosa; avatud E–R 09:00–18:00.
- Kategooriad (8): **Puhastusteenindus (PEAMINE)**, Majahoidja teenus, Lumetõrjeteenus, Vaipade puhastus, Aknapesuteenus, Grafiti puhastamine, Survepesu, Puhastustoodete tarnija. Kirjeldus sisaldab õigeid hindu (hoolduskoristus alates 1,20 €/m² kuus, akendepesu ja suurpuhastus alates 1 €/m²) ja ISO 9001/14001 mainimist.
- Sotsiaalmeedia (GBP-s): Instagram `https://www.instagram.com/spsgrupp.ee/`, Facebook `https://www.facebook.com/Puhastusteenused`.
- Hinnang: **4,1/5, 22 arvustust** (Infobel 4,1/23). Avatud kategooria andmetel olid viimased arvustused enamasti 5★; üks 1★ arvustus (Hille Vierland, 15.05.2025) ja mitmed tühjad hinnangud; avalikul arvustuste lehel ei olnud näha omaniku vastuseid.
- Postitused: enne 28.12 oli viimane postitus **27.11.2026** (lumekoristus). Kalendrinädalad 07.12, 14.12 ja 21.12 jäid avaldamata.
- **Tehtud:** avaldati kalendri nädala 2026-12-28 postitus „Uue aasta eelarve ja lepingud" (`npx tsx scripts/gbp-post.ts --publish --week=2026-12-28`) koos CTA-ga „Lisateave" → `https://spsgrupp.ee/koristusteenus/hoolduskoristus/`. Kontrolliti avalikust Google'i profiilist: postitus on üleval („Uus aasta, kava sama…" + „Lisateave"). `data/gbp-calendar.json` selle nädala `done` väli uuendati.
- **Ühtsuse parandused koodis:** GBP näitab E–R 09:00–18:00, aga saidi `LocalBusiness` skeem (`app/_shell/root-shell.tsx` ja `app/_pages/kontakt/page.tsx`) ütles 09:00–17:00 → viidud 18:00-ks. Lisatud Instagram `sameAs`-i mõlemasse skeemi (varem olid ainult Facebook, LinkedIn, Wikidata).
- **Ei saanud programmaatiliselt muuta:** GBP teenuseid (eraldi teenuste nimekiri) ega kategooriaid — API kvoot 0, brauseri redigeerimisdialoogis olid kategooriad ja kirjeldus juba korras, kuid teenuste sektsiooni automaatne muutmine oli ebausaldusväärne. Vajavad käsitsi tegemist: arvustustele vastamine (eriti 1★). **NB: kirje 2026-12-28 (3) korrigeerib: teenuste nimekiri on tegelikult juba olemas (18 kirjet); eraldi puudub ainult „Suurpuhastus".**

### Punkt 3 — maandumislehed, title'id ja siselingid

- `app/_pages/koristusteenus/kontori-koristus/layout.tsx` + `lib/metadata-registry.ts`: title → `Kontori koristus Tallinnas ja Harjumaal – alates 1,20 €/m²`
- `app/_pages/koristusteenus/hoolduskoristus/layout.tsx` + `lib/metadata-registry.ts`: title → `Hoolduskoristus Tallinnas ja Harjumaal – alates 1,20 €/m²`
- `app/_pages/puhastusteenused/suurpuhastus/layout.tsx` + `lib/metadata-registry.ts`: title → `Suurpuhastus Tallinnas ja Harjumaal – alates 1 €/m²`
- `app/_pages/ehitusprahi-aravedu/layout.tsx` + `lib/metadata-registry.ts`: title → `Ehitusprahi äravedu Tallinnas ja Harjumaal – kiire pakkumine`
  - Põhjus: Google asendas senise 84–85 märgilise title'i („… 2026 — alates 1,20 €/m², tasuta hindamine 24h | SPS Grupp") H1-ga ja hind kadus SERP-ist. Uued title'id järgivad H1-i ja sisaldavad hinda, ilma aastata ja „24h" pakkumiseta. **Tulemust tuleb jälgida GSC-s 2–4 nädala pärast** (title'i muutus ei pruugi Google'il kohe rakenduda).
- `lib/pages/definitions/hoolduskoristus.ts` (ET/EN/RU):
  - +2 FAQ-küsimust: „Kui palju maksab hoolduskoristus näiteks 500 m² kontorile?" (200 m² ≈ 240 €/kuus, 500 m² ≈ 600 €/kuus, 1000 m² ≈ 1200 €/kuus, alates 1,20 €/m²) ja „Kas hoolduskoristus hõlmab ka välikoristust?" (hoolduskoristus = siseruumid; territooriumi/parkla/hoovi koristus eraldi välikoristusena).
  - Parandatud kirjaviiga „molemale" → „mõlemale".
- `wordpress_migration/prepared/posts/post-9003.json` + regenerated `app/(et)/blog/posts.generated.ts`:
  - pärast esimest lõiku lisatud nähtav CTA: „Otsid hoolduskoristuse pakkumist? Vaata hoolduskoristuse teenust, hinda ja sagedust või küsi tasuta objekti ülevaatust." (lingid `/koristusteenus/hoolduskoristus/` ja `/kontakt/#pakkumine`).
  - parandatud kirjaviiga „Lepingueline" → „Lepinguline".
  - kontrollitud: `posts.generated.ts` 521 rida enne ja pärast, muutus ainult post-9003 `contentHtml` rida.
  - **Live-overlay märkus (28.12.2026, hiljem):** live blogi loeb `blog_edits` tabelist DB contentHtml override'i (10.11.2026 kirje), mis kirjutas prepared JSON-i üle ja jättis CTA esialgu live'is näitamata. CTA lisati ka Supabase `blog_edits` rea 9003 `content_html`-i (4676 → 4902 märki) ja ISR-i järel kinnitati live lehel. Prepared JSON ja DB on nüüd selle postituse osas kooskõlas (DB kirje on muus osas admini versioon).
- `app/(et)/blog/page.tsx`: blogi avalehele juurutatud lühike lingirea „Otsid kohe teenust? Vaata hoolduskoristust, kontori koristust või kõiki puhastusteenuseid." (GSC-s oli `/blog/` maandujaks „hoolduskoristus", „koristusteenused", „koristusteenused tallinnas" päringutele).

### Punkt 4 — ET AI-nähtavus

- `scripts/generate-llms-txt.ts`:
  - Uus sektsioon **„Korduma kippuvad küsimused"** (EN: Frequently asked questions, RU: Часто задаваемые вопросы), mis genereeritakse kuue fookussvaba teenuselehe FAQ-dest: `/koristusteenus/hoolduskoristus` (11 küsimust, sh uued), `/puhastusteenused/suurpuhastus`, `/puhastusteenused`, `/koristusteenus/valikoristus/akende-pesu`, `/koristusteenus/valikoristus/lumekoristus`, `/ehitusprahi-aravedu`. Iga plokk algab teenuse nime ja kanoonilise URL-iga, iga rida `- **Küsimus?** Vastus`. Kokku 48 KKV-d keele kohta.
  - Faktsisse lisatud ET/EN/RU tutvustusse peamised teenusenimetused (regulaarne hoolduskoristus, kontori koristus, kaubandus- ja tootmishoonete koristus, suurpuhastus) — AI vastustes esinevate täpsete terminite katmiseks.
  - Regenerteeritud: `public/llms.txt` (22,7 kB), `public/llms-en.txt` (23,4 kB), `public/llms-ru.txt` (22,8 kB).
- `app/_shell/root-shell.tsx` `ORGANIZATION_SCHEMA`:
  - `knowsAbout` laiendatud: „Hoolduskoristus", „Kontori koristus", „Kaubanduspindade koristus", „Tootmishoonete koristus", „Suurpuhastus", „Akende pesu", „Ehitusjärgne koristus", „Puhastusteenused", „Välikoristus", „Remonditeenused".
  - Lisatud `hasOfferCatalog` (`OfferCatalog` + 9 `Offer`/`Service` kirjet koos kanooniliste URL-idega ja `provider: #organization`) — masinloetav teenusekataloog AI mudelitele ja Google'ile.
- **Wikidata Q142123264 kontrollitud (API):** ET/EN/RU sildid, kirjeldused ja aliased on olemas, ET label „SPS Grupp OÜ", ET kirjeldus „Eesti koristus- ja puhastusteenuste ettevõte", veebileht, registrikood, töötajate arv jne. Sitelinks puudub (normaalne). **Muudatusi ei tehtud — ei olnud vaja.**
- **Soovitus edasiseks (ei tehtud):** kui ET FAQ päriselt AI vastustesse taha jõuda, tuleb lisaks tehnilistele signaalidele anda Google'ile/AI-le aega uuesti indekseerida ja jälgida, kas ET mainimised liiguvad; võimalik edasine samm on ka teiste autoriteetsete ET-allikate (artiklid, kataloogid) mainimised, mida me ise ei kontrolli.

### Jooksutatud testid

- `npx tsc --noEmit` → vigadeta.
- `npx eslint` muudetud failidele → 0 viga/hoiatust.
- `npm test` → **235 pass, 0 fail** (2 uut testi: `lib/__tests__/reporting-insights-seo.test.ts` — „ühe päeva näitamiste hüpe" hoiatab ja ühtlane nädal ei hoiatada), i18n validation passed.

### Lahtised punktid / edasine

- GBP teenuste nimekirja (eraldi teenused) lisamine käsitsi (API kvoot 0) + vastamine 1★ arvustusele ja tühjadele hinnangutele; GBP posts 07.12/14.12/21.12 jäid ajalooliselt tegemata (pühade postitusi tagantjärele ei lisatud).
- Title'i muutust mõõta GSC-s 2–4 nädala pärast; kui Google jätkab H1-i kasutamist või CTR ei parane, järgmine samm on SERP-i/intentsi põhjalikum analüüs, mitte veel üks title'i ümberkirjutus.
- Blogi postituse 9003 ja teenuselehe vahelise kannibaliseerimise kohta edasised sammud: jälgida carrier'i GSC-s pärast 28.12 muudatusi.
- `data/git-history.json` oli endiselt 07.12.2026 seisuga (lokaalselt pole git PATH-is, mistõttu prebuild ei värskenda); Verceli build regenereerib selle deploy'l.

---

## 2026-12-28 — Nädalaraporti (17.12–23.12.2026) ülevaatus + raporti täiendused

**Kasutaja palve:** „Vaata üle viimane Nädalaraport 17.12.2026 – 23.12.2026. Tee ettepanekud täiendusteks. Ära puuduta Adsi" → seejärel „Tee täiendused ära… Meil on vaja tulemusi parandada, mida selles osas teeksid? Loo changelog…".

**Ülevaatuse alus:** raport id 24 (`weekly_reports` tabel, Supabase), weekStart `2026-12-17`, weekEnd `2026-12-23`, genereeritud `2026-12-25T06:02:42.343Z`. Kõik narratiivi numbrid kontrolliti snapshot'iga ja kattusid.

### Olulisemad leiud raportist (kontekstiks)

- GSC: 42 klikki / 4022 näitamist, CTR 1,04 % (eelmine 2,16 %), keskmine positsioon 12,7 (eelmine 16,6). Mittebränd 3 klikki / 3243 näitamist. Bränd 19/55, GSC-st reastamata 20/724.
- 3 kontaktpäringut (eelmine 7), neist 0 regulaarse hoolduskoristuse kohta. 2 kirja on ainult kontaktandmed (MAX/WhatsApp number), 1 suitsuhaisu päring.
- Geo-grid (27 punkti): `koristusfirma` 27/27, `koristusteenus` 4/27, `hoolduskoristus` 3/27 (eelmine 1/27), **`kontori koristus` 0/27** (ka eelmine nädal 0/27). Narratiiv ega insaitid ei maininud geo-gridi üldse.
- AI-nähtavus: ainult OpenAI (Perplexity/Gemini võtmed puudusid); mainitud 4/12 — **ET 0/7**, EN 2/3, RU 2/2. Digestis oli ainult `provider/mentioned/asked`, keelejaotust ja mõõtmata teenuseid ei olnud.
- `changes.commits = 0`, aga `data/git-history.json` viimane kirje on 07.12.2026 — 0 ei tõenda, et muudatusi ei tehtud.
- `pageViews` top-lehed: `/` 163, EN suitsu-/tulekahjustuste leht 41, `/tule-meile-toole/` 23, `/kontakt/` 20, `/koristusteenus/hoolduskoristus/` 17.
- `offlineConversions.status = "missing"` (Adsiga seotud — ei puudutatud).

### Tehtud muudatused

**A. Geo-grid leiud + digest (raport ei jätnud kaardiandmeid enam narratiivist välja)**

- `lib/reporting/insights.ts`
  - Uus `geogridInsights(geogrid, out)`: iga märksõna katvus (`summary.found / points.length`).
    - katvus 0 → `warning`: „Kaardi nähtavus puudub: „X" pole üheski mõõtepunktis top-20 seas (0/27)".
    - 0 < katvus < 25 % → `opportunity`: „Kaardi nähtavus nõrk: „X" leitud 3/27 mõõtepunktis (11 %)".
    - paranemine (`deltaTop10 ≥ 3` või `deltaAvgRank ≤ -2`) → `positive`: „Kaardi nähtavus paranes: „X" (keskmine koht …)".
    - Detailis on alati hoiatus, et geo-grid (Google Maps / äriprofiil) EI pea kattuma GSC orgaanilise otsinguga.
  - `buildInsights` kutsub `geogridInsights` enne Ads'i/forms'i insaite.
- `lib/reporting/llm.ts`
  - Digest sai `geogrid` välja: iga märksõna `keyword, found, total, avgRank, top3, top10, deltaAvgRank?, deltaTop10?`.
  - SYSTEM_PROMPT sai reegli, kuidas geo-gridi tõlgendada ja millal see kokkuvõttes/prioriteetides nimetada.

**B. AI-nähtavuse keelejaotus ja mõõtmata teenused**

- `lib/reporting/ai-visibility.ts`
  - Uued ekspordid: `ALL_AI_PROVIDER_IDS`, tüüp `AiLocaleBreakdown`, funktsioon `summarizeProviderLocales(provider)` (ET/EN/RU mainimised/päringud; vigased `sps: null` ei lähe `asked` hulka).
- `lib/reporting/insights.ts`
  - Uus `aiVisibilityInsights(ai, out)`:
    - kui mõnes keeles on ≥ 2 päringut ja 0 mainimist → `warning` (nt „AI-nähtavus: SPS jääb mainimata openai ET 0/7 (kokku 4/12)"), detailis kogu keelejaotus + „Mõõtmata (API võti puudub): perplexity, gemini".
    - muidu kui mainimisi on → `positive`.
  - `buildInsights` kutsub selle enne Ads'i/forms'i insaite.
- `lib/reporting/llm.ts`
  - Digest `aiVisibility[]` sisaldab nüüd `provider, mentioned, asked, failed, byLocale[]`; uus `aiVisibilitySkippedProviders?: string[]`.
  - SYSTEM_PROMPT sai reegli keelelise lõhe ja puuduvate teenuste kohta.
- `lib/reporting/email-html.ts`
  - AI-nähtavuse sektsioon kuvab nüüd kohe pealkirja all rea „Keeleline jaotus: openai: ET 0/7, EN 2/3, RU 2/2. Mõõtmata (API võti puudub): perplexity, gemini." (nii HTML kui tekst).
  - Impordib `ALL_AI_PROVIDER_IDS` ja `summarizeProviderLocales`.

**C. „Ainult kontaktandmed" päringute eraldi märgistus**

- `lib/reporting/types.ts`
  - `FormsPeriod.contactOnly?: number` (valikuline — vanad snapshotid ühilduvad).
  - `LeadRow.contactOnly?: boolean`.
- `lib/reporting/forms.ts`
  - Uus `isContactOnly(row)`: kontaktivorm, sõnumis ON kontaktisignaal (`whatsapp/viber/telegram/sms/max`, e-post, URL, telefoninumber, „phone", „helista", „kirjuta", „message me", „call me", „contact me") ja EI OLE ühtegi teenuse-/objekti sõna (`SERVICE_TOPIC_SIGNAL`: koristus, puhastus, hooldus, aken/aknad, põrand, kontor, büroo, äripind, ruum, m², pakkumine, hind, tellimine, remont, ehitus, lumi, muru, parkla, hoov, fassaad, vaip, sanitaar/wc/tualett, korter, maja, pesu/pesemine, cleaning, уборка, чист…).
  - `toLead` lisab `contactOnly`.
  - `aggregate` loeb `contactOnly` nii jooksva kui eelmise perioodi kohta. **Oluline: `contact` arvu ei muudeta** — need on endiselt päris kontaktid, ainult eraldi märgistatud.
- `lib/reporting/insights.ts`
  - Kontaktpäringute insaiti detailis lisandub „Neist N on ainult kontaktandmete jätmised (ilma teenuse kirjelduseta) — ei ole hinnapäringud."
- `lib/reporting/llm.ts`
  - Digest `forms.contactOnly` + iga leadi `contactOnly`; SYSTEM_PROMPT palub `contactOnly > 0` korral seda kokkuvõttes selgelt öelda.
- `lib/reporting/email-html.ts`
  - „Nädala päringud" sektsioonis rida: „Kontaktpäringutest N on ainult kontaktandmete jätmised (ilma teenuse kirjelduseta) — ei ole hinnapäringud." (HTML + tekst).
- `app/spsadmn/raportid/[id]/page.tsx`
  - Admini päringute sektsioonis sama märge tabeli kohal ning leadi rea märgis „· ainult kontaktandmed".

**D. Git-ajaloo värskuse hoiatus („Lehekülje arendus")**

- `lib/reporting/types.ts`
  - `SiteChanges.historyGeneratedAt?: string`, `SiteChanges.stale?: boolean`.
- `lib/reporting/changes.ts`
  - `buildSiteChanges(commits, since, until, historyGeneratedAt?)` märgib `stale = historyGeneratedAt < since` (ISO-stringide võrdlus).
  - `collectSiteChanges` edastab `history.generatedAt`.
- `lib/reporting/llm.ts`
  - Digest `changes?: { commits, stale, historyGeneratedAt? }`; SYSTEM_PROMPT selgitab `stale` tähendust.
- `lib/reporting/email-html.ts`
  - `changesSection`: kui `commits === 0` ja `stale`, kuvatakse hoiatus: „Hoiatus: muudatuste andmeallikas on perioodi algusest vanem (viimati genereeritud dd.mm.yyyy) — 0 muudatust ei tõesta, et muudatusi siiski ei tehtud."
- `app/spsadmn/raportid/[id]/page.tsx`
  - Sama hoiatus admini „Lehekülje arendus" plokis.

**E. Testid**

- Uus `lib/__tests__/reporting-insights-geogrid-ai.test.ts` (lisatud ka `package.json` `test` skripti):
  - geo-grid 0/27 → warning; 3/27 → opportunity 11 %; 27/27 → ei anna hoiatust; paranemine → positive.
  - `summarizeProviderLocales` jaotus + vigaste ridade välistamine.
  - AI-nähtavus ET 0/2 → warning + mõõtmata teenused; kõik keeled mainitud → positive.
  - `buildDigest` sisaldab `geogrid`, `aiVisibility.byLocale`, `aiVisibilitySkippedProviders`, `changes.stale`, `pageViews.topPaths`.
  - forms `contactOnly` detail.
- `lib/__tests__/reporting-forms-filter.test.ts`: `isContactOnly` testid (2 päris WhatsApp/MAX kirja → true; teenust sisaldavad kirjad, suitsuhaisu kirje, career-vorm → false).
- `lib/__tests__/reporting-changes.test.ts`: `buildSiteChanges` aegunud vs värske `historyGeneratedAt`.

**Kontroll jooksva koodiga päris raporti peal:** `buildInsights(report24.snapshot)` andis 31 leidu (varem 26), sealhulgas:
- `warning` Kaardi nähtavus puudub: „kontori koristus" pole üheski mõõtepunktis top-20 seas (0/27)
- `warning` AI-nähtavus: SPS jääb mainimata openai ET 0/7 (kokku 4/12)
- `opportunity` Kaardi nähtavus nõrk: „hoolduskoristus" leitud 3/27 mõõtepunktis (11 %)
- `opportunity` Kaardi nähtavus nõrk: „koristusteenus" leitud 4/27 mõõtepunktis (15 %)
- `positive` Kaardi nähtavus paranes: „koristusfirma" (keskmine koht 11,6)

### Jooksutatud testid

- `npx tsx --test lib/__tests__/reporting-forms-filter.test.ts lib/__tests__/reporting-changes.test.ts lib/__tests__/reporting-insights-geogrid-ai.test.ts lib/__tests__/reporting-insights-seo.test.ts lib/__tests__/reporting-ai-visibility-status.test.ts lib/__tests__/reporting-ads-conversions.test.ts` → **67 pass, 0 fail**.
- `npx tsc --noEmit` → **vigadeta**.
- `npm test` (kõik testid + `scripts/i18n-validate.ts`) → **233 pass, 0 fail**, i18n validation passed.

### Ülevaatuse soovitused tulemuste parandamiseks (ei rakendatud veel)

1. **„0 klikki hea positsiooni juures" müsteerium:** `kontori koristus` (341 näitamist, pos 3,0, 0 klikki), `hoolduskoristus` (319 / 10,2 / 0), `koristusteenus` (245 / 10,4 / 0), `suurpuhastus` (279 / 14,9 / 0), `ehitusprahi/jäätmete äravedu` (132 / 9,6 / 0) → kokku ~1300 näitamist, 0 klikki. Kontori-koristuse ja hoolduskoristuse title on juba optimeeritud (aasta + hind + piirkond + 24h) — enne uut meta-ümberkirjutust diagnoosida intents (tööotsija?), seade/riik ja tegelik SERP (AI Overview jne). Kasutada GSC query×page andmeid ja incognito-otsingut.
2. **Geo-grid / GBP:** `kontori koristus` 0/27 ja `hoolduskoristus` 3/27 — GBP teenused/kategooriad/postitused/arvustused + NAP (Wikidata Q142123264, kataloogid).
3. **Maandumislehe killustumine (vale carrier):** `hoolduskoristus` ja `koristusteenused` tulevad blogipostitusest `mis-on-hoolduskoristus-ja-mida-see-ettevottele-tahendab`, mitte `/koristusteenus/hoolduskoristus` ja `/koristusteenus` lehtelt; `äripindade koristus` suurpuhastuse blogilt; `koristusteenused tallinnas` `/blog/`-lt. Avalehel ON juba `Services.tsx` kaudu „hoolduskoristus" link, seega vaja pigem blogi/teenuselehe sisu- ja ankrute auditit, mitte uute linkide lisamist pimesi.
4. **Konversioon:** `/koristusteenus/hoolduskoristus/` sai 17 lehevaatamist, `/koristusteenus/kontori-koristus/` 367 näitamist ja 1 klikk; 0 hoolduspäringut. CTA/kompaktne vorm lehe üles, usaldussignaalid, hinnaankur, telefon/WhatsApp nähtavale.
5. **AI-nähtavus ET 0/7 (ka eelmisel nädalal):** ET FAQ-skeem on lehel olemas; parandada off-page/ET allikad, ET `llms.txt` termini täpsus (nt „hoolduskoristus Tallinnas", „äripindade koristus"), Wikidata et-labelid ja kataloogid.
6. **Contact-only päringud:** 2/3 kirjast olid ilma teenuse kirjelduseta — vormi placeholder/abi või kohustuslik lühikirjeldus võiks aidata.
7. **Seos, mida raport ei tõmmanud:** ainus sisuline päring tuli suitsu-/tulekahjustuste lehelt, mis oli ka EN/RU lehevaatamiste #2 (41 + 13) ja uus päring `best fire damage restoration service` (24 näitamist, pos 9). Hooajaline võimalus, kuid kliendi fookus on hoolduskoristusel.
8. **AI-referrals 25 vs GA4 AI Assistant 4:** enne „AI viited kasvasid" rõhutamist kontrollida, kas need on päris külastajad; küpsisevabad referrerid chatgpt.com'i ei näita.

### Mida EI muudetud

- Google Adsi puudutavat koodi/andmeid ei muudetud (kasutaja palve „Ära puuduta Adsi").
- `raportid/` kaust on gitignored ega kuulu changelogi alla.
- Varasemad raportid (snapshotid enne 28.12.2026) ei sisalda uusi välju (`contactOnly`, `geogrid` digestis, `stale`) — kõik renderdused on valikuliste väljadega ühilduvad.

### Kaasatud varem committimata muudatus

- `lib/reporting/ga4.ts`: GA4 top-pages filtrib välja `wp-json` / `oembed` / `wp-admin` skanner-müra enne 15 rea lõikamist (dokumenteeritud `AGENTS.md`-s 11.12.2026). See muudatus oli tööpuus juba enne 28.12.2026 ega ole selle sessiooni tulemus, kuid on osa samast lokaalsest seisust ja läheb koos järgneva push'iga.

---

## Enne 28.12.2026

Selle faili loomiseni dokumenteeriti muudatused `AGENTS.md`-s (pikaajalised reeglid ja otsuseajalugu), `ANALYTICS.md`-s (analüütika juhend) ja git-ajaloos (`data/git-history.json` + `git log`). Olulisemad varem tehtud asjad leiab `AGENTS.md` punktidest (nt küpsisevaba mõõtmine, AI-nähtavuse seire, P26 paralleeltest, GBP kalender, kliendilood, raporti numbrikontroll jne).
