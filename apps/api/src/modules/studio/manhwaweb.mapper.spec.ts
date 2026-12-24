import {
  coverProxyUrl,
  isAllowedManhwaWebImageUrl,
  isValidChapterSlug,
  isValidSourceId,
  MANHWAWEB_IMAGE_HOSTS,
  mapContentRating,
  mapDemography,
  mapManhwaWebSearchItem,
  mapManhwaWebWork,
  mapStatusLabel,
  mapWorkType,
  normalizeTitle,
  numericKey,
  parseChapterNumber,
  slugFromLink,
} from "./manhwaweb.mapper";

describe("ManhwaWeb mapper", () => {
  it("solo permite imágenes https de hosts conocidos", () => {
    for (const host of MANHWAWEB_IMAGE_HOSTS) {
      expect(isAllowedManhwaWebImageUrl(`https://${host}/a/b.webp`)).toBe(true);
    }
    expect(isAllowedManhwaWebImageUrl("http://img1mw.xyz/a.webp")).toBe(false);
    expect(isAllowedManhwaWebImageUrl("https://evil.example/a.webp")).toBe(
      false,
    );
    expect(
      isAllowedManhwaWebImageUrl("https://img1mw.xyz.evil.example/a"),
    ).toBe(false);
    expect(
      isAllowedManhwaWebImageUrl("https://user:pass@img1mw.xyz/a.webp"),
    ).toBe(false);
    expect(isAllowedManhwaWebImageUrl("https://img1mw.xyz:8443/a.webp")).toBe(
      false,
    );
    expect(isAllowedManhwaWebImageUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedManhwaWebImageUrl(null)).toBe(false);
  });

  it("construye la URL del proxy de portada", () => {
    expect(coverProxyUrl("https://img1mw.xyz/manhwas/a/cover 1.webp")).toBe(
      "/api/studio/imports/manhwaweb/image?url=" +
        encodeURIComponent("https://img1mw.xyz/manhwas/a/cover 1.webp"),
    );
    expect(coverProxyUrl("https://evil.example/cover.webp")).toBeNull();
    expect(coverProxyUrl(undefined)).toBeNull();
  });

  it("valida identificadores y números de capítulo", () => {
    expect(
      isValidSourceId("¿que_le_sucede_a_esta_familia__1710385671081"),
    ).toBe(true);
    expect(isValidSourceId("a/b")).toBe(false);
    expect(isValidSourceId("a b")).toBe(false);
    expect(isValidSourceId("")).toBe(false);
    expect(isValidChapterSlug("ldlive_1781589982404-50_01")).toBe(true);
    expect(isValidChapterSlug("a/b")).toBe(false);
    expect(parseChapterNumber("269.1")).toEqual({
      number: 269.1,
      text: "269.1",
    });
    expect(parseChapterNumber("1.500")).toEqual({ number: 1.5, text: "1.5" });
    expect(parseChapterNumber("1.2345")).toBeNull();
    expect(parseChapterNumber("extra")).toBeNull();
    expect(parseChapterNumber("-1")).toBeNull();
    expect(numericKey(1.5)).toBe("1.500");
  });

  it("normaliza títulos y enlaces internos", () => {
    expect(normalizeTitle("  ¿Qué le sucede a esta familia?  ")).toBe(
      "que le sucede a esta familia",
    );
    expect(slugFromLink("https://manhwaweb.com/leer/obra_1-50_01")).toBe(
      "obra_1-50_01",
    );
    expect(slugFromLink("https://manhwaweb.com/leer/obra_1/")).toBe("obra_1");
    expect(slugFromLink("https://evil.example/leer/x")).toBe("x");
  });

  it("mapea tipos, estados, demografía y clasificación", () => {
    expect(mapWorkType("manhwa")).toBe("MANHWA");
    expect(mapWorkType("manga")).toBe("MANGA");
    expect(mapWorkType("manhua")).toBe("MANHUA");
    expect(mapWorkType("one_shot")).toBe("MANGA");
    expect(mapWorkType("novela")).toBe("MANHWA");
    expect(mapWorkType(undefined)).toBe("MANHWA");
    expect(mapStatusLabel("publicandose")).toBe("En emisión");
    expect(mapStatusLabel("pausado")).toBe("En pausa");
    expect(mapStatusLabel("finalizado")).toBe("Finalizado");
    expect(mapStatusLabel("cancelado")).toBe("Cancelado");
    expect(mapStatusLabel(null)).toBeNull();
    expect(mapDemography("seinen")).toBe("Seinen");
    expect(mapDemography("shojo")).toBe("Shojo");
    expect(mapContentRating("si")).toBe("Adulto +18");
    expect(mapContentRating("no")).toBeNull();
  });

  it("mapea una obra completa con capítulos internos y externos", () => {
    const work = mapManhwaWebWork(
      {
        _id: "obra_1",
        name_esp: "Obra de prueba",
        the_real_name: "Obra de prueba",
        name_raw: "Test Work",
        others_name: ["Test Work", "Obra de prueba", "Otra Forma"],
        autor: [{ name: "Autor Uno" }, { name: "Autor Dos" }],
        artista: [{ name: "Artista" }],
        _categoris: [{ "2": "Romance" }, { "3": "Accion" }, { "2": "Romance" }],
        _demografi: "seinen",
        _tipo: "manhwa",
        _status: "publicandose",
        _erotico: "si",
        _imagen: "https://img2mw.xyz/cover.webp",
        _sinopsis: "  Sinopsis de prueba  ",
        chapters: [
          {
            chapter: 2,
            img: [
              "https://evil.example/preview.webp",
              "https://img2mw.xyz/obra_1/chapter_2/preview_1.webp",
            ],
            versions: [
              { link: "https://manhwaweb.com/leer/obra_1-2_01" },
              { link: "https://www.manhwas.net/manga/obra-2" },
            ],
          },
          {
            chapter: 1,
            link: "https://manhwaweb.com/leer/obra_1-1_01",
            versions: [],
          },
          {
            chapter: 3,
            versions: [{ link: "https://www.manhwas.net/manga/obra-3" }],
          },
          { chapter: "extra", link: "https://manhwaweb.com/leer/obra_1-x" },
        ],
      },
      "fallback",
    );
    expect(work.sourceId).toBe("obra_1");
    expect(work.title).toBe("Obra de prueba");
    expect(work.alternativeTitle).toBe("Test Work");
    expect(work.author).toBe("Autor Uno, Autor Dos");
    expect(work.artist).toBe("Artista");
    expect(work.genres).toEqual(["Romance", "Accion"]);
    expect(work.aliases).toEqual(["Test Work", "Otra Forma"]);
    expect(work.type).toBe("MANHWA");
    expect(work.demography).toBe("Seinen");
    expect(work.contentRating).toBe("Adulto +18");
    expect(work.statusLabel).toBe("En emisión");
    expect(work.coverRemoteUrl).toBe("https://img2mw.xyz/cover.webp");
    expect(work.coverUrl).toContain("/api/studio/imports/manhwaweb/image?url=");
    expect(work.chapters).toEqual([
      {
        number: "1",
        numeric: 1,
        links: ["https://manhwaweb.com/leer/obra_1-1_01"],
        coverRemoteUrl: null,
        uploadedAt: null,
      },
      {
        number: "2",
        numeric: 2,
        links: ["https://manhwaweb.com/leer/obra_1-2_01"],
        coverRemoteUrl: "https://img2mw.xyz/obra_1/chapter_2/preview_1.webp",
        uploadedAt: null,
      },
      {
        number: "3",
        numeric: 3,
        links: [],
        coverRemoteUrl: null,
        uploadedAt: null,
      },
    ]);
    expect(work.unavailableChapterCount).toBe(1);
  });

  it("mapea la fecha create de cada capítulo y cae a versions[].create", () => {
    const work = mapManhwaWebWork(
      {
        _id: "obra_fechas",
        chapters: [
          {
            chapter: 1,
            create: 1732871259508,
            link: "https://manhwaweb.com/leer/obra_fechas-1",
          },
          {
            chapter: 2,
            link: "https://manhwaweb.com/leer/obra_fechas-2",
            versions: [
              {
                link: "https://manhwaweb.com/leer/obra_fechas-2",
                create: 1732957659508,
              },
            ],
          },
        ],
      },
      "obra_fechas",
    );
    expect(work.chapters[0]?.uploadedAt).toBe("2024-11-29T09:07:39.508Z");
    expect(work.chapters[1]?.uploadedAt).toBe("2024-11-30T09:07:39.508Z");
  });

  it("usa valores por defecto cuando faltan datos", () => {
    const work = mapManhwaWebWork({ _id: "solo_id" }, "solo_id");
    expect(work.title).toBe("Sin título");
    expect(work.author).toBe("Sin autoría");
    expect(work.artist).toBeNull();
    expect(work.synopsis).toBe("");
    expect(work.coverUrl).toBeNull();
    expect(work.chapters).toEqual([]);
  });

  it("mapea resultados de búsqueda con enlace existente", () => {
    const item = mapManhwaWebSearchItem(
      {
        _id: "obra_1",
        name_esp: "Obra",
        the_real_name: "Obra",
        name_raw: "Work",
        _imagen: "https://img1mw.xyz/c.webp",
        _tipo: "manga",
        _status: "finalizado",
        _numero_cap: 126.5,
      },
      "work-id",
    );
    expect(item).toMatchObject({
      sourceId: "obra_1",
      title: "Obra",
      alternativeTitle: "Work",
      type: "MANGA",
      statusLabel: "Finalizado",
      chapterCount: 126,
      alreadyImported: true,
      existingWorkId: "work-id",
    });
    expect(item?.coverUrl).toContain(
      "/api/studio/imports/manhwaweb/image?url=",
    );
    expect(mapManhwaWebSearchItem({ name_esp: "sin id" })).toBeNull();
  });
});
