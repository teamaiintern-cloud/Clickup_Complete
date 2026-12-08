import {
  MARKETING_ALIASES,
  MARKETING_ROUTES,
  normalizeMarketingPath,
} from "@/lib/marketing-routes";

describe("Phase 6 Marketing Website Merge Manifest", () => {
  test("includes root / and key marketing routes while excluding backend auth routes", () => {
    expect(MARKETING_ROUTES.size).toBeGreaterThanOrEqual(1500);
    expect(MARKETING_ROUTES.has("/")).toBe(true);
    expect(MARKETING_ROUTES.has("/pricing")).toBe(true);
    expect(MARKETING_ROUTES.has("/events")).toBe(true);
    expect(MARKETING_ROUTES.has("/features/chat")).toBe(true);
    expect(MARKETING_ROUTES.has("/blog")).toBe(true);
    expect(MARKETING_ROUTES.has("/ai-solutions/certified-agents")).toBe(true);
    expect(MARKETING_ROUTES.has("/compare/slack-vs-clickup")).toBe(true);

    // Backend auth & reserved routes must NEVER be in marketing manifest
    expect(MARKETING_ROUTES.has("/login")).toBe(false);
    expect(MARKETING_ROUTES.has("/signin")).toBe(false);
    expect(MARKETING_ROUTES.has("/signup")).toBe(false);
    expect(MARKETING_ROUTES.has("/register")).toBe(false);
    expect(MARKETING_ROUTES.has("/404")).toBe(false);
  });

  test("preserves serve.js aliases and normalizes trailing slashes", () => {
    expect(MARKETING_ALIASES.get("/enterprise")).toBe("/plans/enterprise");
    expect(MARKETING_ALIASES.get("/contact-sales")).toBe("/contact/contact-sales");
    expect(MARKETING_ALIASES.get("/solutions")).toBe("/teams");

    expect(normalizeMarketingPath("/")).toBe("/");
    expect(normalizeMarketingPath("/Pricing/")).toBe("/pricing");
    expect(normalizeMarketingPath("/features/chat///")).toBe("/features/chat");
  });
});
