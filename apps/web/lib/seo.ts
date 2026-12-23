import { cache } from "react";

export const SITE_URL = (
  process.env.BETTER_AUTH_URL || "https://kornhwa.didg.cl"
).replace(/\/+$/, "");

export const API_ORIGIN = (
  process.env.API_ORIGIN || "http://127.0.0.1:4000"
).replace(/\/+$/, "");

export interface CatalogSeoWork {
  id: string;
  title: string;
  synopsis?: string | null;
  author?: string | null;
  genres?: string[];
  coverUrl?: string | null;
  ratingAverage?: number | null;
  ratingCount?: number | null;
}

interface CatalogWorkStatsResponse {
  ratingAverage?: number | null;
  ratingCount?: number | null;
}

export interface CatalogSeoChapter {
  id: string;
  number: string;
  title?: string | null;
  work: {
    id: string;
    title: string;
    coverUrl?: string | null;
  };
}

export interface SitemapWorkItem {
  id: string;
  latestChapter?: {
    publishedAt?: string | null;
  } | null;
}

interface SitemapSummaryResponse {
  items?: SitemapWorkItem[];
  hasMore?: boolean;
}

export function truncateText(
  value: string | null | undefined,
  maxLength: number,
): string {
  if (!value) return "";
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function absoluteMediaUrl(url: string | null | undefined): string {
  if (!url) return `${SITE_URL}/art/hero.webp`;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("/")) return `${SITE_URL}${url}`;
  return `${SITE_URL}/art/hero.webp`;
}

export const fetchCatalogWork = cache(
  async (id: string): Promise<CatalogSeoWork | null> => {
    const encodedId = encodeURIComponent(id);
    try {
      const [workRes, statsRes] = await Promise.all([
        fetch(`${API_ORIGIN}/api/catalog/works/${encodedId}`, {
          signal: AbortSignal.timeout(3500),
          next: { revalidate: 120 },
        }),
        fetch(`${API_ORIGIN}/api/catalog/works/${encodedId}/stats`, {
          signal: AbortSignal.timeout(3500),
          next: { revalidate: 120 },
        }).catch(() => null),
      ]);

      if (!workRes.ok) return null;
      const work = (await workRes.json()) as CatalogSeoWork;
      if (
        !work ||
        typeof work.id !== "string" ||
        typeof work.title !== "string"
      ) {
        return null;
      }

      let ratingAverage = work.ratingAverage ?? null;
      let ratingCount = work.ratingCount ?? null;

      if (statsRes && statsRes.ok) {
        try {
          const stats = (await statsRes.json()) as CatalogWorkStatsResponse;
          if (typeof stats.ratingAverage === "number") {
            ratingAverage = stats.ratingAverage;
          }
          if (typeof stats.ratingCount === "number") {
            ratingCount = stats.ratingCount;
          }
        } catch {
          // Ignorar errores de estadísticas opcionales para no bloquear SEO de la obra.
        }
      }

      return {
        ...work,
        ratingAverage,
        ratingCount,
      };
    } catch {
      return null;
    }
  },
);

export const fetchCatalogChapter = cache(
  async (id: string): Promise<CatalogSeoChapter | null> => {
    try {
      const res = await fetch(
        `${API_ORIGIN}/api/catalog/chapters/${encodeURIComponent(id)}`,
        {
          signal: AbortSignal.timeout(3500),
          next: { revalidate: 120 },
        },
      );
      if (!res.ok) return null;
      const chapter = (await res.json()) as CatalogSeoChapter;
      if (
        !chapter ||
        typeof chapter.id !== "string" ||
        !chapter.work ||
        typeof chapter.work.title !== "string"
      ) {
        return null;
      }
      return chapter;
    } catch {
      return null;
    }
  },
);

export async function fetchSitemapWorks(): Promise<SitemapWorkItem[]> {
  const works: SitemapWorkItem[] = [];
  const maxPages = 10;
  const limit = 100;

  for (let page = 1; page <= maxPages; page += 1) {
    try {
      const res = await fetch(
        `${API_ORIGIN}/api/catalog/summary?page=${page}&limit=${limit}`,
        {
          signal: AbortSignal.timeout(3500),
          next: { revalidate: 120 },
        },
      );
      if (!res.ok) break;

      const data = (await res.json()) as SitemapSummaryResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      if (items.length === 0) break;

      works.push(...items);
      if (!data.hasMore) break;
    } catch {
      break;
    }
  }

  return works;
}

export function buildWorkJsonLd(work: CatalogSeoWork): Record<string, unknown> {
  const description =
    truncateText(work.synopsis, 300) ||
    `Lee ${work.title} en español en Kornhwa.`;

  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "ComicSeries",
    name: work.title,
    description,
    url: `${SITE_URL}/obra/${work.id}`,
    image: absoluteMediaUrl(work.coverUrl),
    inLanguage: "es",
  };

  if (Array.isArray(work.genres) && work.genres.length > 0) {
    jsonLd.genre = work.genres;
  }

  if (work.author && work.author.trim().length > 0) {
    jsonLd.author = {
      "@type": "Person",
      name: work.author.trim(),
    };
  }

  if (work.ratingAverage != null && (work.ratingCount ?? 0) > 0) {
    jsonLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(work.ratingAverage.toFixed(2)),
      ratingCount: work.ratingCount,
      bestRating: 5,
      worstRating: 1,
    };
  }

  return jsonLd;
}
