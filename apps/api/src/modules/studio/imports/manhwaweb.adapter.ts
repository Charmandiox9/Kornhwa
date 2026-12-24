import { BadRequestException, Injectable } from "@nestjs/common";
import { ManhwaWebClient } from "../manhwaweb.client";
import {
  isAllowedManhwaWebImageUrl,
  isValidSourceId as isValidManhwaWebSourceId,
  mapManhwaWebSearchItem,
  mapManhwaWebWork,
  normalizeTitle,
  slugFromLink,
  type ManhwaWebSearchItem,
} from "../manhwaweb.mapper";
import {
  cleanInlineText,
  proxyImageUrl,
  type ImportSourceAdapter,
  type SourceChapterInternal,
  type SourceSearchCandidate,
  type SourceSearchPage,
  type SourceWorkInternal,
} from "./import-source.types";

@Injectable()
export class ManhwaWebSourceAdapter implements ImportSourceAdapter {
  readonly source = "manhwaweb" as const;
  readonly label = "ManhwaWeb";

  constructor(private readonly client: ManhwaWebClient) {}

  isAllowedImageUrl(url: unknown): url is string {
    return isAllowedManhwaWebImageUrl(url);
  }

  fetchImage(url: string, maxBytes?: number) {
    return this.client.fetchImage(url, fetch, maxBytes);
  }

  async search(query: string, page: number): Promise<SourceSearchPage> {
    const result = await this.client.search(query, page);
    const items: SourceSearchCandidate[] = [];
    const seen = new Set<string>();
    for (const raw of result.items) {
      const item: ManhwaWebSearchItem | null = mapManhwaWebSearchItem(raw);
      if (!item || seen.has(item.sourceId)) continue;
      seen.add(item.sourceId);
      const alternativeTitles: string[] = [];
      const seenTitles = new Set([normalizeTitle(item.title)]);
      for (const candidate of [
        item.alternativeTitle,
        raw.name_raw,
        raw.the_real_name,
        raw.name_esp,
      ]) {
        const cleaned = cleanInlineText(candidate, 200);
        const key = normalizeTitle(cleaned);
        if (!cleaned || !key || seenTitles.has(key)) continue;
        seenTitles.add(key);
        alternativeTitles.push(cleaned);
      }
      items.push({
        source: this.source,
        sourceLabel: this.label,
        sourceId: item.sourceId,
        title: item.title,
        alternativeTitle: item.alternativeTitle,
        alternativeTitles,
        url: `https://manhwaweb.com/manhwa/${encodeURIComponent(item.sourceId)}`,
        coverUrl: item.coverUrl,
        type: item.type,
        statusLabel: item.statusLabel,
        chapterCount: item.chapterCount,
        author: null,
        year: null,
        description: null,
      });
    }
    return { items, hasMore: result.hasMore };
  }

  async getWork(sourceId: string): Promise<SourceWorkInternal> {
    if (!isValidManhwaWebSourceId(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const rawWork = await this.client.getWork(sourceId);
    const mapped = mapManhwaWebWork(rawWork, sourceId);
    const chapters: SourceChapterInternal[] = [];
    for (const chapter of mapped.chapters) {
      if (!chapter.links.length) continue;
      const slug = slugFromLink(chapter.links[0]!);
      if (!slug) continue;
      chapters.push({
        number: chapter.number,
        numeric: chapter.numeric,
        title: null,
        chapterRef: slug,
        uploadedAt: chapter.uploadedAt,
        coverRemoteUrl: chapter.coverRemoteUrl,
      });
    }
    chapters.sort((a, b) => a.numeric - b.numeric);
    return {
      source: this.source,
      sourceId: mapped.sourceId,
      url: `https://manhwaweb.com/manhwa/${encodeURIComponent(mapped.sourceId)}`,
      title: mapped.title,
      alternativeTitle: mapped.alternativeTitle,
      aliases: mapped.aliases,
      synopsis: mapped.synopsis,
      author: mapped.author,
      artist: mapped.artist,
      type: mapped.type,
      demography: mapped.demography,
      contentRating: mapped.contentRating,
      statusLabel: mapped.statusLabel,
      releaseYear: null,
      language: "es",
      genres: mapped.genres,
      coverRemoteUrl: mapped.coverRemoteUrl,
      coverUrl: mapped.coverRemoteUrl
        ? proxyImageUrl(this.source, mapped.coverRemoteUrl)
        : null,
      chapters,
      unavailableChapterCount: mapped.unavailableChapterCount,
    };
  }
}
