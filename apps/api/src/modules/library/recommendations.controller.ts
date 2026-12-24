import type { IncomingMessage } from "node:http";
import { Controller, Get, Header, Req } from "@nestjs/common";
import { RecommendationsService } from "./recommendations.service";
import { ApiTags } from "@nestjs/swagger";

@ApiTags("Biblioteca")
@Controller("library")
export class RecommendationsController {
  constructor(private readonly service: RecommendationsService) {}

  @Get("recommendations")
  @Header("Cache-Control", "no-store")
  async recommendations(@Req() req: IncomingMessage) {
    return this.service.recommendations(req);
  }
}
