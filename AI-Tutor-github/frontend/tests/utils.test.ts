import { describe, it, expect } from "vitest";
import { cn, modeLabel, modeColor, formatRuntime } from "../src/lib/utils";

describe("frontend utils", () => {
  it("merges Tailwind classes cleanly with cn", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
    expect(cn("text-red-500", false && "hidden", "font-bold")).toBe("text-red-500 font-bold");
  });

  it("returns human-readable labels for tutor modes", () => {
    expect(modeLabel("chat")).toBe("Chat");
    expect(modeLabel("sandbox")).toBe("Sandbox");
    expect(modeLabel("test")).toBe("Assessment");
    expect(modeLabel(undefined)).toBe("idle");
  });

  it("returns appropriate highlight classes for tutor modes", () => {
    expect(modeColor("chat")).toContain("var(--color-blue)");
    expect(modeColor("sandbox")).toContain("var(--color-gold)");
    expect(modeColor("test")).toContain("var(--color-error)");
  });

  it("formats runtime duration accurately", () => {
    expect(formatRuntime(45)).toBe("45ms");
    expect(formatRuntime(1500)).toBe("1.5s");
  });
});
