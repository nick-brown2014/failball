import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/app/tokens.css", import.meta.url), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]));

function luminance(hex: string) {
  const rgb = hex.slice(1).match(/../g)!.map((value) => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

function contrast(foreground: string, background: string) {
  const values = [luminance(tokens[foreground]), luminance(tokens[background])].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

describe("Sunday Blooper Reel contrast contract", () => {
  for (const foreground of ["ink", "ink-secondary", "ink-muted", "accent-ink"]) {
    for (const background of ["surface-paper", "surface-canvas", "surface-muted", "surface-chalk"]) {
      it(`${foreground} on ${background} meets WCAG AA for normal text`, () => {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  for (const status of ["scheduled", "provisional", "final", "corrected", "danger"]) {
    it(`${status} state text meets WCAG AA`, () => {
      expect(contrast(`status-${status}-ink`, `status-${status}-surface`)).toBeGreaterThanOrEqual(4.5);
    });
  }
  for (const background of ["accent", "accent-hover"]) {
    it(`ink on ${background} meets WCAG AA`, () => {
      expect(contrast("ink", background)).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("control borders and focus indicators meet non-text contrast on paper", () => {
    expect(contrast("border-control", "surface-paper")).toBeGreaterThanOrEqual(3);
    expect(contrast("focus-ring", "surface-paper")).toBeGreaterThanOrEqual(3);
  });
  it("inverse surface text stays readable", () => {
    expect(contrast("ink-inverse-muted", "ink")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("ink-inverse-muted", "surface-inverse-raised")).toBeGreaterThanOrEqual(4.5);
  });
});
