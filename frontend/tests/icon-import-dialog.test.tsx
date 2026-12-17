import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IconImportDialog } from "@/components/dev/IconImportDialog";
import { IconGallerySurface } from "@/components/dev/IconGallerySurface";
import type { IconImportEntry, IconImportReview } from "@/scripts/icon-import-server.mjs";

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
const fetcher = vi.fn();
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const entry = (overrides: Partial<IconImportEntry> = {}): IconImportEntry => ({
  source: "fresh.svg", status: "new", name: "fresh", category: "actions", usage: "Fresh action", mirrorInRtl: false,
  licenseReview: "", approved: false, warnings: ["Missing embedded license information"], matches: [], duplicates: [], nameConflicts: [], semanticConflict: false,
  preview: "data:image/svg+xml;base64,PHN2Zy8+", ...overrides,
});
const response = (entries = [entry()]): IconImportReview => ({ sessionId: "server-session", expiresAt: "later", entries });
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
function show() {
  vi.stubGlobal("fetch", fetcher);
  const onImported = vi.fn(), onOpenChange = vi.fn();
  const view = render(<IconImportDialog open onOpenChange={onOpenChange} onImported={onImported} />);
  return { ...view, onImported, onOpenChange };
}
async function upload(entries = [entry()]) {
  fetcher.mockResolvedValueOnce(json(response(entries)));
  fireEvent.change(screen.getByLabelText("فایل‌های SVG"), { target: { files: [new File(['<svg/>'], "fresh.svg", { type: "image/svg+xml" })] } });
  await screen.findByRole("region", { name: `بررسی ${entries[0].source}` });
}
function approve() {
  fireEvent.change(screen.getByLabelText(/^بررسی مجوز fresh.svg/), { target: { value: "MIT; source reviewed; permitted usage" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "تأیید این آیکون — fresh.svg" }));
}

it("stages uploaded bytes but previews only validated server responses at the five supported sizes", async () => {
  show(); await upload([entry(), entry({ source: "bad.svg", status: "invalid", error: "Unsafe script", preview: undefined })]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const sent = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(sent).toEqual({ action: "stage", files: [{ filename: "fresh.svg", base64: btoa("<svg/>") }] });
  const valid = screen.getByRole("region", { name: "بررسی fresh.svg" });
  expect(valid.querySelectorAll('[style*="mask"]')).toHaveLength(5);
  expect(valid.querySelector('[aria-label="پیش‌نمایش معتبر fresh.svg"] svg')).toBeNull();
  const invalid = screen.getByRole("region", { name: "بررسی bad.svg" });
  expect(invalid.querySelector('[style*="mask"]')).toBeNull(); expect(within(invalid).getByRole("alert").textContent).toBe("Unsafe script");
  expect(within(valid).getByText(/Missing embedded license/)).toBeTruthy();
});

it("requires license review, selected approval and final explicit confirmation; sends only editable choices once", async () => {
  const view = show(); await upload();
  const review = screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement;
  expect(review.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "تأیید این آیکون — fresh.svg" }));
  expect(review.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^بررسی مجوز fresh.svg/), { target: { value: "MIT reviewed" } });
  fireEvent.change(screen.getByLabelText(/^نام معنایی fresh.svg/), { target: { value: "approvedFresh" } });
  fireEvent.change(screen.getByLabelText("دسته‌بندی fresh.svg"), { target: { value: "status" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "آینه‌سازی در RTL — fresh.svg" }));
  fireEvent.click(review); expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText(/^نام معنایی fresh.svg/)).toBeNull();
  let resolve!: (value: unknown) => void;
  fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const apply = screen.getByRole("button", { name: "تأیید و واردکردن" });
  fireEvent.click(apply); fireEvent.click(apply);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "apply", sessionId: "server-session", confirmed: true, entries: [{
    source: "fresh.svg", name: "approvedFresh", category: "status", usage: "Fresh action", mirrorInRtl: true, licenseReview: "MIT reviewed", approved: true,
  }] });
  resolve(json({ imported: 1, idempotent: false }));
  await waitFor(() => expect(view.onImported).toHaveBeenCalledTimes(1)); expect(view.onOpenChange).toHaveBeenCalledWith(false);
});

it("shows duplicates/conflicts and blocks existing semantic names without allowing file replacement", async () => {
  show(); await upload([entry({ name: "undo", matches: ["/svgs/existing.svg"], duplicates: ["other.svg"], nameConflicts: ["other.svg"] })]);
  approve();
  expect(screen.getByText(/نام معنایی تکراری/)).toBeTruthy();
  expect(screen.getByText(/فایل یکسان یا هم‌هندسه/)).toBeTruthy();
  expect(screen.getByText(/تکرار بین فایل/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^نام معنایی fresh.svg/), { target: { value: "newDistinct" } });
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false);
});

it("preserves editable fields on stale failure and never automatically retries an apply", async () => {
  show(); await upload(); approve(); fireEvent.click(screen.getByRole("button", { name: "بررسی نهایی" }));
  fetcher.mockResolvedValueOnce(json({ error: "طرح کهنه شده؛ دوباره بارگذاری کنید." }, false));
  fireEvent.click(screen.getByRole("button", { name: "تأیید و واردکردن" }));
  await screen.findByRole("alert"); expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "بازگشت به بررسی" }));
  expect((screen.getByLabelText(/^بررسی مجوز fresh.svg/) as HTMLTextAreaElement).value).toContain("MIT;");
});

it("supports multiple file input, rejects oversize files locally and does not render raw upload markup", async () => {
  show(); expect((screen.getByLabelText("فایل‌های SVG") as HTMLInputElement).multiple).toBe(true);
  fireEvent.change(screen.getByLabelText("فایل‌های SVG"), { target: { files: [new File([new Uint8Array(256 * 1024 + 1)], "huge.svg")] } });
  expect((await screen.findByRole("alert")).textContent).toContain("۲۵۶"); expect(fetcher).not.toHaveBeenCalled();
});

it("stages a multi-file batch once and discards the previous plan when new files are selected", async () => {
  show(); await upload();
  fetcher.mockResolvedValueOnce(json(response([entry({ source: "one.svg" }), entry({ source: "two.svg" })])));
  fireEvent.change(screen.getByLabelText("فایل‌های SVG"), { target: { files: [new File(['one'], "one.svg"), new File(['two'], "two.svg")] } });
  await screen.findByRole("region", { name: "بررسی two.svg" });
  expect(screen.queryByRole("region", { name: "بررسی fresh.svg" })).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetcher.mock.calls[1][1].body).files).toEqual([{ filename: "one.svg", base64: btoa("one") }, { filename: "two.svg", base64: btoa("two") }]);
});

it("refreshes the gallery after import and closes the shared dialog", async () => {
  vi.stubGlobal("fetch", fetcher);
  render(<IconGallerySurface purposes={{}} unavailable={false} />);
  fireEvent.click(screen.getByRole("button", { name: "افزودن آیکون" }));
  await upload(); approve(); fireEvent.click(screen.getByRole("button", { name: "بررسی نهایی" }));
  fetcher.mockResolvedValueOnce(json({ imported: 1, idempotent: false }));
  fireEvent.click(screen.getByRole("button", { name: "تأیید و واردکردن" }));
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  expect(screen.getByText("آیکون‌ها وارد شدند؛ گالری به‌روزرسانی شد.")).toBeTruthy();
});
