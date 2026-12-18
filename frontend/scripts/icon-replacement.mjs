import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { files, readRegistry, updateDocs, inspectSvg, validate, publishIconPlan } from './icons.mjs';
import { state as iconState, readIconMetadata, editRegistry } from './icon-edit.mjs';
import { iconReferenceFiles, scanIconReferences } from './icon-references.mjs';
import { historyFile, historyJson, readReplacementHistory } from './icon-replacement-history.mjs';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const key = (ctx, file) => path.relative(ctx.root, file).replaceAll('\\', '/');
const latest = (history, name) => history.records.findLast(record => record.name === name);
export function state(ctx, source) {
  const journal = historyFile(ctx);
  readReplacementHistory(ctx);
  return { ...iconState(ctx), [key(ctx, journal)]: fs.existsSync(journal) ? hash(fs.readFileSync(journal)) : null,
    ...(source ? { stagedUpload: hash(fs.readFileSync(source)) } : {}) };
}
function rollbackRecord(ctx, name, ownerHash) {
  const history = readReplacementHistory(ctx), record = latest(history, name);
  assert(record && record.ownerHash === ownerHash && !record.rolledBack, 'No owned replacement to restore');
  assert(history.revision === record.revision && hash(fs.readFileSync(ctx.registry)) === record.registryHash && hash(fs.readFileSync(ctx.docs)) === record.docsHash, 'Stale replacement: intervening operation');
  assert(json(readIconMetadata(ctx, name).metadata) === json(record.after), 'Stale replacement mapping');
  assert(hash(fs.readFileSync(path.join(ctx.target, record.before.src.slice(6)))) === record.beforeAssetHash &&
    hash(fs.readFileSync(path.join(ctx.target, record.after.src.slice(6)))) === record.afterAssetHash, 'Stale replacement asset');
  return { history, record };
}
export function replacementInfo(ctx, name, ownerHash) {
  const current = readIconMetadata(ctx, name), history = readReplacementHistory(ctx), record = latest(history, name);
  const assetReview = history.records.findLast(item => item.name === name && !item.rolledBack && item.after.src === current.metadata.src);
  return { ...current, rollbackAvailable: Boolean(record && record.ownerHash === ownerHash && !record.rolledBack),
    assetLicenseReview: assetReview?.licenseReview ?? null };
}
function dependencies(ctx, metadata) {
  const inputs = Object.fromEntries(iconReferenceFiles(ctx).map(file => [file, fs.readFileSync(file, 'utf8')]));
  const scan = scanIconReferences(ctx, metadata.name, metadata.name, metadata.src, inputs);
  assert(scan.references.length + scan.blockers.length <= 10000, 'Dependency scan limit exceeded');
  return { references: scan.references, unresolved: scan.blockers, sharedAssets: Object.entries(readRegistry(inputs[ctx.registry]).entries)
    .filter(([name, entry]) => name !== metadata.name && entry.src === metadata.src).map(([name]) => name) };
}
function finish(ctx, baseline, record, history, kind, before, after, beforePreview, afterPreview, source) {
  const registry = editRegistry(fs.readFileSync(ctx.registry, 'utf8'), before.name, after);
  // Semantic metadata is unchanged; replacement-specific licensing stays on its operation.
  const docs = updateDocs(fs.readFileSync(ctx.docs, 'utf8'), readRegistry(registry).entries, {});
  if (kind === 'replacement') { record.registryHash = hash(registry); record.docsHash = hash(docs); }
  const entry = { before, after, operationId: record.id, noChange: before.src === after.src, licenseReview: record.licenseReview,
    ...dependencies(ctx, before), beforePreview, afterPreview };
  assert(json(state(ctx, source)) === json(baseline), 'Stale replacement review');
  const plan = { version: 1, kind, approved: false, baseline, entries: [entry], history, registry, docs, source };
  return { ...plan, reviewHash: hash(json(plan)) };
}
export function createReplacementPlan(ctx, name, source, licenseReview, ownerHash, { operationId = crypto.randomBytes(24).toString('hex'), createdAt = new Date().toISOString() } = {}) {
  assert(typeof licenseReview === 'string' && licenseReview.trim() && licenseReview.length <= 2000, 'Replacement license review required');
  const baseline = state(ctx, source); validate(ctx);
  const { metadata: before, preview } = readIconMetadata(ctx, name), bytes = fs.readFileSync(source), inspected = inspectSvg(bytes);
  const history = readReplacementHistory(ctx);
  assert(history.records.length < 200, 'Replacement history full');
  const match = files(ctx.target).filter(file => /^[a-z0-9/-]+\.svg$/.test(path.relative(ctx.target, file).replaceAll('\\', '/')))
    .find(file => hash(fs.readFileSync(file)) === inspected.hash);
  const src = match ? '/svgs/' + path.relative(ctx.target, match).replaceAll('\\', '/') : `/svgs/icon-${inspected.hash}.svg`;
  const destination = path.join(ctx.target, src.slice(6));
  assert(!fs.existsSync(destination) || fs.readFileSync(destination).equals(bytes), 'Replacement asset conflict');
  const after = { ...before, src };
  history.revision++;
  const record = { id: operationId, name, ownerHash, createdAt, before, after, licenseReview, revision: history.revision, rolledBack: false,
    beforeAssetHash: hash(fs.readFileSync(path.join(ctx.target, before.src.slice(6)))), afterAssetHash: inspected.hash };
  history.records.push(record);
  return finish(ctx, baseline, record, history, 'replacement', before, after, preview, `data:image/svg+xml;base64,${bytes.toString('base64')}`, source);
}
export function createRollbackPlan(ctx, name, ownerHash) {
  const baseline = state(ctx); validate(ctx);
  const { history, record } = rollbackRecord(ctx, name, ownerHash);
  const { metadata: before, preview } = readIconMetadata(ctx, name);
  const previousFile = path.join(ctx.target, record.before.src.slice(6)), bytes = fs.readFileSync(previousFile); inspectSvg(bytes);
  record.rolledBack = true; history.revision++;
  return finish(ctx, baseline, record, history, 'rollback', before, record.before, preview, `data:image/svg+xml;base64,${bytes.toString('base64')}`);
}
export function applyReplacementPlan(ctx, planPath, options = {}) {
  assert(!fs.lstatSync(planPath).isSymbolicLink(), 'Invalid replacement plan');
  const planBytes = fs.readFileSync(planPath), plan = JSON.parse(planBytes), entry = plan.entries?.[0];
  assert(plan.version === 1 && ['replacement', 'rollback'].includes(plan.kind) && plan.approved === true && entry && !entry.noChange, 'Invalid replacement plan');
  const current = state(ctx, plan.source);
  if (plan.applied) {
    assert(plan.applied.approvalHash === hash(json({ approved: plan.approved, entries: plan.entries })) && json(current) === json(plan.applied.after), 'Applied plan or repository changed');
    return { operationId: entry.operationId, changed: 0, idempotent: true };
  }
  assert(json(current) === json(plan.baseline), 'Stale replacement plan');
  const record = plan.history.records.find(record => record.id === entry.operationId);
  const fresh = plan.kind === 'replacement'
    ? createReplacementPlan(ctx, entry.before.name, plan.source, entry.licenseReview, record.ownerHash, { operationId: record.id, createdAt: record.createdAt })
    : createRollbackPlan(ctx, entry.before.name, record.ownerHash);
  assert(fresh.reviewHash === plan.reviewHash, 'Stale replacement review');
  const journal = historyFile(ctx);
  const writes = [
    { file: ctx.registry, bytes: Buffer.from(fresh.registry), before: fs.readFileSync(ctx.registry) },
    { file: ctx.docs, bytes: Buffer.from(fresh.docs), before: fs.readFileSync(ctx.docs) },
    { file: journal, bytes: Buffer.from(historyJson(fresh.history)), ...(fs.existsSync(journal) ? { before: fs.readFileSync(journal) } : { exclusive: true }) },
  ];
  if (plan.kind === 'replacement') {
    const destination = path.join(ctx.target, entry.after.src.slice(6));
    if (!fs.existsSync(destination)) writes.unshift({ file: destination, bytes: fs.readFileSync(plan.source), exclusive: true });
  }
  publishIconPlan(ctx, planPath, planBytes, plan, writes, () => state(ctx, plan.source), { ...options, directories: [path.dirname(journal)] });
  return { operationId: entry.operationId, changed: writes.length, idempotent: false };
}
