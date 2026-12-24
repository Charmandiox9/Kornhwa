import { UpdateMeDto } from "./identity.dto";
import { Body, Controller, Get, Header, Headers, Patch } from "@nestjs/common";
import { ApiBody, ApiTags } from "@nestjs/swagger";
import { IdentityService } from "./identity.service";

@ApiTags("Identidad")
@Controller()
export class IdentityController {
  constructor(private readonly service: IdentityService) {}

  @Get("account/config")
  @Header("Cache-Control", "no-store")
  accountConfig(): { requireEmailVerification: boolean } {
    return this.service.accountConfig();
  }

  @Get("me")
  @Header("Cache-Control", "no-store")
  async me(@Headers() headers: Record<string, string | string[] | undefined>) {
    return this.service.me(headers);
  }

  @Patch("me")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        name: { type: "string", example: "Lector Kornhwa" },
        showAdultContent: { type: "boolean", example: false },
      },
      example: { name: "Lector Kornhwa", showAdultContent: false },
    },
  })
  async updateMe(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: UpdateMeDto,
  ): Promise<{
    id: string;
    email: string;
    name: string | null;
    roles: string[];
    showAdultContent: boolean;
  }> {
    return this.service.updateMe(headers, body);
  }

  @Get("studio/access")
  @Header("Cache-Control", "no-store")
  async studioAccess(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    return this.service.studioAccess(headers);
  }

  @Get("admin/access")
  @Header("Cache-Control", "no-store")
  async adminAccess(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    return this.service.adminAccess(headers);
  }
}
