import { afterEach, expect, it, vi } from "vitest";
import path from "node:path";
import { readIconGalleryFolderPaths } from "@/components/dev/icon-gallery-data";

const mocks = vi.hoisted(() => ({ realpath: vi.fn(), stat: vi.fn() }));
vi.mock("node:fs/promises", () => ({ ...mocks, readFile: vi.fn(), default: { ...mocks, readFile: vi.fn() } }));
vi.mock("@/components/KoochIcon", () => ({ koochIconRegistry: {
  valid: { src: "/svgs/nested/icon.svg" }, missing: { src: "/svgs/missing.svg" },
  escaped: { src: "/svgs/../outside.svg" }, linked: { src: "/svgs/link.svg" },
} }));
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it("resolves only existing in-root SVG files and returns their Windows parent directories", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.spyOn(process, "platform", "get").mockReturnValue("win32");
  const root = path.resolve(process.cwd(), "public/svgs");
  mocks.realpath.mockImplementation(async (file: string) => {
    if (file.endsWith("missing.svg")) throw new Error("missing");
    if (file.endsWith("link.svg")) return path.resolve(root, "../outside.svg");
    return file;
  });
  mocks.stat.mockResolvedValue({ isFile: () => true });
  expect(await readIconGalleryFolderPaths()).toEqual({ valid: path.win32.dirname(path.resolve(root, "nested/icon.svg")) });
});

it("does not expose paths or inspect files outside Development", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(await readIconGalleryFolderPaths()).toEqual({});
  expect(mocks.realpath).not.toHaveBeenCalled();
});
