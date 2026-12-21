import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { DatabaseService } from "../../infrastructure/database/database.service";
@Injectable()
export class HealthService {
  constructor(private readonly database: DatabaseService) {}
  async ready() {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // Resolve all Work columns even on an empty database.
      await Promise.race([
        this.database
          .$queryRaw`SELECT "artist","demography","category","contentRating","releaseYear" FROM "Work" LIMIT 0`,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("timeout")), 2000);
        }),
      ]);
      return { status: "ok" };
    } catch {
      throw new ServiceUnavailableException({ status: "not_ready" });
    } finally {
      clearTimeout(timeout);
    }
  }
}
