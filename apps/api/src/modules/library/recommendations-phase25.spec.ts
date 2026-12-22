import { BadRequestException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { LibraryAccessService } from "./library-access.service";
import { RecommendationsService } from "./recommendations.service";

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("@kornhwa/database", () => {
  class PrismaClientKnownRequestError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return { Prisma: { PrismaClientKnownRequestError } };
});

const req = (url = "/api/library/recommendations") =>
  ({
    url,
    headers: { "x-kornhwa": "library" },
  }) as unknown as IncomingMessage;

function makeCandidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "cand-1",
    title: "Obra recomendada",
    synopsis: "Sinopsis",
    type: "MANHWA",
    status: "ONGOING",
    demography: "Shonen",
    featured: false,
    coverObjectKey: null,
    updatedAt: new Date("2026-12-20T00:00:00Z"),
    genres: [{ genre: { name: "Fantasía" } }],
    _count: { chapters: 10, collections: 4 },
    chapters: [
      {
        id: "ch-1",
        title: "Cap 1",
        number: { toString: () => "1" },
        publishedAt: new Date("2026-12-20T00:00:00Z"),
        editorialOrder: 1,
        coverObjectKey: null,
        currentRevision: { pages: [{ id: "p-1" }] },
      },
    ],
    ...overrides,
  };
}

function setup(options: { withGroupBy?: boolean } = { withGroupBy: true }) {
  const workRating: Record<string, jest.Mock> = {
    findMany: jest.fn().mockResolvedValue([]),
  };
  if (options.withGroupBy !== false) {
    workRating.groupBy = jest.fn().mockResolvedValue([]);
  }

  const db = {
    collection: { findMany: jest.fn().mockResolvedValue([]) },
    favorite: { findMany: jest.fn().mockResolvedValue([]) },
    workRating,
    readingProgress: { findMany: jest.fn().mockResolvedValue([]) },
    work: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const auth = {
    getSession: async () => ({ user: { id: "reader-1" } }),
  };
  const access = new LibraryAccessService(auth as unknown as AuthService);
  const service = new RecommendationsService(
    db as unknown as DatabaseService,
    access,
  );
  return { service, db };
}

describe("RecommendationsService (Phase 25)", () => {
  it("returns empty arrays when the user has no seed works", async () => {
    const { service } = setup();
    const res = await service.recommendations(req());
    expect(res).toEqual({ basedOnGenres: [], basedOnTypes: [], items: [] });
  });

  it("penalizes genres from DROPPED collections and low ratings (<= 2)", async () => {
    const { service, db } = setup();
    db.collection.findMany.mockResolvedValue([
      { workId: "pos-1", status: "READING" },
      { workId: "drop-1", status: "DROPPED" },
    ]);
    db.workRating.findMany.mockResolvedValue([{ workId: "low-1", score: 2 }]);
    db.work.findMany
      .mockResolvedValueOnce([
        {
          id: "pos-1",
          type: "MANHWA",
          demography: "Shonen",
          genres: [
            { genre: { name: "Fantasía" } },
            { genre: { name: "Acción" } },
          ],
        },
        {
          id: "drop-1",
          type: "MANGA",
          demography: "Seinen",
          genres: [{ genre: { name: "Acción" } }],
        },
        {
          id: "low-1",
          type: "MANGA",
          demography: "Seinen",
          genres: [{ genre: { name: "Terror" } }],
        },
      ])
      .mockResolvedValueOnce([
        makeCandidate({
          id: "cand-fantasy",
          genres: [{ genre: { name: "Fantasía" } }],
        }),
      ]);

    const res = await service.recommendations(req());
    expect(res.basedOnGenres).toEqual(["Fantasía"]);
    expect(res.basedOnTypes).toEqual(["MANHWA"]);
    expect(db.work.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          genres: { some: { genre: { name: { in: ["Fantasía"] } } } },
        }),
      }),
    );
  });

  it("ranks by genre, format, demography, and rating bonus while exposing metadata", async () => {
    const { service, db } = setup();
    db.favorite.findMany.mockResolvedValue([{ workId: "seed-1" }]);
    db.work.findMany
      .mockResolvedValueOnce([
        {
          id: "seed-1",
          type: "MANHWA",
          demography: "Shonen",
          genres: [
            { genre: { name: "Fantasía" } },
            { genre: { name: "Aventura" } },
            { genre: { name: "Misterio" } },
          ],
        },
      ])
      .mockResolvedValueOnce([
        makeCandidate({
          id: "cand-plain",
          type: "COMIC",
          demography: "Seinen",
          genres: [{ genre: { name: "Fantasía" } }],
        }),
        makeCandidate({
          id: "cand-boosted",
          type: "MANHWA",
          demography: "Shonen",
          genres: [
            { genre: { name: "Fantasía" } },
            { genre: { name: "Aventura" } },
            { genre: { name: "Misterio" } },
          ],
        }),
      ]);
    db.workRating.groupBy.mockResolvedValue([
      { workId: "cand-plain", _avg: { score: 3.16 }, _count: { score: 4 } },
      { workId: "cand-boosted", _avg: { score: 4.44 }, _count: { score: 12 } },
    ]);

    const res = await service.recommendations(req());
    expect(res.basedOnTypes).toEqual(["MANHWA"]);
    expect(res.items.map((i) => i.id)).toEqual(["cand-boosted", "cand-plain"]);
    expect(res.items[0]).toMatchObject({
      ratingAverage: 4.4,
      ratingCount: 12,
      matchedGenres: ["Aventura", "Fantasía", "Misterio"],
      reason: "Por tu afinidad con Aventura y Fantasía",
    });
    expect(res.items[1]).toMatchObject({
      ratingAverage: 3.2,
      ratingCount: 4,
      matchedGenres: ["Fantasía"],
      reason: "Por tu afinidad con Fantasía",
    });
  });

  it("handles missing workRating.groupBy gracefully", async () => {
    const { service, db } = setup({ withGroupBy: false });
    db.favorite.findMany.mockResolvedValue([{ workId: "seed-1" }]);
    db.work.findMany
      .mockResolvedValueOnce([
        {
          id: "seed-1",
          type: "MANGA",
          demography: null,
          genres: [{ genre: { name: "Drama" } }],
        },
      ])
      .mockResolvedValueOnce([
        makeCandidate({
          id: "cand-1",
          type: "MANGA",
          demography: null,
          genres: [{ genre: { name: "Drama" } }],
        }),
      ]);

    const res = await service.recommendations(req());
    expect(res.items[0]).toMatchObject({
      ratingAverage: null,
      ratingCount: 0,
      matchedGenres: ["Drama"],
      reason: "Por tu afinidad con Drama",
    });
  });

  it("filters by valid type query param and rejects invalid type with 400", async () => {
    const { service, db } = setup();
    await expect(
      service.recommendations(req("/api/library/recommendations?type=novel")),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.recommendations(req("/api/library/recommendations?type=novel")),
    ).rejects.toThrow("Tipo de obra no válido.");

    db.favorite.findMany.mockResolvedValue([{ workId: "seed-1" }]);
    db.work.findMany
      .mockResolvedValueOnce([
        {
          id: "seed-1",
          type: "MANHUA",
          demography: null,
          genres: [{ genre: { name: "Acción" } }],
        },
      ])
      .mockResolvedValueOnce([]);

    await service.recommendations(
      req("/api/library/recommendations?type=manhua"),
    );
    expect(db.work.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ type: "MANHUA" }),
      }),
    );
  });

  it("excludes extra IDs from excludeIds and caps them at 50", async () => {
    const { service, db } = setup();
    db.favorite.findMany.mockResolvedValue([{ workId: "seed-1" }]);
    db.work.findMany
      .mockResolvedValueOnce([
        {
          id: "seed-1",
          type: "MANHWA",
          demography: null,
          genres: [{ genre: { name: "Fantasía" } }],
        },
      ])
      .mockResolvedValueOnce([]);

    const extraIds = Array.from({ length: 60 }, (_, i) => ` ex-${i} `);
    await service.recommendations(
      req(`/api/library/recommendations?excludeIds=,${extraIds.join(",")},`),
    );

    const lastCall = db.work.findMany.mock.calls[1][0];
    const notIn: string[] = lastCall.where.id.notIn;
    expect(notIn).toContain("seed-1");
    expect(notIn).toContain("ex-0");
    expect(notIn).toContain("ex-49");
    expect(notIn).not.toContain("ex-50");
    expect(notIn).toHaveLength(51);
  });
});
