import { toLatinDigits, toPersianDigits } from "@/lib/persian-digits";

/** Normalize notation only; leave invalid signs and precision for form validation. */
export function normalizeLocalizedAmount(value: string) {
  return toLatinDigits(value).trim()
    .replace(/[,٬]/g, "")
    .replace(/٫/g, ".")
    .replace(/−/g, "-");
}

export function parseLocalizedAmount(value: string) {
  const normalized = toLatinDigits(value).replace(/[^0-9]/g, "");
  if (!normalized) return null;

  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function formatLocalizedAmount(
  value: string | number | null | undefined,
  options: { preserveDecimals?: boolean } = {},
) {
  if (value === null || value === undefined || value === "") return "";
  if (options.preserveDecimals) {
    const raw = normalizeLocalizedAmount(String(value));
    if (!/^[+-]?\d*(?:\.\d*)?$/.test(raw)) return toPersianDigits(raw);
    const [whole, fraction] = raw.split(".");
    // Format the text without rounding, dropping a sign or losing trailing decimals.
    return toPersianDigits(whole.replace(/\B(?=(\d{3})+(?!\d))/g, "٬") +
      (fraction === undefined ? "" : `٫${fraction}`));
  }
  const parsed =
    typeof value === "number" ? value : parseLocalizedAmount(value);
  if (parsed === null || !Number.isFinite(parsed)) return "";

  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(
    parsed,
  );
}

export function rawLocalizedAmount(value: string) {
  const parsed = parseLocalizedAmount(value);
  return parsed === null ? "" : String(parsed);
}
