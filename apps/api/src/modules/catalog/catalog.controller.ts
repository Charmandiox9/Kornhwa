import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { CatalogService } from "./catalog.service";

@Controller("catalog")
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Query("q") q?: string,
    @Query("type") type?: string,
    @Query("genre") genre?: string,
    @Query("status") status?: string,
    @Query("demography") demography?: string,
  ) {
    return this.service.list(q, type, genre, status, demography);
  }

  @Get("summary")
  @Header("Cache-Control", "no-store")
  async summary(
    @Query("q") q?: string,
    @Query("type") type?: string,
    @Query("genre") genre?: string,
    @Query("status") status?: string,
    @Query("demography") demography?: string,
    @Query("sort") sort?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ) {
    return this.service.summary({
      q,
      type,
      genre,
      status,
      demography,
      sort,
      limit,
      cursor,
    });
  }

  @Get("latest")
  @Header("Cache-Control", "no-store")
  async latest(
    @Query("type") type?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ) {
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
  ) {
    return this.service.trending(period, limit);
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
