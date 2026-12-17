export type IconImportChoice = {
  source: string;
  approved: boolean;
  name: string;
  category: "actions" | "controls" | "navigation" | "status" | "files";
  usage: string;
  mirrorInRtl: boolean;
  licenseReview: string;
};
export type IconImportEntry = IconImportChoice & {
  status: "new" | "reuse" | "filename-conflict" | "invalid";
  preview?: string;
  error?: string;
  warnings: string[];
  matches: string[];
  matchType?: "exact" | "geometry" | null;
  duplicates: string[];
  nameConflicts: string[];
  semanticConflict: boolean;
};
export type IconImportReview = { sessionId: string; expiresAt: string; entries: IconImportEntry[] };
export type IconImportResult = { imported: number; reused?: number; registered?: number; idempotent: boolean };
export type IconImportService = {
  stage(files: { filename: string; base64: string }[], owner: string): IconImportReview;
  apply(id: string, choices: IconImportChoice[], confirmed: boolean, owner: string): IconImportResult;
};
export declare class IconImportError extends Error { status: number; constructor(status: number, message: string); }
export declare function createIconImportService(options: { root: string; stagingRoot?: string; now?: () => number }): IconImportService;
