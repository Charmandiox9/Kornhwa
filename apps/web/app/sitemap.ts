import type { MetadataRoute } from "next";
import { SITE_URL, fetchSitemapWorks } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/biblioteca`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/ultimos`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.9,
    },
  ];

  const works = await fetchSitemapWorks();
  const workEntries: MetadataRoute.Sitemap = works
    .filter((work) => Boolean(work?.id))
    .map((work) => {
      const publishedAt = work.latestChapter?.publishedAt;
      const parsedDate = publishedAt ? new Date(publishedAt) : null;
      const lastModified =
        parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : now;

      return {
        url: `${SITE_URL}/obra/${work.id}`,
        lastModified,
        changeFrequency: "weekly",
        priority: 0.8,
      };
    });

  return [...staticEntries, ...workEntries];
}
