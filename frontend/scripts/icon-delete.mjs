import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readRegistry, updateDocs, validate, publishIconPlan } from './icons.mjs';
import { editRegistry, readIconMetadata } from './icon-edit.mjs';
import { state } from './icon-replacement.mjs';
import { readReplacementHistory } from './icon-replacement-history.mjs';
import { iconReferenceFiles, scanIconReferences } from './icon-references.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
function deletionState(ctx) {
  return { ...state(ctx), ...Object.fromEntries(iconReferenceFiles(ctx, { forDeletion: true }).map(file => [path.relative(ctx.root, file).replaceAll('\\', '/'), hash(fs.readFileSync(file))])) };
}

// source is read from the server-owned semantic-removal receipt, never browser restoration/path data.
export function createIconDeletePlan(ctx, name, source) {
  const baseline = deletionState(ctx); validate(ctx);
  const physical = source !== undefined;
  const metadata = physical ? { name, src: source } : readIconMetadata(ctx, name).metadata;
  assert(/^\/svgs\/[a-z0-9/-]+\.svg$/.test(metadata.src) && !metadata.src.includes('..'), 'Invalid deletion asset');
  const asset = path.join(ctx.target, metadata.src.slice(6));
  assert(fs.existsSync(asset) && !fs.lstatSync(asset).isSymbolicLink(), 'Missing deletion asset');
  const inputs = Object.fromEntries(iconReferenceFiles(ctx, { forDeletion: true }).filter(file => file !== asset).map(file => [file, fs.readFileSync(file, 'utf8')]));
  const entries = readRegistry(inputs[ctx.registry]).entries;
  const sharedAssets = Object.entries(entries).filter(([key, entry]) => (physical || key !== name) && entry.src === metadata.src).map(([key]) => key);
  const scan = scanIconReferences(ctx, name, name, metadata.src, inputs, { assetDeletion: physical });
  const historyDependencies = readReplacementHistory(ctx).records.filter(record => record.name === name || [record.before.src, record.after.src].includes(metadata.src))
    .map(record => ({ operationId: record.id, name: record.name, createdAt: record.createdAt, rolledBack: record.rolledBack }));
  const references = scan.references, blockers = [...scan.blockers];
  const activeReferences = references.filter(reference => physical || reference.kind !== 'unchanged asset path');
  if (activeReferences.length) blockers.push({ file: '', line: 0, reason: 'ارجاع وابسته وجود دارد؛ حذف مجاز نیست.' });
  if (physical && sharedAssets.length) blockers.push({ file: '', line: 0, reason: 'فایل هنوز در رجیستری استفاده می‌شود.' });
  if (historyDependencies.some(record => physical || record.name === name)) blockers.push({ file: '', line: 0, reason: 'تاریخچهٔ جایگزینی به این نام یا فایل وابسته است.' });
  assert(references.length + blockers.length <= 10000, 'Dependency scan limit exceeded');
  const registry = physical ? inputs[ctx.registry] : editRegistry(inputs[ctx.registry], name, null);
  const docs = physical ? inputs[ctx.docs] : updateDocs(inputs[ctx.docs], readRegistry(registry).entries, {});
  const entry = { name, src: metadata.src, sharedAssets, references, blockers, historyDependencies };
  assert(json(deletionState(ctx)) === json(baseline), 'Stale deletion scan');
  const plan = { version: 1, kind: physical ? 'deleteAsset' : 'deleteSemantic', approved: false, baseline, entries: [entry], registry, docs };
  return { ...plan, reviewHash: hash(json(plan)) };
}

export function applyIconDeletePlan(ctx, planPath, options = {}) {
  assert(!fs.lstatSync(planPath).isSymbolicLink(), 'Invalid deletion plan');
  const planBytes = fs.readFileSync(planPath), plan = JSON.parse(planBytes), entry = plan.entries?.[0];
  assert(plan.version === 1 && ['deleteSemantic', 'deleteAsset'].includes(plan.kind) && plan.approved === true && entry && !entry.blockers.length, 'Blocked deletion plan');
  const current = deletionState(ctx);
  if (plan.applied) {
    assert(plan.applied.approvalHash === hash(json({ approved: plan.approved, entries: plan.entries })) && json(current) === json(plan.applied.after), 'Applied plan or repository changed');
    return { changed: 0, idempotent: true };
  }
  assert(json(current) === json(plan.baseline), 'Stale deletion plan');
  const fresh = createIconDeletePlan(ctx, entry.name, plan.kind === 'deleteAsset' ? entry.src : undefined);
  assert(!fresh.entries[0].blockers.length && fresh.reviewHash === plan.reviewHash, 'Stale deletion review');
  const asset = path.join(ctx.target, entry.src.slice(6));
  const writes = plan.kind === 'deleteAsset'
    ? [{ file: asset, bytes: fs.readFileSync(asset), before: fs.readFileSync(asset), remove: true }]
    : [{ file: ctx.registry, bytes: Buffer.from(fresh.registry), before: fs.readFileSync(ctx.registry) }, { file: ctx.docs, bytes: Buffer.from(fresh.docs), before: fs.readFileSync(ctx.docs) }];
  publishIconPlan(ctx, planPath, planBytes, plan, writes, () => deletionState(ctx), options);
  return { changed: writes.length, idempotent: false };
}
