import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { context, inventoryBlock, readRegistry, validate, createPlan, applyPlan } from './icons.mjs';
import { createIconImportService } from './icon-import-server.mjs';
import { historyFile, readReplacementHistory } from './icon-replacement-history.mjs';
import { applyReplacementPlan } from './icon-replacement.mjs';

const roots = [], env = process.env.NODE_ENV, owner = 'a'.repeat(64), other = 'b'.repeat(64);
const svg = (data = 'M0 0L4 0L4 4Z') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- license MIT fixture --><path d="${data}"/></svg>`);
const previous = svg(), replacement = svg('M1 1L8 1L8 8Z');
const file = (bytes = replacement, filename = 'fixed.svg') => ({ filename, base64: bytes.toString('base64') });
const license = 'MIT; fixture source and redistribution rights reviewed';
afterEach(() => {
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  for (const root of roots.splice(0)) {
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('kooch-icon-replace-test-'));
    fs.rmSync(root, { recursive: true });
  }
});
function fixture() {
  process.env.NODE_ENV = 'development';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kooch-icon-replace-test-')); roots.push(root);
  const ctx = context(root);
  for (const dir of [ctx.source, ctx.target, path.dirname(ctx.registry), path.dirname(ctx.docs)]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(ctx.target, 'fixed.svg'), previous);
  fs.writeFileSync(ctx.registry, `export const koochIconRegistry={turnBack:{src:"/svgs/fixed.svg",category:"actions",mirrorInRtl:true},sibling:{src:"/svgs/fixed.svg",category:"status"}} as const;
export type KoochIconName=keyof typeof koochIconRegistry; export function KoochIcon(props:{name:KoochIconName}){return null;}`);
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries, { turnBack: 'Original purpose', sibling: 'Sibling' }, { turnBack: 'Previous review' }));
  const consumer = path.join(root, 'frontend', 'Usage.tsx');
  fs.writeFileSync(consumer, `import {KoochIcon} from './components/KoochIcon';export const C=()=> <KoochIcon name="turnBack"/>; const direct='/svgs/fixed.svg';`);
  const stagingRoot = path.join(root, 'private');
  return { ctx, root, consumer, stagingRoot, service: createIconImportService({ root, stagingRoot }) };
}
const entries = ctx => readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries;
const apply = (service, review) => service.applyAsset(review.sessionId, review.reviewHash, true, owner);
const errorStatus = status => error => error.name === 'IconImportError' && error.status === status;

test('validated unique replacement changes only one mapping and preserves metadata, shared SVGs, exact bytes and usages', () => {
  const { ctx, service, consumer, root } = fixture(), old = service.metadata('turnBack').metadata, originalConsumer = fs.readFileSync(consumer);
  const review = service.stageReplacement('turnBack', file(), license, owner);
  assert.equal(fs.existsSync(historyFile(ctx)), false); assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), previous);
  assert.deepEqual(review.sharedAssets, ['sibling']);
  assert.ok(review.references.some(reference => reference.kind === 'static icon name'));
  assert.ok(review.references.some(reference => reference.kind === 'unchanged asset path'));
  assert.match(review.after.src, /^\/svgs\/icon-[a-f0-9]{64}\.svg$/);
  assert.deepEqual(review.after, { ...old, src: review.after.src });
  assert.equal(apply(service, review).idempotent, false);
  assert.deepEqual(fs.readFileSync(consumer), originalConsumer);
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), previous);
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, review.after.src.slice(6))), replacement);
  assert.equal(entries(ctx).sibling.src, '/svgs/fixed.svg');
  assert.deepEqual(service.metadata('turnBack').metadata, review.after);
  const history = readReplacementHistory(ctx); assert.equal(history.revision, 1); assert.equal(history.records[0].licenseReview, license);
  assert.equal(service.replacementInfo('turnBack', owner).assetLicenseReview, license);
  assert.equal(validate(ctx).documentationConsistent, true);
  assert.equal(apply(service, review).idempotent, true);
  const restored = createIconImportService({ root });
  assert.equal(restored.replacementInfo('turnBack', owner).rollbackAvailable, true);
});

test('reuses an exact validated asset, not merely equivalent geometry, without overwriting any file', () => {
  const { ctx, service } = fixture(); fs.writeFileSync(path.join(ctx.target, 'approved-existing.svg'), replacement);
  const review = service.stageReplacement('turnBack', file(), license, owner);
  assert.equal(review.after.src, '/svgs/approved-existing.svg'); apply(service, review);
  assert.deepEqual(fs.readdirSync(ctx.target).sort(), ['approved-existing.svg', 'fixed.svg']);
});

test('rollback restores the old mapping exactly, preserves every asset and requires confirmation', () => {
  const { ctx, service } = fixture(), original = service.metadata('turnBack').metadata;
  const replacementReview = service.stageReplacement('turnBack', file(), license, owner); apply(service, replacementReview);
  const rollback = service.stageRollback('turnBack', owner);
  assert.equal(entries(ctx).turnBack.src, replacementReview.after.src);
  assert.equal(rollback.kind, 'rollback'); assert.deepEqual(rollback.after, original);
  assert.throws(() => service.applyAsset(rollback.sessionId, rollback.reviewHash, false, owner), errorStatus(400));
  apply(service, rollback);
  assert.deepEqual(service.metadata('turnBack').metadata, original);
  assert.equal(fs.readdirSync(ctx.target).length, 2);
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, replacementReview.after.src.slice(6))), replacement);
  assert.equal(readReplacementHistory(ctx).revision, 2); assert.equal(readReplacementHistory(ctx).records[0].rolledBack, true);
  assert.equal(service.replacementInfo('turnBack', owner).rollbackAvailable, false);
  assert.equal(apply(service, rollback).idempotent, true);
  assert.throws(() => service.stageRollback('turnBack', owner), errorStatus(403));
});

test('same-byte current SVG is a visible no-op and cannot create a replacement record', () => {
  const { ctx, service } = fixture(); const review = service.stageReplacement('turnBack', file(previous), license, owner);
  assert.equal(review.noChange, true); assert.throws(() => apply(service, review), errorStatus(400));
  assert.equal(fs.existsSync(historyFile(ctx)), false);
});

test('rejects invalid SVG, unsafe filename, missing license, arbitrary extra data and unknown icon', () => {
  const { ctx, service } = fixture();
  for (const [name, candidate, review] of [['turnBack', file(Buffer.from('<svg><script/></svg>')), license], ['turnBack', file(replacement, '../bad.svg'), license], ['turnBack', file(), ''], ['turnBack', { ...file(), path: '/any' }, license], ['missing', file(), license]]) {
    assert.throws(() => service.stageReplacement(name, candidate, review, owner), errorStatus(400));
  }
  assert.equal(fs.readdirSync(ctx.target).length, 1); assert.equal(fs.existsSync(historyFile(ctx)), false);
});

for (const part of ['consumer', 'old asset', 'registry', 'staged upload']) test(`stale ${part} rejects replacement without partial writes`, () => {
  const { ctx, service, consumer, stagingRoot } = fixture(); const review = service.stageReplacement('turnBack', file(), license, owner);
  const target = part === 'consumer' ? consumer : part === 'old asset' ? path.join(ctx.target, 'fixed.svg') : part === 'registry' ? ctx.registry : path.join(stagingRoot, review.sessionId, 'files', 'fixed.svg');
  fs.appendFileSync(target, '\n'); assert.throws(() => apply(service, review), errorStatus(409));
  assert.equal(entries(ctx).turnBack.src, '/svgs/fixed.svg'); assert.equal(fs.existsSync(historyFile(ctx)), false); assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('rollback preview and apply reject intervening writes, including change-and-revert through metadata editing', () => {
  const { service } = fixture(); apply(service, service.stageReplacement('turnBack', file(), license, owner));
  const old = service.metadata('turnBack').metadata, { src: _src, ...choice } = old;
  const rollback = service.stageRollback('turnBack', owner);
  const change = service.stageEdit('turnBack', { ...choice, usage: 'Changed' }, owner); service.applyEdit(change.sessionId, change.reviewHash, true, owner);
  assert.throws(() => apply(service, rollback), errorStatus(409));
  const revert = service.stageEdit('turnBack', choice, owner); service.applyEdit(revert.sessionId, revert.reviewHash, true, owner);
  assert.deepEqual(service.metadata('turnBack').metadata, old);
  assert.throws(() => service.stageRollback('turnBack', owner), errorStatus(409));
});

test('old SVG changes cannot be relabelled as a valid historical restoration', () => {
  const { ctx, service } = fixture(); apply(service, service.stageReplacement('turnBack', file(), license, owner));
  fs.writeFileSync(path.join(ctx.target, 'fixed.svg'), svg('M2 2L5 2L5 5Z'));
  assert.throws(() => service.stageRollback('turnBack', owner), errorStatus(409));
});

test('ownership, stale hash, import lock and Development restrictions apply to replacement and rollback', () => {
  const { ctx, service } = fixture(); const review = service.stageReplacement('turnBack', file(), license, owner);
  assert.throws(() => service.applyAsset(review.sessionId, review.reviewHash, true, other), errorStatus(403));
  assert.throws(() => service.applyAsset(review.sessionId, '0'.repeat(64), true, owner), errorStatus(409));
  const lock = path.join(ctx.root, '.icon-import.lock'); fs.writeFileSync(lock, 'other writer');
  assert.throws(() => apply(service, review), errorStatus(409)); fs.unlinkSync(lock); apply(service, review);
  assert.equal(service.replacementInfo('turnBack', other).rollbackAvailable, false);
  assert.throws(() => service.stageRollback('turnBack', other), errorStatus(403));
  process.env.NODE_ENV = 'production';
  for (const run of [() => service.replacementInfo('turnBack', owner), () => service.stageReplacement('turnBack', file(), license, owner), () => service.stageRollback('turnBack', owner), () => apply(service, review)]) assert.throws(run, errorStatus(404));
});

test('ordinary publication failure restores mapping, docs and history atomically', t => {
  const { ctx, service, stagingRoot } = fixture(); const originalRegistry = fs.readFileSync(ctx.registry), originalDocs = fs.readFileSync(ctx.docs);
  const review = service.stageReplacement('turnBack', file(), license, owner), planPath = path.join(stagingRoot, review.sessionId, 'plan.json');
  const plan = JSON.parse(fs.readFileSync(planPath)); plan.approved = true; fs.writeFileSync(planPath, JSON.stringify(plan));
  const rename = fs.renameSync; t.mock.method(fs, 'renameSync', (from, to) => { if (to === ctx.docs) throw new Error('fixture publication failure'); return rename(from, to); });
  assert.throws(() => applyReplacementPlan(ctx, planPath), /fixture publication failure/);
  assert.deepEqual(fs.readFileSync(ctx.registry), originalRegistry); assert.deepEqual(fs.readFileSync(ctx.docs), originalDocs);
  assert.equal(fs.existsSync(historyFile(ctx)), false); assert.deepEqual(fs.readdirSync(ctx.target), ['fixed.svg']);
});

test('preserves all 57 fixture mappings and recorded metadata except the selected asset path', () => {
  const { ctx, service } = fixture();
  const source = fs.readFileSync(ctx.registry, 'utf8').replace('sibling:{', Array.from({ length: 55 }, (_, i) => `fixture${i}:{src:"/svgs/fixed.svg",category:"status"},`).join('') + 'sibling:{');
  fs.writeFileSync(ctx.registry, source);
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(readRegistry(source).entries, {}));
  const original = entries(ctx), beforeDocs = service.metadata('turnBack').metadata;
  const review = service.stageReplacement('turnBack', file(), license, owner); apply(service, review);
  assert.equal(Object.keys(original).length, 57); assert.deepEqual({ ...entries(ctx) }, { ...original, turnBack: { ...original.turnBack, src: review.after.src } });
  assert.deepEqual(service.metadata('turnBack').metadata, { ...beforeDocs, src: review.after.src });
});

test('CLI publication advances shared revision and invalidates a prepared rollback', () => {
  const { ctx, service } = fixture(); apply(service, service.stageReplacement('turnBack', file(), license, owner));
  const rollback = service.stageRollback('turnBack', owner);
  fs.writeFileSync(path.join(ctx.source, 'fresh.svg'), svg('M3 3L6 3L6 6Z'));
  const plan = createPlan(ctx); plan.approved = true;
  Object.assign(plan.entries[0], { approved: true, name: 'fresh', usage: 'Fixture new action', licenseReview: license });
  const planPath = path.join(ctx.root, 'cli-plan.json'); fs.writeFileSync(planPath, JSON.stringify(plan));
  applyPlan(ctx, planPath);
  assert.equal(readReplacementHistory(ctx).revision, 2);
  assert.throws(() => apply(service, rollback), errorStatus(409));
  assert.throws(() => service.stageRollback('turnBack', owner), errorStatus(409));
});

test('rollback publication failure restores replacement and journal without deleting either asset', t => {
  const { ctx, service, stagingRoot } = fixture(); apply(service, service.stageReplacement('turnBack', file(), license, owner));
  const originalRegistry = fs.readFileSync(ctx.registry), journal = fs.readFileSync(historyFile(ctx));
  const review = service.stageRollback('turnBack', owner), planPath = path.join(stagingRoot, review.sessionId, 'plan.json');
  const plan = JSON.parse(fs.readFileSync(planPath)); plan.approved = true; fs.writeFileSync(planPath, JSON.stringify(plan));
  const rename = fs.renameSync; t.mock.method(fs, 'renameSync', (from, to) => { if (to === historyFile(ctx)) throw new Error('fixture history failure'); return rename(from, to); });
  assert.throws(() => applyReplacementPlan(ctx, planPath), /fixture history failure/);
  assert.deepEqual(fs.readFileSync(ctx.registry), originalRegistry); assert.deepEqual(fs.readFileSync(historyFile(ctx)), journal);
  assert.equal(fs.readdirSync(ctx.target).length, 2);
});

test('multiple replacements restore only the immediately prior mapping and keep its asset license review', () => {
  const { service } = fixture(); const first = service.stageReplacement('turnBack', file(), license, owner); apply(service, first);
  apply(service, service.stageReplacement('turnBack', file(svg('M2 2L5 2L5 5Z')), 'Second file reviewed', owner));
  apply(service, service.stageRollback('turnBack', owner));
  assert.equal(service.metadata('turnBack').metadata.src, first.after.src);
  assert.equal(service.replacementInfo('turnBack', owner).assetLicenseReview, license);
  assert.equal(service.replacementInfo('turnBack', owner).rollbackAvailable, false);
});

test('corrupted local journal fails closed before replacement or rollback publication', () => {
  const { ctx, service } = fixture(); apply(service, service.stageReplacement('turnBack', file(), license, owner));
  const original = fs.readFileSync(ctx.registry); fs.writeFileSync(historyFile(ctx), '{not valid');
  assert.throws(() => service.stageRollback('turnBack', owner), errorStatus(400));
  assert.throws(() => service.stageReplacement('turnBack', file(svg('M2 2L5 2L5 5Z')), license, owner), errorStatus(400));
  assert.deepEqual(fs.readFileSync(ctx.registry), original); assert.equal(fs.readdirSync(ctx.target).length, 2);
});
