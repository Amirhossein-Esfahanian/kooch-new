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
export type IconEditChoice = Pick<IconImportChoice, "name" | "category" | "usage" | "mirrorInRtl" | "licenseReview">;
export type IconMetadata = IconEditChoice & { src: string };
export type IconEditReview = {
  sessionId: string; expiresAt: string; reviewHash: string; before: IconMetadata; after: IconMetadata; preview: string;
  references: { file: string; line: number; kind: string; text: string }[];
  blockers: { file: string; line: number; reason: string }[];
  affectedFiles: string[];
};
export type IconAssetReview = {
  sessionId: string; expiresAt: string; reviewHash: string; kind: "replacement" | "rollback";
  before: IconMetadata; after: IconMetadata; beforePreview: string; afterPreview: string;
  operationId: string; noChange: boolean; licenseReview: string;
  references: IconEditReview["references"]; unresolved: IconEditReview["blockers"]; sharedAssets: string[];
};
export type IconReplacementInfo = { metadata: IconMetadata; preview: string; rollbackAvailable: boolean; assetLicenseReview: string | null };
export type IconDeletionReview = {
  sessionId: string; expiresAt: string; reviewHash: string; kind: "deleteSemantic" | "deleteAsset";
  name: string; src: string; sharedAssets: string[]; references: IconEditReview["references"]; blockers: IconEditReview["blockers"];
  historyDependencies: { operationId: string; name: string; createdAt: string; rolledBack: boolean }[];
};
export type IconImportService = {
  stage(files: { filename: string; base64: string }[], owner: string): IconImportReview;
  apply(id: string, choices: IconImportChoice[], confirmed: boolean, owner: string): IconImportResult;
  metadata(name: string): { metadata: IconMetadata; preview: string };
  stageEdit(originalName: string, choice: IconEditChoice, owner: string): IconEditReview;
  applyEdit(id: string, reviewHash: string, confirmed: boolean, owner: string): { changed: number; idempotent: boolean };
  replacementInfo(name: string, owner: string): IconReplacementInfo;
  stageReplacement(name: string, file: { filename: string; base64: string }, licenseReview: string, owner: string): IconAssetReview;
  stageRollback(name: string, owner: string): IconAssetReview;
  applyAsset(id: string, reviewHash: string, confirmed: boolean, owner: string): { operationId: string; changed: number; idempotent: boolean };
  stageDeletion(name: string, owner: string): IconDeletionReview;
  stageAssetDeletion(semanticSession: string, owner: string): IconDeletionReview;
  applyDeletion(id: string, reviewHash: string, confirmed: boolean, owner: string): { changed: number; idempotent: boolean };
};
export declare class IconImportError extends Error { status: number; constructor(status: number, message: string); }
export declare function createIconImportService(options: { root: string; stagingRoot?: string; now?: () => number }): IconImportService;
