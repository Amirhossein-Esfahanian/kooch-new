import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { context, inventoryBlock, readRegistry, validate } from './icons.mjs';
import { createIconImportService } from './icon-import-server.mjs';
import { applyIconDeletePlan } from './icon-delete.mjs';
import { historyFile } from './icon-replacement-history.mjs';

const roots = [], env = process.env.NODE_ENV, owner = 'a'.repeat(64), other = 'b'.repeat(64);
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- MIT fixture --><path d="M0 0L4 0L4 4Z"/></svg>');
afterEach(() => {
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  for (const root of roots.splice(0)) {
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('kooch-icon-delete-test-'));
    fs.rmSync(root, { recursive: true });
  }
});
function fixture(shared = false) {
  process.env.NODE_ENV = 'development';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kooch-icon-delete-test-')); roots.push(root);
  const ctx = context(root), stagingRoot = path.join(root, 'private');
  for (const dir of [ctx.source, ctx.target, path.dirname(ctx.registry), path.dirname(ctx.docs)]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(ctx.target, 'fixed.svg'), svg);
  fs.writeFileSync(ctx.registry, `export const koochIconRegistry={unusedIcon:{src:"/svgs/fixed.svg",category:"actions"}${shared ? ',sibling:{src:"/svgs/fixed.svg",category:"status"}' : ''}} as const; export type KoochIconName=keyof typeof koochIconRegistry; export function KoochIcon(props:{name:KoochIconName}){return null;}`);
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries, {}));
  return { ctx, root, stagingRoot, service: createIconImportService({ root, stagingRoot }) };
}
const status = code => error => error.name === 'IconImportError' && error.status === code;
const apply = (service, review) => service.applyDeletion(review.sessionId, review.reviewHash, true, owner);
function removeSemantic(service) { const review = service.stageDeletion('unusedIcon', owner); assert.deepEqual(review.blockers, []); apply(service, review); return review; }
function writeConsumer(ctx, code, name = 'Usage.tsx') { fs.writeFileSync(path.join(ctx.root, 'frontend', name), code); }

test('semantic removal updates only registry/docs, preserves SVG bytes and requires separate physical confirmation', () => {
  const { ctx, service } = fixture(), review = service.stageDeletion('unusedIcon', owner);
  assert.equal(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries.unusedIcon.src, '/svgs/fixed.svg');
  assert.throws(() => service.applyDeletion(review.sessionId, review.reviewHash, false, owner), status(400));
  assert.throws(() => service.stageAssetDeletion(review.sessionId, owner), status(409));
  apply(service, review); assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg);
  assert.equal(Object.keys(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries).length, 0);
  assert.equal(validate(ctx).documentationConsistent, true); assert.equal(apply(service, review).idempotent, true);
  const assetReview = service.stageAssetDeletion(review.sessionId, owner);
  assert.deepEqual(assetReview.blockers, []); assert.equal(assetReview.kind, 'deleteAsset');
  assert.throws(() => service.applyDeletion(assetReview.sessionId, assetReview.reviewHash, false, owner), status(400));
  assert.equal(fs.existsSync(path.join(ctx.target, 'fixed.svg')), true);
  apply(service, assetReview); assert.equal(fs.existsSync(path.join(ctx.target, 'fixed.svg')), false);
  assert.equal(apply(service, assetReview).idempotent, true); assert.equal(validate(ctx).documentationConsistent, true);
});

test('shared mappings survive semantic removal and block physical deletion', () => {
  const { ctx, service } = fixture(true), review = removeSemantic(service);
  assert.deepEqual(review.sharedAssets, ['sibling']);
  const physical = service.stageAssetDeletion(review.sessionId, owner);
  assert.deepEqual(physical.sharedAssets, ['sibling']); assert.ok(physical.blockers.length);
  assert.throws(() => apply(service, physical), status(409));
  assert.equal(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries.sibling.src, '/svgs/fixed.svg');
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg);
});

for (const [label, code] of [
  ['static JSX', 'import {KoochIcon} from "./components/KoochIcon";export const C=()=> <KoochIcon name="unusedIcon"/>;'],
  ['unresolved JSX', 'import {KoochIcon} from "./components/KoochIcon";export const C=()=> <KoochIcon name={getIcon()}/>;'],
  ['registry access', 'import {koochIconRegistry} from "./components/KoochIcon";export const icon=koochIconRegistry.unusedIcon;'],
  ['text dependency', 'export const value="unusedIcon";'],
]) test(`${label} blocks semantic deletion without changing files`, () => {
  const { ctx, service } = fixture(); writeConsumer(ctx, code);
  const before = fs.readFileSync(ctx.registry), review = service.stageDeletion('unusedIcon', owner);
  assert.ok(review.blockers.length); assert.throws(() => apply(service, review), status(409));
  assert.deepEqual(fs.readFileSync(ctx.registry), before); assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg);
});

for (const [label, code] of [
  ['direct path', 'export const image="/svgs/fixed.svg";'],
  ['relative legacy path', 'export const image="svgs/fixed.svg";'],
  ['escaped path', 'export const image="/svgs/fix\\u0065d.svg";'],
  ['encoded path', 'export const image="/svgs/fixed%2Esvg";'],
  ['dynamic prefix', 'export const image="/svgs/" + getName();'],
  ['unresolved image', 'export const C=()=> <img src={getPath()}/>;'],
  ['unresolved mask', 'export const style={maskImage:getPath()};'],
]) test(`${label} preserves default SVG retention and blocks physical deletion`, () => {
  const { ctx, service } = fixture(); writeConsumer(ctx, code);
  const semantic = removeSemantic(service), physical = service.stageAssetDeletion(semantic.sessionId, owner);
  assert.ok(physical.blockers.length); assert.throws(() => apply(service, physical), status(409));
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg);
});

test('backend, styles and legacy SVG consumers participate in deletion safety and stale snapshots', () => {
  const { ctx, service } = fixture(); const semantic = removeSemantic(service);
  const physical = service.stageAssetDeletion(semantic.sessionId, owner);
  fs.mkdirSync(path.join(ctx.root, 'backend')); fs.writeFileSync(path.join(ctx.root, 'backend', 'Icons.cs'), 'const string image = "/svgs/fixed.svg";');
  assert.throws(() => apply(service, physical), status(409));
  assert.ok(service.stageAssetDeletion(semantic.sessionId, owner).blockers.length);
  fs.unlinkSync(path.join(ctx.root, 'backend', 'Icons.cs'));
  fs.writeFileSync(path.join(ctx.target, 'legacy.svg'), '<svg><use href="fixed.svg#shape"/></svg>');
  assert.ok(service.stageAssetDeletion(semantic.sessionId, owner).blockers.length);
});

test('replacement history protects semantic names and both historical assets even after rollback', () => {
  const { ctx, service } = fixture(true);
  const replacement = service.stageReplacement('sibling', { filename: 'new.svg', base64: Buffer.from(svg.toString().replace('L4 4', 'L8 8')).toString('base64') }, 'MIT fixture reviewed', owner);
  service.applyAsset(replacement.sessionId, replacement.reviewHash, true, owner);
  const protectedName = service.stageDeletion('sibling', owner);
  assert.ok(protectedName.historyDependencies.length); assert.throws(() => apply(service, protectedName), status(409));
  const rollback = service.stageRollback('sibling', owner); service.applyAsset(rollback.sessionId, rollback.reviewHash, true, owner);
  const semantic = removeSemantic(service), physical = service.stageAssetDeletion(semantic.sessionId, owner);
  assert.equal(physical.historyDependencies.length, 1); assert.equal(physical.historyDependencies[0].rolledBack, true); assert.ok(physical.blockers.length);
  assert.throws(() => apply(service, physical), status(409));
  assert.ok(fs.existsSync(historyFile(ctx)));
});

test('stale hashes, dependencies, assets, session ownership and shared locks reject deletion', () => {
  const { ctx, service } = fixture(); const review = service.stageDeletion('unusedIcon', owner);
  assert.throws(() => service.applyDeletion(review.sessionId, review.reviewHash, true, other), status(403));
  assert.throws(() => service.applyDeletion(review.sessionId, '0'.repeat(64), true, owner), status(409));
  const lock = path.join(ctx.root, '.icon-import.lock'); fs.writeFileSync(lock, 'fixture other writer');
  assert.throws(() => apply(service, review), status(409)); fs.unlinkSync(lock);
  writeConsumer(ctx, 'export const unrelated = 1;'); assert.throws(() => apply(service, review), status(409));
  const fresh = service.stageDeletion('unusedIcon', owner); apply(service, fresh);
  assert.throws(() => service.stageAssetDeletion(fresh.sessionId, other), status(403));
  const physical = service.stageAssetDeletion(fresh.sessionId, owner); fs.appendFileSync(path.join(ctx.target, 'fixed.svg'), '\n');
  assert.throws(() => apply(service, physical), status(409)); assert.throws(() => service.stageAssetDeletion(fresh.sessionId, owner), status(409));
});

test('Development guard, plan kinds and corrupt replacement history fail closed', () => {
  const { ctx, service } = fixture(); const review = service.stageDeletion('unusedIcon', owner);
  assert.throws(() => service.applyAsset(review.sessionId, review.reviewHash, true, owner), status(409));
  process.env.NODE_ENV = 'production';
  for (const run of [() => service.stageDeletion('unusedIcon', owner), () => service.stageAssetDeletion(review.sessionId, owner), () => apply(service, review)]) assert.throws(run, status(404));
  process.env.NODE_ENV = 'development'; fs.mkdirSync(path.dirname(historyFile(ctx))); fs.writeFileSync(historyFile(ctx), 'bad');
  assert.throws(() => service.stageDeletion('unusedIcon', owner), status(400));
  assert.ok(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries.unusedIcon);
});

test('physical publication failure restores deleted bytes and shared revision evidence', t => {
  const { ctx, service, stagingRoot } = fixture();
  fs.writeFileSync(path.join(ctx.target, 'other.svg'), svg);
  const registry = fs.readFileSync(ctx.registry, 'utf8').replace('unusedIcon:{', 'historyIcon:{src:"/svgs/other.svg",category:"status"},unusedIcon:{');
  fs.writeFileSync(ctx.registry, registry); fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(readRegistry(registry).entries, {}));
  const change = service.stageReplacement('historyIcon', { filename: 'new.svg', base64: Buffer.from(svg.toString().replace('L4 4', 'L8 8')).toString('base64') }, 'MIT fixture reviewed', owner);
  service.applyAsset(change.sessionId, change.reviewHash, true, owner);
  const semantic = removeSemantic(service), review = service.stageAssetDeletion(semantic.sessionId, owner), journal = fs.readFileSync(historyFile(ctx));
  const planPath = path.join(stagingRoot, review.sessionId, 'plan.json'), plan = JSON.parse(fs.readFileSync(planPath));
  plan.approved = true; fs.writeFileSync(planPath, JSON.stringify(plan));
  const rename = fs.renameSync; t.mock.method(fs, 'renameSync', (from, to) => { if (to === planPath) throw new Error('fixture receipt failure'); return rename(from, to); });
  assert.throws(() => applyIconDeletePlan(ctx, planPath), /fixture receipt failure/);
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg); assert.equal(JSON.parse(fs.readFileSync(planPath)).applied, undefined);
  assert.deepEqual(fs.readFileSync(historyFile(ctx)), journal);
});

test('semantic publication failure restores registry and documentation atomically', t => {
  const { ctx, service, stagingRoot } = fixture(), review = service.stageDeletion('unusedIcon', owner);
  const registry = fs.readFileSync(ctx.registry), docs = fs.readFileSync(ctx.docs), planPath = path.join(stagingRoot, review.sessionId, 'plan.json');
  const plan = JSON.parse(fs.readFileSync(planPath)); plan.approved = true; fs.writeFileSync(planPath, JSON.stringify(plan));
  const rename = fs.renameSync; t.mock.method(fs, 'renameSync', (from, to) => { if (to === ctx.docs) throw new Error('fixture docs failure'); return rename(from, to); });
  assert.throws(() => applyIconDeletePlan(ctx, planPath), /fixture docs failure/);
  assert.deepEqual(fs.readFileSync(ctx.registry), registry); assert.deepEqual(fs.readFileSync(ctx.docs), docs); assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg);
});

test('rechecks dependencies under the shared lock before removing any file', () => {
  const { ctx, service, stagingRoot } = fixture(), review = removeSemantic(service), physical = service.stageAssetDeletion(review.sessionId, owner);
  const planPath = path.join(stagingRoot, physical.sessionId, 'plan.json'), plan = JSON.parse(fs.readFileSync(planPath));
  plan.approved = true; fs.writeFileSync(planPath, JSON.stringify(plan));
  assert.throws(() => applyIconDeletePlan(ctx, planPath, { beforePublish: () => writeConsumer(ctx, 'export const image="/svgs/fixed.svg";') }), /Stale/);
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), svg);
});

test('dynamic legacy CSS blocks physical deletion without affecting semantic removal', () => {
  const { ctx, service } = fixture(); writeConsumer(ctx, '.icon{mask-image:url(var(--path))}', 'legacy.css');
  const semantic = removeSemantic(service), physical = service.stageAssetDeletion(semantic.sessionId, owner);
  assert.ok(physical.blockers.length); assert.throws(() => apply(service, physical), status(409));
});
