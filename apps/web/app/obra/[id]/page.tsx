import type { Metadata } from "next";
import AppShell from "@/components/AppShell";
import {
  absoluteMediaUrl,
  buildWorkJsonLd,
  fetchCatalogWork,
  truncateText,
} from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const work = await fetchCatalogWork(id);

  if (!work) {
    return {
      title: "Obra",
      robots: { index: false, follow: false },
    };
  }

  const description =
    truncateText(work.synopsis, 160) ||
    `Lee ${work.title} en español en Kornhwa.`;
  const ogTitle = `${work.title} · Kornhwa`;
  const coverUrl = absoluteMediaUrl(work.coverUrl);

  return {
    title: work.title,
    description,
    alternates: { canonical: `/obra/${work.id}` },
    openGraph: {
      type: "book",
      url: `/obra/${work.id}`,
      title: ogTitle,
      description,
      images: [{ url: coverUrl, alt: work.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: [coverUrl],
    },
  };
}

export default async function ObraPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const work = await fetchCatalogWork(id);
  const jsonLd = work
    ? JSON.stringify(buildWorkJsonLd(work)).replace(/</g, "\\u003c")
    : null;

  return (
    <>
      {jsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd }}
        />
      ) : null}
      <AppShell initialSection="serie" initialArg={id} />
    </>
  );
}
