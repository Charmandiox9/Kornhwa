import type { IncomingMessage } from "node:http";
import { AuthService } from "../auth/auth.service";
import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { CatalogService } from "./catalog.service";

import { ApiTags } from "@nestjs/swagger";

@ApiTags("Catálogo")
@Controller("catalog")
export class CatalogController {
  constructor(
    private readonly service: CatalogService,
    private readonly auth: AuthService,
  ) {}

  private async resolveSession(req?: IncomingMessage) {
    if (!req?.headers) return null;
    return this.auth.getSession(req.headers);
  }

  private async resolveIncludeAdult(
    req?: IncomingMessage,
    existingSession?: { user: { id: string } } | null,
  ): Promise<boolean> {
    if (!req?.headers) return false;
    const session =
      existingSession !== undefined
        ? existingSession
        : await this.resolveSession(req);
    if (!session) return false;
    return this.service.userAllowsAdultContent(session.user.id);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Req() req?: IncomingMessage,
    @Query("q") q?: string,
    @Query("type") type?: string,
    @Query("genre") genre?: string,
    @Query("status") status?: string,
    @Query("demography") demography?: string,
    @Query("limit") limit?: string,
    @Query("page") page?: string,
  ) {
    const includeAdult = await this.resolveIncludeAdult(req);
    return this.service.list(
      q,
      type,
      genre,
      status,
      demography,
      limit,
      page,
      includeAdult,
    );
  }

  @Get("summary")
  @Header("Cache-Control", "no-store")
  async summary(
    @Req() req: IncomingMessage,
    @Query("q") q?: string,
    @Query("type") type?: string,
    @Query("genre") genre?: string,
    @Query("excludeGenre") excludeGenre?: string,
    @Query("status") status?: string,
    @Query("demography") demography?: string,
    @Query("year") year?: string,
    @Query("author") author?: string,
    @Query("minChapters") minChapters?: string,
    @Query("readState") readState?: string,
    @Query("sort") sort?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
    @Query("page") page?: string,
    @Query("featured") featured?: string,
  ) {
    const session = await this.resolveSession(req);
    let userId: string | undefined;
    if (readState === "read" || readState === "unread") {
      if (!session) {
        throw new UnauthorizedException("Inicia sesión para continuar.");
      }
      userId = session.user.id;
    }
    const includeAdult = await this.resolveIncludeAdult(req, session);
    return this.service.summary({
      q,
      type,
      genre,
      excludeGenre,
      status,
      demography,
      year,
      author,
      minChapters,
      readState,
      userId,
      sort,
      limit,
      cursor,
      page,
      featured,
      includeAdult,
    });
  }

  @Get("latest")
  @Header("Cache-Control", "no-store")
  async latest(
    @Req() req: IncomingMessage,
    @Query("scope") scope?: string,
    @Query("type") type?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ) {
    const session = await this.resolveSession(req);
    if (scope === "following" && !session) {
      throw new UnauthorizedException("Inicia sesión para continuar.");
    }
    const includeAdult = await this.resolveIncludeAdult(req, session);
    return this.service.latest(
      { type, limit, cursor, includeAdult },
      scope === "following" ? session!.user.id : undefined,
    );
  }

  @Get("genres")
  @Header("Cache-Control", "no-store")
  async genres() {
    return this.service.genres();
  }

  @Get("stats/trending")
  @Header("Cache-Control", "no-store")
  async trending(
    @Req() req?: IncomingMessage,
    @Query("period") period?: string,
    @Query("limit") limit?: string,
    @Query("type") type?: string,
  ) {
    const includeAdult = await this.resolveIncludeAdult(req);
    return this.service.trending(period, limit, type, includeAdult);
  }

  @Get("stats/genres")
  @Header("Cache-Control", "no-store")
  async popularGenres(@Query("limit") limit?: string) {
    return this.service.popularGenres(limit);
  }

  @Get("works/:id/stats")
  @Header("Cache-Control", "no-store")
  async workStats(@Param("id") id: string) {
    return this.service.workStats(id);
  }

  @Get("works/:id/related")
  @Header("Cache-Control", "no-store")
  async relatedWorks(
    @Param("id") id: string,
    @Query("limit") limit?: string,
    @Req() req?: IncomingMessage,
  ) {
    const includeAdult = await this.resolveIncludeAdult(req);
    return this.service.relatedWorks(id, limit, includeAdult);
  }

  @Get("works/:id")
  @Header("Cache-Control", "no-store")
  async work(@Param("id") id: string) {
    return this.service.work(id);
  }

  @Get("works/:id/chapters")
  @Header("Cache-Control", "no-store")
  async workChapters(
    @Param("id") id: string,
    @Query("order") order?: string,
    @Query("q") q?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ) {
    return this.service.workChapters(id, { order, q, limit, cursor });
  }

  @Get("chapters/:id")
  @Header("Cache-Control", "no-store")
  async chapter(@Param("id") id: string) {
    return this.service.chapter(id);
  }
}
