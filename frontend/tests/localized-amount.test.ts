import { describe, expect, it } from "vitest";
import {
  formatLocalizedAmount,
  parseLocalizedAmount,
  rawLocalizedAmount,
  normalizeLocalizedAmount,
} from "@/lib/localized-amount";

describe("localized amount formatting", () => {
  it("formats editable amounts with Persian digits and three-digit grouping", () => {
    expect(formatLocalizedAmount("1234567")).toBe("۱٬۲۳۴٬۵۶۷");
  });

  it("accepts Persian and Arabic digits and exposes a separator-free backend value", () => {
    expect(parseLocalizedAmount("۱٬۲۳۴٬۵۶۷")).toBe(1_234_567);
    expect(rawLocalizedAmount("١,٢٣٤,٥٦٧")).toBe("1234567");
  });

  it("keeps an empty input empty", () => {
    expect(formatLocalizedAmount("")).toBe("");
    expect(rawLocalizedAmount(" ")).toBe("");
  });

  it.each([
    ["-1234567.50", "-۱٬۲۳۴٬۵۶۷٫۵۰"],
    ["1234.", "۱٬۲۳۴٫"],
    ["0", "۰"],
    ["-", "-"],
    ["299.999", "۲۹۹٫۹۹۹"],
  ])("preserves editable signs and precision without rounding: %s", (raw, display) => {
    expect(formatLocalizedAmount(raw, { preserveDecimals: true })).toBe(display);
    expect(normalizeLocalizedAmount(display)).toBe(raw);
  });

  it("normalizes Persian and Arabic notation without silently correcting invalid input", () => {
    expect(normalizeLocalizedAmount("−١٬٢٣٤٫٥٠")).toBe("-1234.50");
    expect(normalizeLocalizedAmount("--۱٫۲٫۳")).toBe("--1.2.3");
    expect(normalizeLocalizedAmount("۱۲bad")).toBe("12bad");
  });
});
