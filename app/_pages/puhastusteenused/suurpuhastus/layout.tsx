import { generatePageMetadata } from "@/lib/metadata-helper";

export const metadata = generatePageMetadata({
  path: "/puhastusteenused/suurpuhastus",
  locale: "et",
  title: "Suurpuhastus Tallinnas 2026 — alates 1 €/m² | SPS Grupp",
  description:
    "Suurpuhastus kontoritele, kaubandus- ja tootmispindadele Tallinnas ja Harjumaal alates 1 €/m². Põrandate masinpesu, katlakivi eemaldus, varjatud alad. Tasuta pakkumine 1 tööpäevaga.",
  imagePath: "/puhastusteenused1.jpg",
});

export default function SuurpuhastusLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
