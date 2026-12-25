import { describe, it, expect, afterEach } from "vitest";
import { isAllowedOrigin } from "../src/middleware/originGuard.js";

describe("isAllowedOrigin", () => {
  afterEach(() => {
    delete process.env.CORS_ORIGIN;
  });

  it("allows requests without an Origin header (curl, scripts, health probes)", () => {
    expect(isAllowedOrigin(undefined)).toBe(true);
  });

  it("allows local dev and Electron origins", () => {
    expect(isAllowedOrigin("http://localhost:3000")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:3001")).toBe(true);
    expect(isAllowedOrigin("https://localhost:3443")).toBe(true);
  });

  it("rejects arbitrary websites, look-alike hosts and opaque origins", () => {
    expect(isAllowedOrigin("https://evil.example")).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.example")).toBe(false);
    expect(isAllowedOrigin("http://127.0.0.1.evil.example:3000")).toBe(false);
    expect(isAllowedOrigin("file://")).toBe(false);
    expect(isAllowedOrigin("null")).toBe(false);
  });

  it("honours extra origins listed in CORS_ORIGIN", () => {
    process.env.CORS_ORIGIN = "https://my-tutor.example, https://other.example";
    expect(isAllowedOrigin("https://my-tutor.example")).toBe(true);
    expect(isAllowedOrigin("https://other.example")).toBe(true);
    expect(isAllowedOrigin("https://nope.example")).toBe(false);
  });
});
