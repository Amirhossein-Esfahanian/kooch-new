import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IconDeleteDialog } from "@/components/dev/IconDeleteDialog";
import { IconGallerySurface } from "@/components/dev/IconGallerySurface";
import type { IconDeletionReview } from "@/scripts/icon-import-server.mjs";

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
const fetcher = vi.fn();
const review = (extra: Partial<IconDeletionReview> = {}): IconDeletionReview => ({ sessionId: "semantic-session", reviewHash: "server-hash", expiresAt: "later", kind: "deleteSemantic", name: "unusedIcon", src: "/svgs/fixture.svg", sharedAssets: [], references: [], blockers: [], historyDependencies: [], ...extra });
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
function show(result = review()) {
  vi.stubGlobal("fetch", fetcher); fetcher.mockResolvedValueOnce(json(result));
  const onClose = vi.fn(), onChanged = vi.fn();
  return { ...render(<IconDeleteDialog name="unusedIcon" onClose={onClose} onChanged={onChanged} />), onClose, onChanged };
}
async function ask() { fireEvent.click(await screen.findByRole("button", { name: "حذف نام از رجیستری" })); await screen.findByRole("button", { name: "تأیید حذف" }); }

it("loads the server review on demand and shows references, shared assets and rollback blockers", async () => {
  show(review({ references: [{ file: "Usage.tsx", line: 2, kind: "static icon name", text: 'name="unusedIcon"' }], sharedAssets: ["sibling"], historyDependencies: [{ operationId: "op", name: "unusedIcon", createdAt: "today", rolledBack: true }], blockers: [{ file: "Dynamic.tsx", line: 5, reason: "Unknown dependency" }] }));
  await screen.findByText("Usage.tsx:2");
  expect(screen.getByText("sibling")).toBeTruthy(); expect(screen.getByText(/unusedIcon — op/)).toBeTruthy();
  expect(screen.getByText("Unknown dependency")).toBeTruthy();
  expect((screen.getByRole("button", { name: "حذف نام از رجیستری" }) as HTMLButtonElement).disabled).toBe(true);
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: "stageDeletion", name: "unusedIcon" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("keeps physical deletion off by default and requires a distinct review and confirmation after semantic success", async () => {
  const view = show(); await screen.findByText("/svgs/fixture.svg"); await ask();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "انصراف" })); expect(fetcher).toHaveBeenCalledTimes(1);
  await ask(); fetcher.mockResolvedValueOnce(json({ changed: 2, idempotent: false }));
  fireEvent.click(screen.getByRole("button", { name: "تأیید حذف" }));
  await screen.findByText(/نام معنایی حذف شد/); expect(view.onChanged).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "applyDeletion", sessionId: "semantic-session", reviewHash: "server-hash", confirmed: true });
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mockResolvedValueOnce(json(review({ kind: "deleteAsset", sessionId: "physical-session", reviewHash: "asset-hash" })));
  fireEvent.click(screen.getByRole("button", { name: "بررسی جداگانهٔ حذف فایل SVG" }));
  await screen.findByRole("button", { name: "حذف فایل SVG" });
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ action: "stageAssetDeletion", sessionId: "semantic-session" });
  expect(fetcher).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole("button", { name: "حذف فایل SVG" })); await screen.findByRole("button", { name: "تأیید حذف" });
  fetcher.mockResolvedValueOnce(json({ changed: 1, idempotent: false })); fireEvent.click(screen.getByRole("button", { name: "تأیید حذف" }));
  await screen.findByText(/فایل SVG پس از بررسی/); expect(view.onChanged).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual({ action: "applyDeletion", sessionId: "physical-session", reviewHash: "asset-hash", confirmed: true });
  expect(view.onClose).not.toHaveBeenCalled();
});

it("blocks duplicate applies while pending and keeps a stale error without automatic retry", async () => {
  const view = show(); await screen.findByText("/svgs/fixture.svg"); await ask();
  let resolve!: (value: unknown) => void; fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const button = screen.getByRole("button", { name: "تأیید حذف" }); fireEvent.click(button); fireEvent.click(button);
  expect(fetcher).toHaveBeenCalledTimes(2); resolve(json({ error: "طرح کهنه شده است." }, false));
  expect((await screen.findByRole("alert")).textContent).toContain("طرح کهنه");
  expect(view.onChanged).not.toHaveBeenCalled(); expect(screen.queryByText(/نام معنایی حذف شد/)).toBeNull();
});

it("ignores a late review after scope changes", async () => {
  vi.stubGlobal("fetch", fetcher); let resolve!: (value: unknown) => void; fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const props = { onClose: vi.fn(), onChanged: vi.fn() }, view = render(<IconDeleteDialog name="old" {...props} />);
  fetcher.mockResolvedValueOnce(json(review({ name: "different", src: "/svgs/different.svg" })));
  view.rerender(<IconDeleteDialog name="different" {...props} />); await screen.findByText("/svgs/different.svg");
  resolve(json(review())); await waitFor(() => expect(screen.queryByText("/svgs/fixture.svg")).toBeNull());
});

it("integrates deletion into the real gallery without preparing plans or refreshing until requested", async () => {
  vi.stubGlobal("fetch", fetcher); render(<IconGallerySurface purposes={{}} unavailable={false} />);
  expect(fetcher).not.toHaveBeenCalled(); fetcher.mockResolvedValueOnce(json(review()));
  fireEvent.click(screen.getByRole("button", { name: "حذف آیکون undo" })); await screen.findByText("/svgs/fixture.svg");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: "stageDeletion", name: "undo" });
  expect(mocks.refresh).not.toHaveBeenCalled(); await ask(); fetcher.mockResolvedValueOnce(json({ changed: 2, idempotent: false }));
  fireEvent.click(screen.getByRole("button", { name: "تأیید حذف" })); await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
});
