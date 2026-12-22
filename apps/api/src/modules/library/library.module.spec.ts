import { Test } from "@nestjs/testing";
import { LibraryModule } from "./library.module";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("@kornhwa/database", () => ({ Prisma: {} }));

const routes = [
  "GET collection",
  "POST collection/batch",
  "GET export",
  "GET recommendations",
  "POST import",
  "GET history",
  "DELETE history/sample",
  "DELETE history",
  "GET state",
  "GET works/sample",
  "PUT collection/sample",
  "DELETE collection/sample",
  "PUT progress/sample",
  "POST read/sample",
  "DELETE read/sample",
  "POST read-up-to/sample",
  "GET organizer",
  "GET favorites",
  "PUT favorites/sample",
  "DELETE favorites/sample",
  "PUT ratings/sample",
  "DELETE ratings/sample",
  "GET lists",
  "POST lists",
  "PATCH lists/sample",
  "DELETE lists/sample",
  "GET lists/sample/works",
  "PUT lists/sample/works/sample",
  "DELETE lists/sample/works/sample",
  "GET notifications",
  "PUT notifications/read-all",
  "PUT notifications/sample/read",
];

describe("Library HTTP contracts", () => {
  it("keeps the original routes private and checks origins before writes", async () => {
    const auth = { getSession: jest.fn().mockResolvedValue(null) };
    const db = { collection: { findMany: jest.fn().mockResolvedValue([]) } };
    const moduleRef = await Test.createTestingModule({
      imports: [LibraryModule],
    })
      .overrideProvider(AuthService)
      .useValue(auth)
      .overrideProvider(DatabaseService)
      .useValue(db)
      .compile();
    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    try {
      await app.listen(0, "127.0.0.1");
      const base = (await app.getUrl()) + "/api/library/";
      for (const route of routes) {
        const [method, path] = route.split(" ");
        const response = await fetch(base + path, { method });
        expect({ route, status: response.status }).toEqual({
          route,
          status: 401,
        });
        await response.text();
      }
      auth.getSession.mockResolvedValue({ user: { id: "reader" } });
      for (const route of routes.filter((r) => !r.startsWith("GET "))) {
        const [method, path] = route.split(" ");
        const response = await fetch(base + path, {
          method,
          headers: {
            origin: "https://foreign.invalid",
            "x-kornhwa": "library",
          },
        });
        expect({ route, status: response.status }).toEqual({
          route,
          status: 403,
        });
        await response.text();
      }
      const response = await fetch(base + "notifications");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ items: [], total: 0, unread: 0 });
    } finally {
      await app.close();
    }
  }, 15000);
});
