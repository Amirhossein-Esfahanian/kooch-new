import fs from 'node:fs';
import path from 'node:path';

export const historyFile = ctx => path.join(ctx.root, '.kooch-dev-icons', 'replacements.json');
export const historyJson = history => JSON.stringify(history, null, 2) + '\n';
export function readReplacementHistory(ctx) {
  const file = historyFile(ctx), directory = path.dirname(file);
  if (fs.existsSync(directory) && (fs.lstatSync(directory).isSymbolicLink() || fs.realpathSync(directory) !== directory)) throw new Error('Invalid replacement history directory');
  if (!fs.existsSync(file)) return { version: 1, revision: 0, records: [] };
  if (fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 2 * 1024 * 1024) throw new Error('Invalid replacement history');
  const history = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (history.version !== 1 || !Number.isSafeInteger(history.revision) || history.revision < 0 || !Array.isArray(history.records) || history.records.length > 200) throw new Error('Invalid replacement history');
  const ids = new Set();
  for (const record of history.records) {
    if (!/^[a-f0-9]{48}$/.test(record.id) || ids.has(record.id) || !/^[a-f0-9]{64}$/.test(record.ownerHash) ||
      !Number.isSafeInteger(record.revision) || record.revision < 1 || record.revision > history.revision || typeof record.rolledBack !== 'boolean' ||
      typeof record.licenseReview !== 'string' || !record.licenseReview.trim() || record.licenseReview.length > 2000 || !Number.isFinite(Date.parse(record.createdAt)) ||
      !/^[a-f0-9]{64}$/.test(record.registryHash) || !/^[a-f0-9]{64}$/.test(record.docsHash) ||
      !/^[a-f0-9]{64}$/.test(record.beforeAssetHash) || !/^[a-f0-9]{64}$/.test(record.afterAssetHash)) throw new Error('Invalid replacement record');
    ids.add(record.id);
    for (const metadata of [record.before, record.after]) {
      if (!metadata || !/^[a-z][a-zA-Z0-9]*$/.test(metadata.name) || metadata.name !== record.name ||
        !/^\/svgs\/[a-z0-9/-]+\.svg$/.test(metadata.src) || metadata.src.includes('..') || typeof metadata.mirrorInRtl !== 'boolean' ||
        !['actions', 'controls', 'navigation', 'status', 'files'].includes(metadata.category) || typeof metadata.usage !== 'string' || typeof metadata.licenseReview !== 'string') throw new Error('Invalid replacement mapping');
    }
  }
  return history;
}

// Every cooperating writer advances the revision once a replacement journal exists.
// Invoked under icons.mjs's shared publication lock, as part of the same rollback set.
export function addIconRevisionWrite(ctx, writes) {
  const file = historyFile(ctx);
  if (!writes.length || writes.some(write => write.file === file) || !fs.existsSync(file)) return;
  const before = fs.readFileSync(file), history = readReplacementHistory(ctx);
  history.revision++;
  writes.push({ file, before, bytes: Buffer.from(historyJson(history)) });
}
