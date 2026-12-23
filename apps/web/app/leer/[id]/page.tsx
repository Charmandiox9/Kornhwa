import type { Metadata } from "next";
import AppShell from "@/components/AppShell";
import { absoluteMediaUrl, fetchCatalogChapter, truncateText } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const chapter = await fetchCatalogChapter(id);

  if (!chapter) {
    return {
      title: "Lector",
      robots: { index: false, follow: false },
    };
  }

  const title = `Cap. ${chapter.number} · ${chapter.work.title}`;
  const chapterTitle = truncateText(chapter.title, 100);
  const description = chapterTitle
    ? `${chapterTitle} · Lee el capítulo ${chapter.number} de ${chapter.work.title} en español en Kornhwa.`
    : `Lee el capítulo ${chapter.number} de ${chapter.work.title} en español en Kornhwa.`;
  const coverUrl = absoluteMediaUrl(chapter.work.coverUrl);

  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      type: "article",
      title: `${title} · Kornhwa`,
      description,
      images: [{ url: coverUrl, alt: chapter.work.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} · Kornhwa`,
      description,
      images: [coverUrl],
    },
  };
}

export default async function LeerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AppShell initialSection="publicado" initialArg={id} />;
}
