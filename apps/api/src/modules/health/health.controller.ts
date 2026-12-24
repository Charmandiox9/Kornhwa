import { Controller, Get, Header } from "@nestjs/common";
import { HealthService } from "./health.service";
import { ApiTags } from "@nestjs/swagger";

@ApiTags("Salud")
@Controller("health")
export class HealthController {
  constructor(private readonly service: HealthService) {}
  @Get(["", "live"])
  health() {
    return { status: "ok" };
  }
  @Get("ready")
  @Header("Cache-Control", "no-store")
  ready() {
    return this.service.ready();
  }
}
