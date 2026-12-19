import "server-only";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { koochIconRegistry } from "@/components/KoochIcon";

export type IconGalleryPurposeData = {
  purposes: Record<string, string>;
  unavailable: boolean;
  folderPaths?: Record<string, string>;
};

// Only disclose verified local asset directories on the development page.
export async function readIconGalleryFolderPaths(): Promise<Record<string, string>> {
  if (process.env.NODE_ENV !== "development" || process.platform !== "win32") return {};
  const folders: Record<string, string> = {};
  try {
    const root = await realpath(path.resolve(process.cwd(), "public/svgs"));
    await Promise.all(Object.entries(koochIconRegistry).map(async ([name, icon]) => {
      try {
        if (!icon.src.startsWith("/svgs/") || !icon.src.endsWith(".svg")) return;
        const file = await realpath(path.resolve(root, icon.src.slice("/svgs/".length)));
        const relative = path.relative(root, file);
        if (relative.startsWith("..") || path.isAbsolute(relative) || !(await stat(file)).isFile()) return;
        folders[name] = path.win32.dirname(file);
      } catch { /* Missing or inaccessible files have no copyable directory. */ }
    }));
  } catch { /* An unavailable development asset root disables the action. */ }
  return folders;
}

// Usage prose already lives in the managed documentation inventory, not a second registry.
export function parseIconGalleryPurposes(markdown: string): Record<string, string> {
  const start = markdown.indexOf("<!-- icons:inventory:start -->");
  const end = markdown.indexOf("<!-- icons:inventory:end -->", start);
  if (start < 0 || end < 0) throw new Error("Icon inventory unavailable");
  const purposes: Record<string, string> = {};
  for (const line of markdown.slice(start, end).split(/\r?\n/)) {
    const cells = line.split("|").map(cell => cell.trim());
    const name = cells[1]?.match(/^`([a-z][a-zA-Z0-9]*)`$/)?.[1];
    if (!name || ![7, 8].includes(cells.length)) continue;
    purposes[name] = cells[5].replace(/`([^`]+)`/g, "$1").replaceAll("**", "")
      .replaceAll("&#124;", "|").replaceAll("&lt;", "<");
  }
  return purposes;
}

export async function readIconGalleryPurposes(): Promise<IconGalleryPurposeData> {
  if (process.env.NODE_ENV !== "development") return { purposes: {}, unavailable: true };
  try {
    const markdown = await readFile(path.resolve(process.cwd(), "../docs/KoochIcons.md"), "utf8");
    return { purposes: parseIconGalleryPurposes(markdown), unavailable: false };
  } catch {
    return { purposes: {}, unavailable: true };
  }
}
