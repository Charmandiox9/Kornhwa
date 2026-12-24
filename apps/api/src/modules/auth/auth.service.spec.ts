import type { DatabaseService } from "../../infrastructure/database/database.service";

const mockBearerPlugin = { id: "bearer" };
const mockGetSession = jest.fn();
const mockBetterAuth = jest.fn(() => ({
  api: { getSession: mockGetSession },
}));
const mockBearer = jest.fn(() => mockBearerPlugin);
const mockPrismaAdapter = jest.fn(() => ({ provider: "postgresql" }));
const mockToNodeHandler = jest.fn(() => jest.fn());

jest.mock("better-auth", () => ({
  betterAuth: mockBetterAuth,
}));

jest.mock("better-auth/plugins", () => ({
  bearer: mockBearer,
}));

jest.mock("better-auth/adapters/prisma", () => ({
  prismaAdapter: mockPrismaAdapter,
}));

jest.mock("better-auth/node", () => ({
  toNodeHandler: mockToNodeHandler,
}));

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class DatabaseService {},
}));

import { AuthService } from "./auth.service";

describe("AuthService", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      BETTER_AUTH_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: "test-secret",
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("configures the bearer plugin in betterAuth", () => {
    new AuthService({} as DatabaseService);

    expect(mockBearer).toHaveBeenCalledTimes(1);
    expect(mockBetterAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        plugins: [mockBearerPlugin],
      }),
    );
  });

  it("forwards the authorization Bearer header to auth.api.getSession", async () => {
    mockGetSession.mockResolvedValue({
      session: { id: "s1" },
      user: { id: "u1" },
    });
    const service = new AuthService({} as DatabaseService);

    await service.getSession({ authorization: "Bearer test-token" });

    expect(mockGetSession).toHaveBeenCalledTimes(1);
    const [{ headers }] = mockGetSession.mock.calls[0] as [
      { headers: Headers },
    ];
    expect(headers).toBeInstanceOf(Headers);
    expect(headers.get("authorization")).toBe("Bearer test-token");
  });

  it("disables requireEmailVerification when SMTP is not configured", () => {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.REQUIRE_EMAIL_VERIFICATION;

    const service = new AuthService({} as DatabaseService);

    expect(service.requireEmailVerification).toBe(false);
  });

  it("enables requireEmailVerification when SMTP is configured and not disabled", () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_PORT = "465";
    delete process.env.REQUIRE_EMAIL_VERIFICATION;

    const service = new AuthService({} as DatabaseService);

    expect(service.requireEmailVerification).toBe(true);
  });
});
