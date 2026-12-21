jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
import { HealthController } from "./health.controller";

describe("HealthController", () => {
  it("reports the API as healthy", () => {
    expect(new HealthController({} as never).health()).toEqual({
      status: "ok",
    });
  });
});
