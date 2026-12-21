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

  @Get("genres")
  @Header("Cache-Control", "no-store")
  async genres() {
    return this.service.genres();
  }

  @Get("works/:id")
  @Header("Cache-Control", "no-store")
  async work(@Param("id") id: string) {
    return this.service.work(id);
  }

  @Get("chapters/:id")
  @Header("Cache-Control", "no-store")
  async chapter(@Param("id") id: string) {
    return this.service.chapter(id);
  }
}
