import { PersonalListNameDto, UpsertRatingDto } from "./library.dto";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";
import { idPattern, visible, parsePagination } from "./library.shared";
import { LibraryAccessService } from "./library-access.service";
@Injectable()
export class OrganizerService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: LibraryAccessService,
    private readonly cache: CacheService,
  ) {}

  private parseListName(body: PersonalListNameDto): string {
    if (typeof body?.name !== "string") {
      throw new BadRequestException("Indica un nombre válido para la lista.");
    }
    const clean = body.name.trim();
    if (!clean || clean.length > 80) {
      throw new BadRequestException(
        "El nombre de la lista debe tener entre 1 y 80 caracteres.",
      );
    }
    return clean;
  }

  private formatWorkSummary(work: {
    id: string;
    title: string;
    type: string;
    coverObjectKey: string | null;
  }) {
    return {
      id: work.id,
      title: work.title,
      coverUrl: work.coverObjectKey ? `/api/media/covers/${work.id}` : null,
      type: String(work.type),
    };
  }

  async organizer(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const url = new URL(req.url ?? "/", "http://localhost");
    const workId = (url.searchParams.get("workId") ?? "").trim();
    if (!idPattern.test(workId)) {
      return { favorite: false, rating: null, lists: [] };
    }
    const [favorite, rating, lists] = await Promise.all([
      this.db.favorite.findUnique({
        where: { userId_workId: { userId, workId } },
        select: { workId: true },
      }),
      this.db.workRating.findUnique({
        where: { userId_workId: { userId, workId } },
        select: { score: true },
      }),
      this.db.personalList.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          items: { where: { workId }, select: { workId: true }, take: 1 },
        },
      }),
    ]);
    return {
      favorite: Boolean(favorite),
      rating: rating?.score ?? null,
      lists: lists.map((list) => ({
        id: list.id,
        name: list.name,
        included: list.items.length > 0,
      })),
    };
  }

  async upsertRating(
    req: IncomingMessage,
    workId: string,
    body: UpsertRatingDto,
  ) {
    const userId = await this.access.requireUser(req, true);
    if (
      typeof body?.score !== "number" ||
      !Number.isInteger(body.score) ||
      body.score < 1 ||
      body.score > 5
    ) {
      throw new BadRequestException(
        "La valoración debe ser un entero de 1 a 5.",
      );
    }
    if (!idPattern.test(workId)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    const work = await this.db.work.findFirst({
      where: { id: workId, ...visible },
      select: { id: true },
    });
    if (!work) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    await this.db.workRating.upsert({
      where: { userId_workId: { userId, workId } },
      create: { userId, workId, score: body.score },
      update: { score: body.score },
    });
    await this.cache.bumpNamespace("catalog");
    return { workId, score: body.score };
  }

  async removeRating(req: IncomingMessage, workId: string) {
    const userId = await this.access.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.workRating.deleteMany({ where: { userId, workId } });
      await this.cache.bumpNamespace("catalog");
    }
    return { workId, score: null };
  }

  async listFavorites(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const { limit, offset } = parsePagination(req, 24);
    const where: Prisma.FavoriteWhereInput = { userId, work: visible };
    const [rows, total] = await Promise.all([
      this.db.favorite.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { workId: "asc" }],
        skip: offset,
        take: limit,
        select: {
          work: {
            select: {
              id: true,
              title: true,
              type: true,
              coverObjectKey: true,
            },
          },
        },
      }),
      this.db.favorite.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.formatWorkSummary(row.work)),
      total,
    };
  }

  async addFavorite(req: IncomingMessage, workId: string) {
    const userId = await this.access.requireUser(req, true);
    if (!idPattern.test(workId)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    const work = await this.db.work.findFirst({
      where: { id: workId, ...visible },
      select: { id: true },
    });
    if (!work) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    await this.db.favorite.upsert({
      where: { userId_workId: { userId, workId } },
      create: { userId, workId },
      update: {},
    });
    return { favorite: true };
  }

  async removeFavorite(req: IncomingMessage, workId: string) {
    const userId = await this.access.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.favorite.deleteMany({ where: { userId, workId } });
    }
    return { favorite: false };
  }

  async listPersonalLists(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const lists = await this.db.personalList.findMany({
      where: { userId },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        _count: {
          select: { items: { where: { work: visible } } },
        },
      },
    });
    return lists.map((list) => ({
      id: list.id,
      name: list.name,
      count: list._count.items,
    }));
  }

  async createPersonalList(req: IncomingMessage, body: PersonalListNameDto) {
    const userId = await this.access.requireUser(req, true);
    const name = this.parseListName(body);
    try {
      const created = await this.db.personalList.create({
        data: { userId, name },
        select: { id: true, name: true },
      });
      return { id: created.id, name: created.name, count: 0 };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Ya tienes una lista con ese nombre.");
      }
      throw error;
    }
  }

  async renamePersonalList(
    req: IncomingMessage,
    listId: string,
    body: PersonalListNameDto,
  ) {
    const userId = await this.access.requireUser(req, true);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const name = this.parseListName(body);
    const existing = await this.db.personalList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    try {
      const updated = await this.db.personalList.update({
        where: { id: listId },
        data: { name },
        select: { id: true, name: true },
      });
      return updated;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Ya tienes una lista con ese nombre.");
      }
      throw error;
    }
  }

  async deletePersonalList(req: IncomingMessage, listId: string) {
    const userId = await this.access.requireUser(req, true);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const deleted = await this.db.personalList.deleteMany({
      where: { id: listId, userId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    return { removed: true };
  }

  async listPersonalListWorks(req: IncomingMessage, listId: string) {
    const userId = await this.access.requireUser(req);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const list = await this.db.personalList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!list) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const { limit, offset } = parsePagination(req, 24);
    const where: Prisma.PersonalListItemWhereInput = { listId, work: visible };
    const [rows, total] = await Promise.all([
      this.db.personalListItem.findMany({
        where,
        orderBy: [{ addedAt: "desc" }, { workId: "asc" }],
        skip: offset,
        take: limit,
        select: {
          work: {
            select: {
              id: true,
              title: true,
              type: true,
              coverObjectKey: true,
            },
          },
        },
      }),
      this.db.personalListItem.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.formatWorkSummary(row.work)),
      total,
    };
  }

  async addWorkToPersonalList(
    req: IncomingMessage,
    listId: string,
    workId: string,
  ) {
    const userId = await this.access.requireUser(req, true);
    if (!idPattern.test(listId) || !idPattern.test(workId)) {
      throw new NotFoundException("Lista u obra no disponible.");
    }
    const [list, work] = await Promise.all([
      this.db.personalList.findFirst({
        where: { id: listId, userId },
        select: { id: true },
      }),
      this.db.work.findFirst({
        where: { id: workId, ...visible },
        select: { id: true },
      }),
    ]);
    if (!list || !work) {
      throw new NotFoundException("Lista u obra no disponible.");
    }
    await this.db.personalListItem.upsert({
      where: { listId_workId: { listId, workId } },
      create: { listId, workId },
      update: {},
    });
    return { included: true };
  }

  async removeWorkFromPersonalList(
    req: IncomingMessage,
    listId: string,
    workId: string,
  ) {
    const userId = await this.access.requireUser(req, true);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const list = await this.db.personalList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!list) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    if (idPattern.test(workId)) {
      await this.db.personalListItem.deleteMany({
        where: { listId, workId },
      });
    }
    return { included: false };
  }
}
