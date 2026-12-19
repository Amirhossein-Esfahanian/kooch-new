import "server-only";
import { spawn } from "node:child_process";
import path from "node:path";
import { stat } from "node:fs/promises";
import { iconImportAccess, boundedJson } from "./icon-import-handler";
import { resolveIconAsset } from "./icon-asset-location";

async function openExplorer(file: string): Promise<void> {
  const windows = process.env.SystemRoot;
  if (process.platform !== "win32" || !windows || !path.win32.isAbsolute(windows)) throw new Error("Unavailable");
  const executable = path.join(windows, "explorer.exe");
  if (!(await stat(executable)).isFile()) throw new Error("Missing Explorer");
  await new Promise<void>((resolve, reject) => {
    // Never use PATH lookup, a shell, or browser-provided process arguments.
    const child = spawn(executable, ["/select,", file], { shell: false, windowsHide: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

export async function handleIconFolderRequest(request: Request, launch = openExplorer): Promise<Response> {
  const denied = iconImportAccess(request); if (denied) return denied;
  const reply = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST") return new Response(null, { status: 405 });
  let data: unknown;
  try { data = await boundedJson(request); } catch { return reply({ error: "درخواست معتبر نیست." }, 400); }
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).sort().join(",") !== "action,name") return reply({ error: "مسیر یا فرمان دلخواه مجاز نیست." }, 400);
  const { name, action } = data as Record<string, unknown>;
  if (typeof name !== "string" || name.length > 100 || typeof action !== "string" || !["copy", "open"].includes(action)) return reply({ error: "عملیات معتبر نیست." }, 400);
  try {
    const { file, folder } = await resolveIconAsset(name);
    if (action === "copy") return reply({ folderPath: folder });
    try { await launch(file); return reply({ folderPath: folder, opened: true }); }
    catch { return reply({ folderPath: folder, opened: false, error: "باز کردن پوشه ممکن نشد." }); }
  } catch { return reply({ error: "مسیر معتبر فایل آیکون در دسترس نیست." }, 400); }
}
