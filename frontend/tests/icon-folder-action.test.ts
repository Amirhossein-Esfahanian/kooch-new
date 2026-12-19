import path from "node:path";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { resolveIconAsset, readIconFolderPaths } from "@/components/dev/icon-asset-location";
import { handleIconFolderRequest } from "@/components/dev/icon-folder-handler";
import * as route from "@/app/dev/icons/folder/route";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ lstat: vi.fn(), realpath: vi.fn(), stat: vi.fn(), spawn: vi.fn() }));
vi.mock("node:fs/promises", () => ({ ...mocks, readFile: vi.fn(), default: { ...mocks, readFile: vi.fn() } }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn, default: { spawn: mocks.spawn } }));
vi.mock("@/components/KoochIcon", () => ({ koochIconRegistry: {
  valid: { src: "/svgs/nested/icon.svg" }, missing: { src: "/svgs/missing.svg" },
  traversal: { src: "/svgs/../outside.svg" }, linked: { src: "/svgs/linked/icon.svg" },
} }));
const request = (body: object, headers: Record<string, string> = {}) => new Request("http://localhost:3000/dev/icons/folder", {
  method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", "x-kooch-icon-import": "1", ...headers },
  body: JSON.stringify(body),
});
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("SystemRoot", "C:\\Windows");
  vi.spyOn(process, "platform", "get").mockReturnValue("win32");
  mocks.lstat.mockImplementation(async (file: string) => {
    if (file.endsWith("missing.svg")) throw new Error("missing");
    return { isSymbolicLink: () => path.basename(file) === "linked", isFile: () => file.endsWith(".svg") };
  });
  mocks.realpath.mockImplementation(async (file: string) => file);
  mocks.stat.mockResolvedValue({ isFile: () => true });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it("accepts actual NextRequest normalization for folder copy/open and preserves Explorer fallback", async () => {
  const headers = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-kooch-icon-import": "1", "x-forwarded-host": "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "http", "sec-fetch-site": "same-origin" };
  const actual = (action: string) => new NextRequest("http://127.0.0.1:3000/dev/icons/folder", { method: "POST", headers, body: JSON.stringify({ action, name: "valid" }) });
  const launch = vi.fn().mockRejectedValue(new Error("Explorer unavailable"));
  const copy = await handleIconFolderRequest(actual("copy"), launch);
  expect(copy.status).toBe(200);
  expect(await copy.json()).toEqual({ folderPath: path.win32.dirname(path.resolve("public/svgs/nested/icon.svg")) });
  expect(launch).not.toHaveBeenCalled();
  const open = await handleIconFolderRequest(actual("open"), launch);
  expect(open.status).toBe(200); expect((await open.json()).opened).toBe(false);
  expect(launch).toHaveBeenCalledOnce();
  expect((await handleIconFolderRequest(new NextRequest("http://127.0.0.1:3000/dev/icons/folder", { method: "GET", headers }), launch)).status).toBe(405);
});

it("returns a copy fallback when Explorer emits a real process launch error", async () => {
  mocks.spawn.mockImplementation(() => ({ once: (event: string, callback: (error: Error) => void) => { if (event === "error") queueMicrotask(() => callback(new Error("ENOENT"))); } }));
  const response = await handleIconFolderRequest(request({ name: "valid", action: "open" }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ opened: false, folderPath: path.win32.dirname(path.resolve("public/svgs/nested/icon.svg")), error: "باز کردن پوشه ممکن نشد." });
});

it("resolves the registered real SVG directory only and disables missing, linked and traversal assets", async () => {
  const file = path.resolve("public/svgs/nested/icon.svg");
  expect(await resolveIconAsset("valid")).toEqual({ file, folder: path.win32.dirname(file) });
  expect(await readIconFolderPaths()).toEqual({ valid: path.win32.dirname(file) });
  for (const name of ["missing", "traversal", "linked", "constructor", "../anything"]) await expect(resolveIconAsset(name)).rejects.toThrow();
  mocks.realpath.mockResolvedValue(path.resolve("../outside.svg"));
  await expect(resolveIconAsset("valid")).rejects.toThrow();
});

it.each(["production", "test", ""])("returns 404 for all methods outside Development (%s)", async environment => {
  vi.stubEnv("NODE_ENV", environment);
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const)
    expect((await route[method](new Request("http://localhost:3000/dev/icons/folder", { method }))).status).toBe(404);
  expect((await handleIconFolderRequest(request({ name: "valid", action: "open" }))).status).toBe(404);
  expect(mocks.spawn).not.toHaveBeenCalled(); expect(mocks.lstat).not.toHaveBeenCalled();
});

it("reuses origin, host, Fetch Metadata and loopback guards before accessing files or launching", async () => {
  const rejectedHeaders: Record<string, string>[] = [{ origin: "https://bad.example" }, { host: "evil.example" }, { "x-kooch-icon-import": "0" }, { "x-forwarded-for": "192.0.2.1" }, { "sec-fetch-site": "cross-site" }];
  for (const headers of rejectedHeaders)
    expect((await handleIconFolderRequest(request({ name: "valid", action: "open" }, headers))).status).toBe(403);
  const remote = new Request("http://evil.example/dev/icons/folder", { method: "POST", headers: { host: "evil.example", origin: "http://evil.example", "x-kooch-icon-import": "1" } });
  expect((await handleIconFolderRequest(remote)).status).toBe(403);
  expect(mocks.lstat).not.toHaveBeenCalled(); expect(mocks.spawn).not.toHaveBeenCalled();
});

it("rejects extra paths, commands, unknown names and invalid bodies without launching", async () => {
  for (const body of [{ name: "valid", action: "open", path: "C:\\private" }, { name: "valid", action: { toString: 1 } }, { name: "valid", action: "cmd.exe" }, { name: "../private", action: "open" }, { name: "missing", action: "open" }, { name: "linked", action: "open" }])
    expect((await handleIconFolderRequest(request(body))).status).toBe(400);
  expect(mocks.spawn).not.toHaveBeenCalled();
});

it("copies without launching, launches only the validated file and returns a copy fallback on launch failure", async () => {
  const launch = vi.fn().mockResolvedValue(undefined);
  const folder = path.win32.dirname(path.resolve("public/svgs/nested/icon.svg"));
  expect(await (await handleIconFolderRequest(request({ name: "valid", action: "copy" }), launch)).json()).toEqual({ folderPath: folder });
  expect(launch).not.toHaveBeenCalled();
  expect(await (await handleIconFolderRequest(request({ name: "valid", action: "open" }), launch)).json()).toEqual({ folderPath: folder, opened: true });
  expect(launch).toHaveBeenCalledExactlyOnceWith(path.resolve("public/svgs/nested/icon.svg"));
  launch.mockRejectedValueOnce(new Error("unavailable"));
  expect(await (await handleIconFolderRequest(request({ name: "valid", action: "open" }), launch)).json()).toMatchObject({ folderPath: folder, opened: false });
});

it("uses a server-selected Explorer executable and separate arguments with no shell", async () => {
  const unref = vi.fn();
  mocks.spawn.mockImplementation(() => ({ unref, once: (event: string, callback: () => void) => { if (event === "spawn") queueMicrotask(callback); } }));
  const response = await handleIconFolderRequest(request({ name: "valid", action: "open" }));
  expect((await response.json()).opened).toBe(true);
  expect(mocks.spawn).toHaveBeenCalledExactlyOnceWith(path.join("C:\\Windows", "explorer.exe"), ["/select,", path.resolve("public/svgs/nested/icon.svg")], { shell: false, windowsHide: true, stdio: "ignore" });
  expect(unref).toHaveBeenCalledOnce();
});
