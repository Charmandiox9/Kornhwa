import { groupSearchItems } from "./group-search";
import {
  isAllowedMangaDexImageUrl,
  mapMangaDexSearchCandidate,
  MangaDexSourceAdapter,
} from "./mangadex.adapter";
import { KomiwaSourceAdapter, isAllowedKomiwaImageUrl } from "./komiwa.adapter";
import {
  SomosTmoSourceAdapter,
  isAllowedSomosTmoImageUrl,
} from "./somostmo.adapter";
import type { SourceSearchItem } from "./import-source.types";

function searchItem(
  overrides: Partial<SourceSearchItem> &
    Pick<SourceSearchItem, "source" | "sourceLabel" | "sourceId" | "title">,
): SourceSearchItem {
  return {
    alternativeTitle: null,
    alternativeTitles: [],
    url: "https://example.test/work",
    coverUrl: null,
    type: "MANHWA",
    statusLabel: null,
    chapterCount: null,
    author: null,
    year: null,
    description: null,
    alreadyImported: false,
    existingWorkId: null,
    ...overrides,
  };
}

describe("Multi-source import grouping", () => {
  it("agrupa obras por título y títulos alternativos, conservando la prioridad de fuente", () => {
    const items: SourceSearchItem[] = [
      searchItem({
        source: "mangadex",
        sourceLabel: "MangaDex",
        sourceId: "11111111-1111-1111-1111-111111111111",
        title: "Solo Leveling",
        alternativeTitle: "Na Honjaman Level Up",
        alternativeTitles: ["Na Honjaman Level Up"],
        coverUrl: "/api/studio/imports/mangadex/image?url=md",
      }),
      searchItem({
        source: "komiwa",
        sourceLabel: "Komiwa",
        sourceId: "solo-leveling",
        title: "Only I Level Up",
        coverUrl: "/api/studio/imports/komiwa/image?url=kw",
      }),
      searchItem({
        source: "manhwaweb",
        sourceLabel: "ManhwaWeb",
        sourceId: "solo_leveling",
        title: "Solo Leveling",
        alternativeTitle: "Only I Level Up",
        alternativeTitles: ["Only I Level Up"],
        coverUrl: "/api/studio/imports/manhwaweb/image?url=mw",
      }),
      searchItem({
        source: "somostmo",
        sourceLabel: "SomosTMO",
        sourceId: "manhwa:jinx",
        title: "Jinx",
      }),
    ];

    const groups = groupSearchItems(items);
    expect(groups).toHaveLength(2);
    const solo = groups.find((group) => group.title === "Solo Leveling");
    expect(solo).toBeDefined();
    expect(solo?.coverUrl).toBe("/api/studio/imports/manhwaweb/image?url=mw");
    expect(solo?.sources.map((item) => item.source)).toEqual([
      "manhwaweb",
      "mangadex",
      "komiwa",
    ]);
    expect(solo?.alternativeTitles).toContain("Only I Level Up");
    expect(solo?.alternativeTitles).toContain("Na Honjaman Level Up");
    const jinx = groups.find((group) => group.title === "Jinx");
    expect(jinx?.sources).toHaveLength(1);
  });

  it("no mezcla obras distintas con títulos normalizados vacíos", () => {
    const groups = groupSearchItems([
      searchItem({
        source: "komiwa",
        sourceLabel: "Komiwa",
        sourceId: "a",
        title: "!!",
      }),
      searchItem({
        source: "mangadex",
        sourceLabel: "MangaDex",
        sourceId: "22222222-2222-2222-2222-222222222222",
        title: "??",
      }),
    ]);
    expect(groups).toHaveLength(2);
    expect(new Set(groups.map((group) => group.key)).size).toBe(2);
  });
});

describe("MangaDex adapter", () => {
  it("mapea metadatos de búsqueda y valida hosts de imagen", () => {
    const item = mapMangaDexSearchCandidate({
      id: "11111111-1111-1111-1111-111111111111",
      attributes: {
        title: { en: "Solo Leveling", es: "Solo Leveling" },
        altTitles: [{ ko: "나 혼자만 레벨업" }],
        description: { es: "Sinopsis en español [enlace](https://x.test)" },
        status: "ongoing",
        year: 2018,
        originalLanguage: "ko",
        publicationDemographic: "shounen",
        contentRating: "suggestive",
        lastChapter: "179",
        tags: [
          {
            attributes: {
              group: "genre",
              name: { en: "Action" },
            },
          },
        ],
      },
      relationships: [
        {
          id: "cover-1",
          type: "cover_art",
          attributes: { fileName: "cover.jpg" },
        },
        { id: "author-1", type: "author", attributes: { name: "Chugong" } },
      ],
    });
    expect(item).toMatchObject({
      source: "mangadex",
      sourceLabel: "MangaDex",
      sourceId: "11111111-1111-1111-1111-111111111111",
      title: "Solo Leveling",
      type: "MANHWA",
      statusLabel: "En emisión",
      chapterCount: 179,
      author: "Chugong",
      year: 2018,
    });
    expect(item?.description).toBe("Sinopsis en español enlace");
    expect(item?.coverUrl).toBe(
      "/api/studio/imports/mangadex/image?url=" +
        encodeURIComponent(
          "https://uploads.mangadex.org/covers/11111111-1111-1111-1111-111111111111/cover.jpg.512.jpg",
        ),
    );
    expect(
      isAllowedMangaDexImageUrl("https://uploads.mangadex.org/a.webp"),
    ).toBe(true);
    expect(
      isAllowedMangaDexImageUrl("https://abc.mangadex.network/data/1/a.png"),
    ).toBe(true);
    expect(isAllowedMangaDexImageUrl("https://evil.example/a.webp")).toBe(
      false,
    );
    expect(
      isAllowedMangaDexImageUrl("https://mangadex.network.evil.example/a"),
    ).toBe(false);
    expect(
      isAllowedMangaDexImageUrl("http://uploads.mangadex.org/a.webp"),
    ).toBe(false);
    expect(
      mapMangaDexSearchCandidate({ id: "no-uuid", attributes: {} }),
    ).toBeNull();
  });

  it("fusiona capítulos es y es-la, omite externos y ordena por número", async () => {
    const mangaId = "11111111-1111-1111-1111-111111111111";
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url,
        );
        if (url.pathname === `/manga/${mangaId}`) {
          return new Response(
            JSON.stringify({
              data: {
                id: mangaId,
                attributes: {
                  title: { es: "Obra de prueba" },
                  altTitles: [],
                  description: { es: "Sinopsis" },
                  status: "ongoing",
                  year: 2020,
                  originalLanguage: "ko",
                  publicationDemographic: "seinen",
                  contentRating: "safe",
                  tags: [],
                },
                relationships: [
                  {
                    id: "author-1",
                    type: "author",
                    attributes: { name: "Autor" },
                  },
                  {
                    id: "cover-1",
                    type: "cover_art",
                    attributes: { fileName: "c.jpg" },
                  },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.pathname === `/manga/${mangaId}/feed`) {
          const lang = url.searchParams.get("translatedLanguage[]");
          const chapter = (
            id: string,
            number: string,
            extra: Record<string, unknown> = {},
          ) => ({
            id,
            attributes: {
              chapter: number,
              title: "",
              pages: 20,
              ...extra,
            },
          });
          const data =
            lang === "es"
              ? [
                  chapter("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "1", {
                    title: "Inicio",
                  }),
                  chapter("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "2", {
                    externalUrl: "https://external.test/2",
                  }),
                  chapter("cccccccc-cccc-cccc-cccc-cccccccccccc", "3"),
                ]
              : [
                  chapter("dddddddd-dddd-dddd-dddd-dddddddddddd", "1"),
                  chapter("eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee", "2.5"),
                ];
          return new Response(JSON.stringify({ data, total: data.length }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response("not found", { status: 404 });
      });
    try {
      const adapter = new MangaDexSourceAdapter();
      const work = await adapter.getWork(mangaId);
      expect(work.chapters.map((chapter) => chapter.number)).toEqual([
        "1",
        "2.5",
        "3",
      ]);
      expect(work.chapters[0]?.title).toBe("Inicio");
      expect(work.chapters[0]?.chapterRef).toBe(
        "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      );
      expect(work.unavailableChapterCount).toBe(1);
      expect(work.author).toBe("Autor");
      expect(work.demography).toBe("Seinen");
      expect(work.coverRemoteUrl).toBe(
        `https://uploads.mangadex.org/covers/${mangaId}/c.jpg`,
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("Komiwa adapter", () => {
  it("valida hosts de imagen y busca en el catálogo SSR", async () => {
    expect(
      isAllowedKomiwaImageUrl(
        "https://images.komiwa.net/komiwa-images/covers/a.webp",
      ),
    ).toBe(true);
    expect(isAllowedKomiwaImageUrl("https://x.komiwa.net/v/abc?s=1")).toBe(
      true,
    );
    expect(
      isAllowedKomiwaImageUrl(
        "https://img.manhwashot.lat/img/WP-manga/data/m/1.jpg",
      ),
    ).toBe(true);
    expect(
      isAllowedKomiwaImageUrl(
        "https://img.manhwashox.org/img/WP-manga/data/m/1.jpg",
      ),
    ).toBe(true);
    expect(isAllowedKomiwaImageUrl("https://evil.example/a.webp")).toBe(false);
    expect(isAllowedKomiwaImageUrl("https://komiwa.net.evil.example/a")).toBe(
      false,
    );
    expect(
      isAllowedKomiwaImageUrl("https://manhwashot.lat.evil.example/a.jpg"),
    ).toBe(false);
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          `<a href="/manga/one-piece"><img src="https://images.komiwa.net/komiwa-images/covers/abc.webp" alt="Portada del Manga One Piece"><span class="top-2 right-2"><span>En Curso</span></span></a>`,
          { status: 200 },
        ),
      );
    try {
      const adapter = new KomiwaSourceAdapter();
      const result = await adapter.search("one piece", 0);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        source: "komiwa",
        sourceId: "one-piece",
        title: "One Piece",
        type: "MANGA",
        statusLabel: "En emisión",
        chapterCount: null,
      });
      expect(result.items[0]?.coverUrl).toContain(
        "/api/studio/imports/komiwa/image?url=",
      );
      expect((await adapter.search("one piece", 1)).items).toEqual([]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("lee la ficha JSON-LD y los capítulos paginados", async () => {
    const workHtml = `<html><head><script type="application/ld+json">${JSON.stringify(
      {
        "@type": "ComicSeries",
        name: "Obra Komiwa",
        alternateName: ["Alternativa"],
        description: "Sinopsis de prueba",
        image: "https://images.komiwa.net/komiwa-images/covers/cover.webp",
        genre: ["Acción", "Fantasía"],
        author: [{ name: "Autora" }],
        numberOfIssues: 2,
      },
    )}</script></head><body><dl><dt>Tipo</dt><dd>Manhwa</dd><dt>Estado</dt><dd>Finalizado</dd><dt>Demografía</dt><dd>Shonen</dd><dt>Año</dt><dd>2021</dd></dl></body></html>`;
    const chaptersHtml = `<a href="/chapter/11111111-1111-1111-1111-111111111111"><span>Capítulo 1</span></a><a href="/chapter/22222222-2222-2222-2222-222222222222"><span>Capítulo 2 : Final</span></a>`;
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url,
        );
        if (url.pathname === "/manga/obra-komiwa") {
          return new Response(workHtml, { status: 200 });
        }
        if (url.pathname === "/manga/obra-komiwa/capitulos/1") {
          return new Response(chaptersHtml, { status: 200 });
        }
        return new Response("not found", { status: 404 });
      });
    try {
      const adapter = new KomiwaSourceAdapter();
      const work = await adapter.getWork("obra-komiwa");
      expect(work).toMatchObject({
        source: "komiwa",
        title: "Obra Komiwa",
        type: "MANHWA",
        statusLabel: "Finalizado",
        demography: "Shonen",
        releaseYear: 2021,
        author: "Autora",
        unavailableChapterCount: 0,
        language: "es",
      });
      expect(work.chapters.map((chapter) => chapter.number)).toEqual([
        "1",
        "2",
      ]);
      expect(work.chapters[1]?.title).toBe("Final");
      expect(work.genres).toEqual(["Acción", "Fantasía"]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("SomosTMO adapter", () => {
  it("valida hosts de imagen y busca obras", async () => {
    expect(
      isAllowedSomosTmoImageUrl(
        "https://images.somostmo.lat/cover/1/abc-md.webp",
      ),
    ).toBe(true);
    expect(
      isAllowedSomosTmoImageUrl(
        "https://storage.zonatmo.org/chapters/1/abc.webp",
      ),
    ).toBe(true);
    expect(isAllowedSomosTmoImageUrl("https://evil.example/a.webp")).toBe(
      false,
    );
    expect(
      isAllowedSomosTmoImageUrl("https://zonatmo.org.evil.example/a.webp"),
    ).toBe(false);
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          `<a class="card t-manhwa" href="/manhwa/jinx"><img class="cv" src="https://images.somostmo.lat/cover/1/abc-md.webp"><span class="card__type">Manhwa</span><span class="card__score">★ 9.6</span><span class="card__adult">+18</span><span class="card__title">Jinx</span><span class="card__meta">110 capítulos</span></a>`,
          { status: 200 },
        ),
      );
    try {
      const adapter = new SomosTmoSourceAdapter();
      const result = await adapter.search("jinx", 0);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        source: "somostmo",
        sourceId: "manhwa:jinx",
        title: "Jinx",
        type: "MANHWA",
        chapterCount: 110,
      });
      expect(result.items[0]?.coverUrl).toContain(
        "/api/studio/imports/somostmo/image?url=",
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("lee ficha, fechas de capítulos y obra larga paginada", async () => {
    const graph = {
      "@graph": [
        {
          "@type": "ComicSeries",
          name: "Jinx",
          description: "Sinopsis",
          image: "https://images.somostmo.lat/cover/1/abc-lg.webp",
          genre: ["Manhwa", "Josei", "Romance", "Boys Love"],
          author: [{ name: "Mingwa" }],
          creativeWorkStatus: "En emisión",
          contentRating: "18+",
          startDate: "2026-04-07",
        },
      ],
    };
    const workHtml = `<script type="application/ld+json">${JSON.stringify(graph)}</script><a href="/manhwa/jinx/capitulo/105">Capítulo 105 06/12/2026</a><a href="/manhwa/jinx/capitulo/24.5">Capítulo 24.5 : Extra 09/04/2026</a>`;
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url,
        );
        if (url.pathname === "/manhwa/jinx") {
          return new Response(workHtml, { status: 200 });
        }
        return new Response("not found", { status: 404 });
      });
    try {
      const adapter = new SomosTmoSourceAdapter();
      const work = await adapter.getWork("manhwa:jinx");
      expect(work).toMatchObject({
        source: "somostmo",
        sourceId: "manhwa:jinx",
        title: "Jinx",
        author: "Mingwa",
        statusLabel: "En emisión",
        contentRating: "Adulto +18",
        releaseYear: 2026,
        demography: "Josei",
      });
      expect(work.genres).toEqual(["Romance", "Boys Love"]);
      expect(work.chapters.map((chapter) => chapter.number)).toEqual([
        "24.5",
        "105",
      ]);
      expect(work.chapters[0]?.title).toBe("Extra");
      expect(work.chapters[0]?.uploadedAt).toBe("2026-04-09T00:00:00.000Z");
      expect(work.chapters[1]?.uploadedAt).toBe("2026-12-06T00:00:00.000Z");
      expect(work.chapters[1]?.chapterRef).toBe("manhwa/jinx/capitulo/105");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
