import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { AdminService } from "./admin.service";

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

const adminHeaders = { "x-kornhwa": "admin" };

function buildBaseDb() {
  return {
    userRole: { findUnique: jest.fn().mockResolvedValue({ role: "ADMIN" }) },
    work: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    adminNote: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      delete: jest.fn().mockResolvedValue({ id: "note-1" }),
    },
  };
}

function buildService(db: ReturnType<typeof buildBaseDb>) {
  const auth = {
    getSession: jest.fn().mockResolvedValue({ user: { id: "admin-1" } }),
  };
  return new AdminService(
    db as unknown as DatabaseService,
    auth as unknown as AuthService,
  );
}

describe("AdminService notes and pending imports", () => {
  it("creates a NOTE with a valid https link and rejects javascript: URLs", async () => {
    const now = new Date("2026-12-23T06:00:00.000Z");
    const db = buildBaseDb();
    db.adminNote.create.mockResolvedValue({
      id: "note-1",
      kind: "NOTE",
      status: "PENDING",
      title: "Revisar portada",
      content: "Revisar resolución de portada",
      linkUrl: "https://example.com/obra/1",
      source: null,
      sourceId: null,
      coverUrl: null,
      workType: null,
      authorId: "admin-1",
      author: { name: "Admin", email: "admin@kornhwa.test" },
      createdAt: now,
      updatedAt: now,
    });
    const service = buildService(db);

    const created = await service.createNote(adminHeaders, {
      title: "  Revisar portada  ",
      content: "Revisar resolución de portada",
      linkUrl: "https://example.com/obra/1",
    });

    expect(created.id).toBe("note-1");
    expect(created.kind).toBe("NOTE");
    expect(created.effectiveStatus).toBe("PENDING");
    expect(created.authorName).toBe("Admin");
    expect(db.adminNote.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: "NOTE",
          status: "PENDING",
          title: "Revisar portada",
          linkUrl: "https://example.com/obra/1",
          authorId: "admin-1",
        }),
      }),
    );

    await expect(
      service.createNote(adminHeaders, {
        title: "XSS test",
        linkUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow(BadRequestException);
    expect(db.adminNote.create).toHaveBeenCalledTimes(1);
  });

  it("creates a PENDING_IMPORT and rejects 409 if already pending or already imported", async () => {
    const now = new Date("2026-12-23T06:05:00.000Z");
    const db = buildBaseDb();
    db.adminNote.create.mockResolvedValue({
      id: "note-2",
      kind: "PENDING_IMPORT",
      status: "PENDING",
      title: "Solo Leveling",
      content: "",
      linkUrl: "https://manhwaweb.com/manga/solo",
      source: "manhwaweb",
      sourceId: "solo-123",
      coverUrl: "/api/manhwaweb/cover?url=abc",
      workType: "MANHWA",
      authorId: "admin-1",
      author: { name: "Admin", email: "admin@kornhwa.test" },
      createdAt: now,
      updatedAt: now,
    });
    const service = buildService(db);

    const created = await service.createNote(adminHeaders, {
      kind: "PENDING_IMPORT",
      title: "Solo Leveling",
      linkUrl: "https://manhwaweb.com/manga/solo",
      source: "manhwaweb",
      sourceId: "solo-123",
      coverUrl: "/api/manhwaweb/cover?url=abc",
      workType: "MANHWA",
    });
    expect(created.kind).toBe("PENDING_IMPORT");
    expect(created.sourceId).toBe("solo-123");

    // Rejects when already in Work
    db.work.findFirst.mockResolvedValueOnce({ id: "work-1" });
    await expect(
      service.createNote(adminHeaders, {
        kind: "PENDING_IMPORT",
        title: "Solo Leveling",
        source: "manhwaweb",
        sourceId: "solo-123",
      }),
    ).rejects.toThrow(ConflictException);

    // Rejects when already pending in AdminNote
    db.work.findFirst.mockResolvedValueOnce(null);
    db.adminNote.findFirst.mockResolvedValueOnce({ id: "note-2" });
    await expect(
      service.createNote(adminHeaders, {
        kind: "PENDING_IMPORT",
        title: "Solo Leveling",
        source: "manhwaweb",
        sourceId: "solo-123",
      }),
    ).rejects.toThrow(ConflictException);
  });

  it("listNotes detects imported works, syncs status to DONE, and filters by effectiveStatus", async () => {
    const now = new Date("2026-12-23T06:10:00.000Z");
    const db = buildBaseDb();
    db.adminNote.findMany.mockResolvedValue([
      {
        id: "note-imported",
        kind: "PENDING_IMPORT",
        status: "PENDING",
        title: "Obra Ya Importada",
        content: "",
        linkUrl: null,
        source: "manhwaweb",
        sourceId: "mw-imported",
        coverUrl: null,
        workType: "MANHWA",
        authorId: "admin-1",
        author: { name: "Admin", email: "admin@kornhwa.test" },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "note-pending",
        kind: "NOTE",
        status: "PENDING",
        title: "Nota abierta",
        content: "Pendiente",
        linkUrl: null,
        source: null,
        sourceId: null,
        coverUrl: null,
        workType: null,
        authorId: "admin-1",
        author: { name: null, email: "admin@kornhwa.test" },
        createdAt: now,
        updatedAt: now,
      },
    ]);
    db.work.findMany.mockResolvedValue([
      { id: "work-99", title: "Obra Catálogo", sourceId: "mw-imported" },
    ]);
    const service = buildService(db);

    const all = await service.listNotes(adminHeaders);
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({
      id: "note-imported",
      status: "DONE",
      effectiveStatus: "IMPORTED",
      importedWork: { id: "work-99", title: "Obra Catálogo" },
    });
    expect(all[1]).toMatchObject({
      id: "note-pending",
      status: "PENDING",
      effectiveStatus: "PENDING",
      importedWork: null,
      authorName: "admin@kornhwa.test",
    });
    expect(db.adminNote.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["note-imported"] } },
      data: { status: "DONE" },
    });

    const onlyImported = await service.listNotes(
      adminHeaders,
      undefined,
      "IMPORTED",
    );
    expect(onlyImported).toHaveLength(1);
    expect(onlyImported[0].id).toBe("note-imported");
  });

  it("supports updateNote and deleteNote and returns 404 when missing", async () => {
    const now = new Date("2026-12-23T06:15:00.000Z");
    const db = buildBaseDb();
    const service = buildService(db);

    db.adminNote.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.updateNote(adminHeaders, "missing-1", { status: "DONE" }),
    ).rejects.toThrow(NotFoundException);

    db.adminNote.findUnique.mockResolvedValueOnce({
      id: "note-1",
      kind: "NOTE",
      source: null,
      sourceId: null,
    });
    db.adminNote.update.mockResolvedValueOnce({
      id: "note-1",
      kind: "NOTE",
      status: "DONE",
      title: "Actualizada",
      content: "Listo",
      linkUrl: "https://example.com/ok",
      source: null,
      sourceId: null,
      coverUrl: null,
      workType: null,
      authorId: "admin-1",
      author: { name: "Admin", email: "admin@kornhwa.test" },
      createdAt: now,
      updatedAt: now,
    });

    const updated = await service.updateNote(adminHeaders, "note-1", {
      title: "Actualizada",
      content: "Listo",
      linkUrl: "https://example.com/ok",
      status: "DONE",
    });
    expect(updated.status).toBe("DONE");
    expect(updated.effectiveStatus).toBe("DONE");
    expect(updated.title).toBe("Actualizada");

    db.adminNote.findUnique.mockResolvedValueOnce(null);
    await expect(service.deleteNote(adminHeaders, "missing-1")).rejects.toThrow(
      NotFoundException,
    );

    db.adminNote.findUnique.mockResolvedValueOnce({ id: "note-1" });
    const deleted = await service.deleteNote(adminHeaders, "note-1");
    expect(deleted).toEqual({ deleted: true, id: "note-1" });
    expect(db.adminNote.delete).toHaveBeenCalledWith({
      where: { id: "note-1" },
    });
  });
});
