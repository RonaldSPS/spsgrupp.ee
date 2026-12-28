import Link from "next/link"
import Image from "next/image"
import Navbar from "../../components/Navbar"
import Footer from "../../components/Footer"
import FooterCTA from "../../components/FooterCTA"
import ContactForm from "../../components/ContactForm"
import type { Metadata } from "next"
import { getBlogPostsWithEdits } from "./data"
import { generatePageMetadata } from "@/lib/metadata-helper"
import { generateBreadcrumbSchema, generateCollectionPageSchema, renderLdJson } from "@/lib/json-ld-generator"
import { canonicalUrl } from "@/lib/url-utils"

export const revalidate = 60

export const metadata: Metadata = generatePageMetadata({
  path: "/blog",
  locale: "et",
  title: "Blogi | SPS Grupp",
  description: "SPS Grupi blogi: artiklid, nõuanded ja uudised koristus- ja puhastusteenuste ning ärikinnisvara hoolduse kohta. Praktilised juhendid ja valdkonna trendid.",
  imagePath: "/FrontHeroCar.jpg",
})

function formatDate(d: string) {
  return new Date(d).toLocaleDateString("et-EE", { year: "numeric", month: "long", day: "numeric" })
}

export default async function BlogArchive() {
  const blogPosts = await getBlogPostsWithEdits()
  const breadcrumbLd = generateBreadcrumbSchema([
    { name: "Avaleht", etPath: "/" },
    { name: "Blogi", etPath: "/blog" },
  ], "et")
  const collectionLd = generateCollectionPageSchema(
    "SPS Grupi blogi",
    "Artiklid ja uudised koristusteenuste kohta SPS Grupilt.",
    canonicalUrl("/blog"),
    blogPosts.map((post) => ({ name: post.title, url: canonicalUrl(`/blog/${post.slug}`) })),
  )

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: renderLdJson(breadcrumbLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: renderLdJson(collectionLd) }} />
      <Navbar />
      <main id="main-content" tabIndex={-1} className="pt-[130px] pb-[80px]">
        <div className="max-w-[1200px] mx-auto px-[25px]">
          <h1 className="text-[42px] font-bold text-[#17345a] mb-2">Blogi</h1>
          <p className="text-[18px] text-[#2f353f] mb-4 max-w-[700px]">
            Artiklid ja uudised koristusteenuste, kontoripuhastuse ja välikoristuse kohta.
          </p>
          <p className="text-[15px] text-[#2f353f] mb-10 max-w-[700px]">
            Otsid kohe teenust? Vaata{" "}
            <Link href="/koristusteenus/hoolduskoristus/" className="text-[#0078b5] underline">hoolduskoristust</Link>,{" "}
            <Link href="/koristusteenus/kontori-koristus/" className="text-[#0078b5] underline">kontori koristust</Link>{" "}
            või <Link href="/puhastusteenused/" className="text-[#0078b5] underline">kõiki puhastusteenuseid</Link>.
          </p>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {blogPosts.map((post) => (
              <Link
                key={post.id}
                href={"/blog/" + post.slug}
                className="group block rounded-[16px] overflow-hidden border border-[rgba(23,52,90,0.08)] bg-white shadow-sm hover:shadow-md transition-all"
              >
                <div className="relative h-[200px] bg-[#eef7fc]">
                  <Image src={post.featuredImage} alt={post.title} fill className="object-cover" sizes="33vw" />
                </div>
                <div className="p-5">
                  <h2 className="text-[17px] font-bold text-[#17345a] mt-2 mb-2 leading-snug group-hover:text-[#3abeff] transition-colors">
                    {post.title}
                  </h2>
                  <p className="text-[15px] text-[#2f353f] leading-relaxed line-clamp-3">{post.excerpt}</p>
                  <div className="text-[15px] text-[#5a6474] mt-3">{formatDate(post.date)}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </main>
      <FooterCTA />
      {/* Kontaktivorm (ankur #pakkumine) peab olema igal lehel - menüü "Küsi pakkumist" kerib siia. */}
      <ContactForm />
      <Footer />
    </>
  )
}
