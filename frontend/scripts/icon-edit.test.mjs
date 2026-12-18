import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { context, inventoryBlock, readRegistry, validate, documentationMetadata } from './icons.mjs';
import { readIconMetadata, createIconEditPlan, applyIconEditPlan } from './icon-edit.mjs';
import { createIconImportService } from './icon-import-server.mjs';

const roots = [], env = process.env.NODE_ENV;
afterEach(() => {
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  for (const root of roots.splice(0)) {
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('kooch-icon-edit-test-'));
    fs.rmSync(root, { recursive: true });
  }
});
const choice = (extra = {}) => ({ name: 'turnBack', category: 'actions', usage: 'Reverse one operation', mirrorInRtl: false, licenseReview: 'MIT; fixture evidence reviewed', ...extra });
const owner = 'a'.repeat(64);
function fixture(source = '') {
  process.env.NODE_ENV = 'development';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kooch-icon-edit-test-')); roots.push(root);
  const ctx = context(root);
  for (const dir of [ctx.source, ctx.target, path.dirname(ctx.registry), path.dirname(ctx.docs), path.join(root, 'private')]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(ctx.target, 'fixed.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- license MIT --><path d="M0 0L4 0L4 4Z"/></svg>');
  fs.writeFileSync(ctx.registry, `export const koochIconRegistry = {turnBack: {src: "/svgs/fixed.svg", category: "actions"}, other: {src: "/svgs/fixed.svg", category: "status"}} as const;\nexport type KoochIconName = keyof typeof koochIconRegistry;\nexport function KoochIcon(props: {name: KoochIconName}) {return null;}\n`);
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries, { turnBack: 'Old purpose', other: 'Other purpose' }) + '\nTail.');
  const consumer = path.join(root, 'frontend', 'Usage.tsx'); fs.writeFileSync(consumer, source);
  const planPath = path.join(root, 'private', 'plan.json');
  return { ctx, consumer, planPath, service: createIconImportService({ root, stagingRoot: path.join(root, 'private', 'sessions') }) };
}
function approve(ctx, planPath, changes = {}) {
  const result = createIconEditPlan(ctx, 'turnBack', choice(changes));
  fs.writeFileSync(planPath, JSON.stringify({ ...result.plan, approved: true })); return result;
}

test('metadata editing preserves names/assets/other mappings and persists license/purpose in the single managed table', () => {
  const { ctx, planPath } = fixture(); const bytes = fs.readFileSync(path.join(ctx.target, 'fixed.svg'));
  assert.equal(readIconMetadata(ctx, 'turnBack').metadata.licenseReview, '');
  const { plan } = approve(ctx, planPath, { category: 'controls', mirrorInRtl: true, usage: 'A | B < C' });
  assert.equal(plan.entries[0].before.mirrorInRtl, false); assert.equal(plan.entries[0].after.mirrorInRtl, true);
  assert.deepEqual(plan.entries[0].affectedFiles.sort(), ['docs/KoochIcons.md', 'frontend/components/KoochIcon.tsx']);
  assert.equal(applyIconEditPlan(ctx, planPath).idempotent, false);
  assert.equal(readIconMetadata(ctx, 'turnBack').metadata.licenseReview, choice().licenseReview);
  assert.equal(readIconMetadata(ctx, 'turnBack').metadata.usage, 'A | B < C');
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fixed.svg')), bytes);
  assert.equal(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries.other.category, 'status');
  assert.equal(validate(ctx).documentationConsistent, true);
  assert.equal(applyIconEditPlan(ctx, planPath).idempotent, true);
});

test('renames direct, aliased JSX, constant values, registry keys and destructuring; asset path is unchanged', () => {
  const { ctx, consumer, planPath } = fixture(`import {KoochIcon as Icon, koochIconRegistry as icons} from './components/KoochIcon';
const selected = 'turnBack';
export const render = () => <><Icon name="turnBack"/><Icon name={selected}/><Icon name={true ? 'turnBack' : 'other'}/></>;
const direct = icons.turnBack; const indexed = icons['turnBack']; const {turnBack} = icons;
const physical = '/svgs/fixed.svg';`);
  const { plan } = approve(ctx, planPath, { name: 'returnLast' });
  assert.deepEqual(plan.entries[0].blockers, []);
  assert.ok(plan.entries[0].references.some(item => item.kind === 'unchanged asset path'));
  assert.ok(plan.entries[0].affectedFiles.includes('frontend/Usage.tsx'));
  applyIconEditPlan(ctx, planPath);
  const updated = fs.readFileSync(consumer, 'utf8');
  assert.match(updated, /name="returnLast"/); assert.match(updated, /selected = 'returnLast'/);
  assert.match(updated, /icons.returnLast/); assert.match(updated, /icons\['returnLast'\]/);
  assert.match(updated, /\{returnLast: turnBack\}/); assert.ok(updated.includes("'/svgs/fixed.svg'"));
  const metadata = documentationMetadata(fs.readFileSync(ctx.docs, 'utf8'));
  assert.equal(metadata.usage.turnBack, undefined); assert.equal(metadata.usage.returnLast, choice().usage);
  assert.equal(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries.returnLast.src, '/svgs/fixed.svg');
  assert.equal(validate(ctx).registered, 2);
});

for (const [label, source] of [
  ['dynamic names', `import {KoochIcon, type KoochIconName} from './components/KoochIcon'; export const C = ({name}: {name:KoochIconName}) => <KoochIcon name={name}/>;`],
  ['unknown casts', `import {KoochIcon,type KoochIconName} from './components/KoochIcon'; const name = window.location.hash as KoochIconName; export const C=()=> <KoochIcon name={name}/>;`],
  ['spread props', `import {KoochIcon} from './components/KoochIcon'; export const C=(props:unknown)=> <KoochIcon {...props} name="turnBack"/>;`],
  ['ambiguous literals', `const unrelated = 'turnBack';`],
  ['renderer dependency', `import {KoochIcon} from './components/KoochIcon'; const renderer = [KoochIcon];`],
  ['shared constants', `import {KoochIcon} from './components/KoochIcon'; const name='turnBack'; localStorage.setItem('status',name); export const C=()=> <KoochIcon name={name}/>;`],
  ['mutable names', `import {KoochIcon} from './components/KoochIcon'; let name='turnBack'; export const C=()=> <KoochIcon name={name}/>;`],
  ['registry aliases', `import {koochIconRegistry} from './components/KoochIcon'; const alias=koochIconRegistry; const value=alias[window.location.hash];`],
  ['registry escape', `import {koochIconRegistry} from './components/KoochIcon'; externalConsumer(koochIconRegistry);`],
  ['generated JSX', 'const generated = `<KoochIcon name="turnBack"/>`;'],
  ['namespace escape', `import * as Icons from './components/KoochIcon'; const {KoochIcon: Icon}=Icons; export const C=(props:unknown)=> <Icon {...props}/>;`],
  ['unresolved imports', `import {KoochIcon as Icon} from 'unknown-alias'; export const C=({name}:unknown)=> <Icon name={name}/>;`],
]) test(`blocks unsafe migration with ${label}, without writes`, () => {
  const { ctx, planPath } = fixture(source), original = fs.readFileSync(ctx.registry);
  const { plan } = approve(ctx, planPath, { name: 'returnLast' });
  assert.ok(plan.entries[0].blockers.length > 0);
  assert.throws(() => applyIconEditPlan(ctx, planPath), /Unresolved/);
  assert.deepEqual(fs.readFileSync(ctx.registry), original);
});

test('registry-derived dynamic enumeration follows the new key without blocking or editing selection logic', () => {
  const { ctx, planPath, consumer } = fixture(`import {KoochIcon, koochIconRegistry} from './components/KoochIcon';
const entries = Object.entries(koochIconRegistry); const visible = entries.filter(() => true);
export const C=()=> <>{visible.map(([name, icon]) => <KoochIcon name={name}/>)}</>;`);
  const original = fs.readFileSync(consumer);
  const { plan } = approve(ctx, planPath, { name: 'returnLast' });
  assert.deepEqual(plan.entries[0].blockers, []); applyIconEditPlan(ctx, planPath);
  assert.deepEqual(fs.readFileSync(consumer), original);
});

test('namespace JSX and registry properties use the canonical symbols, not identifier spelling', () => {
  const { ctx, planPath, consumer } = fixture(`import * as Icons from './components/KoochIcon';
export const C=()=> <Icons.KoochIcon name="turnBack"/>; const definition=Icons.koochIconRegistry.turnBack;`);
  const { plan } = approve(ctx, planPath, { name: 'returnLast' });
  assert.deepEqual(plan.entries[0].blockers, []); applyIconEditPlan(ctx, planPath);
  assert.match(fs.readFileSync(consumer, 'utf8'), /Icons.koochIconRegistry.returnLast/);
});

test('rejects name conflicts, reserved names, extra fields and arbitrary asset changes', () => {
  const { ctx } = fixture();
  assert.throws(() => createIconEditPlan(ctx, 'turnBack', choice({ name: 'othEr' })), /conflict/);
  assert.throws(() => createIconEditPlan(ctx, 'turnBack', choice({ name: 'constructor' })), /semantic/);
  assert.throws(() => createIconEditPlan(ctx, 'turnBack', choice({ src: '/svgs/arbitrary.svg' })), /fields/);
});

for (const part of ['consumer', 'new dependency', 'asset', 'docs']) test(`stale ${part} rejects the entire edit`, () => {
  const { ctx, planPath, consumer } = fixture(); approve(ctx, planPath);
  const changed = part === 'consumer' ? consumer : part === 'new dependency' ? path.join(ctx.root, 'frontend', 'New.tsx') : part === 'asset' ? path.join(ctx.target, 'fixed.svg') : ctx.docs;
  fs.appendFileSync(changed, '\n');
  assert.throws(() => applyIconEditPlan(ctx, planPath), /Stale/);
  assert.equal(readIconMetadata(ctx, 'turnBack').metadata.usage, 'Old purpose');
});

test('shares the import lock, rechecks under lock and rolls back an ordinary publication failure', () => {
  const { ctx, planPath } = fixture(); approve(ctx, planPath);
  const lock = path.join(ctx.root, '.icon-import.lock'); fs.writeFileSync(lock, 'other operation');
  assert.throws(() => applyIconEditPlan(ctx, planPath), /EEXIST/); fs.unlinkSync(lock);
  assert.throws(() => applyIconEditPlan(ctx, planPath, { beforePublish() { fs.appendFileSync(ctx.docs, '\n'); } }), /Stale/);
  assert.equal(readIconMetadata(ctx, 'turnBack').metadata.usage, 'Old purpose');
});

test('ordinary publication failure restores all consumer/registry/docs files atomically', t => {
  const { ctx, consumer, planPath } = fixture(`import {KoochIcon} from './components/KoochIcon'; export const C=()=> <KoochIcon name="turnBack"/>;`);
  approve(ctx, planPath, { name: 'returnLast' });
  const before = [consumer, ctx.registry, ctx.docs].map(file => fs.readFileSync(file));
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => { if (to === ctx.docs) throw new Error('fixture publication failure'); return rename(from, to); });
  assert.throws(() => applyIconEditPlan(ctx, planPath), /fixture publication failure/);
  for (const [index, file] of [consumer, ctx.registry, ctx.docs].entries()) assert.deepEqual(fs.readFileSync(file), before[index]);
  assert.equal(fs.existsSync(path.join(ctx.root, '.icon-import.lock')), false);
});

test('session ownership, review hash, explicit confirmation, duplicate apply and environment guards are reused', () => {
  const { service, ctx } = fixture();
  const review = service.stageEdit('turnBack', choice(), owner);
  assert.throws(() => service.applyEdit(review.sessionId, review.reviewHash, true, 'b'.repeat(64)), error => error.status === 403);
  assert.throws(() => service.applyEdit(review.sessionId, '0'.repeat(64), true, owner), error => error.status === 409);
  assert.throws(() => service.applyEdit(review.sessionId, review.reviewHash, false, owner), error => error.status === 400);
  assert.equal(service.applyEdit(review.sessionId, review.reviewHash, true, owner).idempotent, false);
  assert.equal(service.applyEdit(review.sessionId, review.reviewHash, true, owner).idempotent, true);
  assert.equal(validate(ctx).registered, 2);
  process.env.NODE_ENV = 'production';
  for (const run of [() => service.metadata('turnBack'), () => service.stageEdit('turnBack', choice(), owner), () => service.applyEdit(review.sessionId, review.reviewHash, true, owner)]) assert.throws(run, error => error.status === 404);
});

test('approved metadata editing preserves all 57 mappings except the explicitly reviewed fields', () => {
  const { ctx, planPath } = fixture();
  const source = fs.readFileSync(ctx.registry, 'utf8');
  fs.writeFileSync(ctx.registry, source.replace('other: {', Array.from({ length: 55 }, (_, i) => `approved${i}: {src: "/svgs/fixed.svg", category: "status"}, `).join('') + 'other: {'));
  const initial = readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries;
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(initial, { turnBack: 'Old purpose' }));
  approve(ctx, planPath, { mirrorInRtl: true }); applyIconEditPlan(ctx, planPath);
  const updated = readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries;
  assert.equal(Object.keys(updated).length, 57);
  for (const [name, entry] of Object.entries(initial)) if (name !== 'turnBack') assert.deepEqual(updated[name], entry);
  assert.equal(updated.turnBack.src, initial.turnBack.src);
});
