import "server-only";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { koochIconRegistry } from "@/components/KoochIcon";

export async function resolveIconAsset(name: string): Promise<{ file: string; folder: string }> {
  if (process.env.NODE_ENV !== "development" || process.platform !== "win32") throw new Error("Unavailable");
  if (!Object.hasOwn(koochIconRegistry, name)) throw new Error("Unknown icon");
  const { src } = koochIconRegistry[name as keyof typeof koochIconRegistry];
  if (!/^\/svgs\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.svg$/.test(src)) throw new Error("Invalid asset");
  const root = path.resolve(process.cwd(), "public/svgs");
  const file = path.resolve(root, src.slice("/svgs/".length));
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid path");
  // Inspect every ancestor, including the asset root: reject junctions/symlinks even inside the root.
  let cursor = path.parse(file).root;
  for (const part of file.slice(cursor.length).split(path.sep)) {
    cursor = path.join(cursor, part);
    if ((await lstat(cursor)).isSymbolicLink()) throw new Error("Linked path");
  }
  if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error("Invalid file");
  return { file, folder: path.win32.dirname(file) };
}

export async function readIconFolderPaths(): Promise<Record<string, string>> {
  if (process.env.NODE_ENV !== "development" || process.platform !== "win32") return {};
  const folders: Record<string, string> = {};
  await Promise.all(Object.keys(koochIconRegistry).map(async name => {
    try { folders[name] = (await resolveIconAsset(name)).folder; } catch { /* Disable unavailable assets. */ }
  }));
  return folders;
}
