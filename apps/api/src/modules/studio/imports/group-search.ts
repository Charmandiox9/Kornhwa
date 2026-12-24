import { normalizeTitle } from "../manhwaweb.mapper";
import {
  IMPORT_SOURCE_PRIORITY,
  cleanInlineText,
  type SourceSearchCandidate,
  type SourceSearchItem,
} from "./import-source.types";

export type SearchGroup = {
  key: string;
  title: string;
  alternativeTitles: string[];
  coverUrl: string | null;
  sources: SourceSearchItem[];
};

function itemNameKeys(item: SourceSearchCandidate): string[] {
  const names = [
    item.title,
    item.alternativeTitle ?? "",
    ...item.alternativeTitles,
  ];
  const keys: string[] = [];
  for (const name of names) {
    const key = normalizeTitle(name);
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

export function groupSearchItems(items: SourceSearchItem[]): SearchGroup[] {
  const parent = items.map((_item, index) => index);
  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]!]!;
      current = parent[current]!;
    }
    return current;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };
  const ownerByKey = new Map<string, number>();
  items.forEach((item, index) => {
    for (const key of itemNameKeys(item)) {
      const owner = ownerByKey.get(key);
      if (owner === undefined) ownerByKey.set(key, index);
      else union(index, owner);
    }
  });
  const grouped = new Map<
    number,
    Array<{ item: SourceSearchItem; index: number }>
  >();
  items.forEach((item, index) => {
    const root = find(index);
    const list = grouped.get(root) ?? [];
    list.push({ item, index });
    grouped.set(root, list);
  });
  const groups: Array<{ order: number; group: SearchGroup }> = [];
  for (const entries of grouped.values()) {
    entries.sort((a, b) => {
      const priority =
        IMPORT_SOURCE_PRIORITY[a.item.source] -
        IMPORT_SOURCE_PRIORITY[b.item.source];
      return priority !== 0 ? priority : a.index - b.index;
    });
    const ordered = entries.map((entry) => entry.item);
    const canonical = ordered[0]!;
    const titleKey = normalizeTitle(canonical.title);
    const altSeen = new Set<string>([titleKey]);
    const alternativeTitles: string[] = [];
    for (const item of ordered) {
      for (const name of [
        item.title,
        item.alternativeTitle ?? "",
        ...item.alternativeTitles,
      ]) {
        const cleaned = cleanInlineText(name, 200);
        const key = normalizeTitle(cleaned);
        if (!cleaned || !key || altSeen.has(key)) continue;
        altSeen.add(key);
        alternativeTitles.push(cleaned);
        if (alternativeTitles.length >= 10) break;
      }
      if (alternativeTitles.length >= 10) break;
    }
    const coverUrl =
      ordered.find((item) => Boolean(item.coverUrl))?.coverUrl ?? null;
    const nonEmptyKey = titleKey || ordered[0]!.sourceId.toLowerCase();
    let groupKey = nonEmptyKey;
    if (groups.some((entry) => entry.group.key === groupKey)) {
      groupKey = `${nonEmptyKey}-${ordered[0]!.source}:${ordered[0]!.sourceId}`;
    }
    groups.push({
      order: Math.min(...entries.map((entry) => entry.index)),
      group: {
        key: groupKey,
        title: canonical.title,
        alternativeTitles,
        coverUrl,
        sources: ordered,
      },
    });
  }
  groups.sort((a, b) => a.order - b.order);
  return groups.map((entry) => entry.group);
}
