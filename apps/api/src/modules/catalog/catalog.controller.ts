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

@Controller("catalog")
export class CatalogController {
  constructor(
    private readonly service: CatalogService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Query("q") q?: string,
    @Query("type") type?: string,
    @Query("genre") genre?: string,
    @Query("status") status?: string,
    @Query("demography") demography?: string,
    @Query("limit") limit?: string,
    @Query("page") page?: string,
  ) {
    return this.service.list(q, type, genre, status, demography, limit, page);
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
    let userId: string | undefined;
    if (readState === "read" || readState === "unread") {
      const session = await this.auth.getSession(req.headers);
      if (!session) {
        throw new UnauthorizedException("Inicia sesión para continuar.");
      }
      userId = session.user.id;
    }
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
    if (scope === "following") {
      const session = await this.auth.getSession(req.headers);
      if (!session)
        throw new UnauthorizedException("Inicia sesión para continuar.");
      return this.service.latest({ type, limit, cursor }, session.user.id);
    }
    return this.service.latest({ type, limit, cursor });
  }

  @Get("genres")
  @Header("Cache-Control", "no-store")
  async genres() {
    return this.service.genres();
  }

  @Get("stats/trending")
  @Header("Cache-Control", "no-store")
  async trending(
    @Query("period") period?: string,
    @Query("limit") limit?: string,
    @Query("type") type?: string,
  ) {
    return this.service.trending(period, limit, type);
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
  async relatedWorks(@Param("id") id: string, @Query("limit") limit?: string) {
    return this.service.relatedWorks(id, limit);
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
