import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { context, inspectSvg, readRegistry, inventoryBlock, check, createPlan, applyPlan, validate, main } from './icons.mjs';

const roots = [];
afterEach(() => {
  mock.restoreAll();
  for (const root of roots.splice(0)) {
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('kooch-icons-test-'));
    fs.rmSync(root, { recursive: true });
  }
});
const svg = (data = 'M0 0 L4 0 L4 4 Z', comment = '') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${comment}<path d="${data}" fill="#212121"/></svg>`);

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kooch-icons-test-')); roots.push(root);
  const ctx = context(root);
  for (const directory of [ctx.source, ctx.target, path.dirname(ctx.registry), path.dirname(ctx.docs)]) fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(ctx.target, 'existing.svg'), svg());
  fs.writeFileSync(ctx.registry, `// keep this approved comment\nexport const koochIconRegistry = {\nexisting: {src: "/svgs/existing.svg", category: "status"}\n} as const satisfies Record<string, unknown>;\nexport type Name = keyof typeof koochIconRegistry;\n`);
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries, { existing: 'Existing status' }) + '\nTail must remain.\n');
  fs.writeFileSync(path.join(ctx.source, 'fresh.svg'), svg('M1 1L8 1L8 8Z', '<!-- Copyright Fixture; SPDX-License-Identifier: MIT -->'));
  return ctx;
}
function approve(ctx, edit = () => {}) {
  const plan = createPlan(ctx); plan.approved = true;
  for (const entry of plan.entries) { entry.approved = true; entry.category = 'actions'; entry.usage = 'Fresh action'; entry.licenseReview = 'Fixture license reviewed'; }
  edit(plan);
  const planPath = path.join(ctx.root, 'plan.json'); fs.writeFileSync(planPath, JSON.stringify(plan));
  return planPath;
}
const bytesAt = file => fs.readFileSync(file);

test('valid path geometry, dimensions, license comments and digit/exponent forms', () => {
  const result = inspectSvg(svg('M1e0 1L8 1L8 8Z', '<!-- SPDX-License-Identifier: MIT -->'));
  assert.equal(result.licensePresent, true);
  assert.deepEqual(result.viewBox, [0, 0, 24, 24]);
  assert.equal(inspectSvg(svg()).licensePresent, false);
});

for (const [name, source] of [
  ['script', '<script/>'], ['foreign content', '<foreignObject/>'], ['external image', '<image href="https://bad/"/>'],
  ['event', '<path d="M0 0L1 1" onload="x"/>'], ['CSS', '<path d="M0 0L1 1" style="fill:red"/>'],
  ['reference', '<path d="M0 0L1 1" fill="url(#x)"/>'], ['unknown shape', '<circle r="bad"/>'],
]) test(`rejects unsafe/unsupported ${name}`, () => assert.throws(() => inspectSvg(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${source}</svg>`))));

test('rejects malformed XML, DTD, missing/zero viewBox, invisible mask, invalid path and dimensions', () => {
  for (const source of [Buffer.from('<svg>'), Buffer.from('<!DOCTYPE svg [<!ENTITY x "x">]>' + svg()), svg().toString().replace('viewBox="0 0 24 24"', ''), svg().toString().replace('0 0 24 24', '0 0 0 24'), svg().toString().replace('#212121', 'transparent'), svg('M0 0 L1'), svg('M0 0 A1 1 0 2 0 1 1'), svg().toString().replace('width="24"', 'width="12"')]) assert.throws(() => inspectSvg(Buffer.from(source)));
});

test('detects relative/absolute, implicit lineto and H/V equivalence, ignoring class/color/comments', () => {
  const a = inspectSvg(svg('M0 0L4 0L4 4Z'));
  const b = inspectSvg(Buffer.from(svg('m0 0h4v4z', '<!-- license MIT -->').toString().replace('#212121', '#ffffff')));
  assert.equal(a.geometryHash, b.geometryHash);
  assert.notEqual(a.hash, b.hash);
});

test('check is read-only and reports reuse, exact/geometry candidate duplicates and missing license', () => {
  const ctx = fixture();
  fs.writeFileSync(path.join(ctx.source, 'exact.svg'), svg());
  fs.writeFileSync(path.join(ctx.source, 'equivalent.svg'), svg('m0 0h4v4z'));
  fs.writeFileSync(path.join(ctx.source, 'another.svg'), svg());
  const before = bytesAt(ctx.registry); const report = check(ctx);
  const exact = report.find(entry => entry.source === 'exact.svg');
  assert.equal(exact.status, 'reuse'); assert.equal(exact.target, '/svgs/existing.svg');
  assert.equal(exact.matchType, 'exact');
  assert.equal(report.find(entry => entry.source === 'equivalent.svg').matchType, 'geometry');
  assert.ok(exact.candidateExactDuplicates.includes('another.svg'));
  assert.ok(exact.candidateDuplicates.includes('equivalent.svg'));
  assert.ok(exact.warnings[0].includes('license'));
  assert.deepEqual(bytesAt(ctx.registry), before); assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('reports different same-name and semantic-name conflicts', () => {
  const ctx = fixture();
  fs.writeFileSync(path.join(ctx.source, 'existing.svg'), svg('M2 2L8 2L8 8Z'));
  const entry = check(ctx).find(item => item.source === 'existing.svg');
  assert.equal(entry.status, 'filename-conflict'); assert.equal(entry.semanticConflict, true);
});

test('approved import preserves exact bytes/comments, originals, existing files and AST consumers; updates docs', () => {
  const ctx = fixture(), original = bytesAt(path.join(ctx.source, 'fresh.svg')), existing = bytesAt(path.join(ctx.target, 'existing.svg'));
  const planPath = approve(ctx, plan => { plan.entries[0].name = 'approvedAction'; plan.entries[0].mirrorInRtl = true; });
  assert.deepEqual(applyPlan(ctx, planPath), { imported: 1, reused: 0, registered: 1, idempotent: false });
  assert.deepEqual(bytesAt(path.join(ctx.target, 'fresh.svg')), original);
  assert.deepEqual(bytesAt(path.join(ctx.source, 'fresh.svg')), original);
  assert.deepEqual(bytesAt(path.join(ctx.target, 'existing.svg')), existing);
  const code = fs.readFileSync(ctx.registry, 'utf8');
  assert.ok(code.includes('keep this approved comment')); assert.ok(code.includes('keyof typeof koochIconRegistry'));
  assert.equal(readRegistry(code).entries.approvedAction.mirrorInRtl, true);
  assert.equal(validate(ctx).registered, 2);
  assert.ok(fs.readFileSync(ctx.docs, 'utf8').endsWith('Tail must remain.\n'));
  assert.deepEqual(applyPlan(ctx, planPath), { imported: 0, idempotent: true });
});

test('reuse existing geometry without overwriting it and without adding a duplicate file', () => {
  const ctx = fixture(); fs.writeFileSync(path.join(ctx.source, 'fresh.svg'), svg('m0 0h4v4z'));
  const existing = bytesAt(path.join(ctx.target, 'existing.svg'));
  const planPath = approve(ctx, plan => { plan.entries[0].category = 'status'; });
  assert.equal(applyPlan(ctx, planPath).imported, 0);
  assert.deepEqual(bytesAt(path.join(ctx.target, 'existing.svg')), existing);
  assert.equal(fs.readdirSync(ctx.target).length, 1);
});

for (const location of ['source', 'target', 'registry', 'docs']) test(`rejects stale ${location} snapshot without writes`, () => {
  const ctx = fixture(), planPath = approve(ctx);
  const file = location === 'source' ? path.join(ctx.source, 'fresh.svg') : location === 'target' ? path.join(ctx.target, 'existing.svg') : ctx[location];
  fs.appendFileSync(file, '\n');
  const registry = bytesAt(ctx.registry), docs = bytesAt(ctx.docs);
  assert.throws(() => applyPlan(ctx, planPath), /Stale/);
  assert.deepEqual(bytesAt(ctx.registry), registry); assert.deepEqual(bytesAt(ctx.docs), docs);
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false);
});

test('rejects unapproved plan, absent license review and changed applied approval', () => {
  const ctx = fixture(); const planPath = approve(ctx, plan => { plan.approved = false; });
  assert.throws(() => applyPlan(ctx, planPath), /approval/);
  let plan = JSON.parse(fs.readFileSync(planPath)); plan.approved = true; plan.entries[0].licenseReview = ''; fs.writeFileSync(planPath, JSON.stringify(plan));
  assert.throws(() => applyPlan(ctx, planPath), /license/);
  plan.entries[0].licenseReview = 'Reviewed'; fs.writeFileSync(planPath, JSON.stringify(plan)); applyPlan(ctx, planPath);
  plan = JSON.parse(fs.readFileSync(planPath)); plan.entries[0].name = 'changed'; fs.writeFileSync(planPath, JSON.stringify(plan));
  assert.throws(() => applyPlan(ctx, planPath), /Applied plan/);
});

test('one invalid approved candidate aborts the entire batch before any asset or metadata write', () => {
  const ctx = fixture(); fs.writeFileSync(path.join(ctx.source, 'unsafe.svg'), Buffer.from('<svg><script/></svg>'));
  const planPath = approve(ctx), before = bytesAt(ctx.registry);
  assert.throws(() => applyPlan(ctx, planPath), /Invalid\/conflicting/);
  assert.deepEqual(bytesAt(ctx.registry), before); assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('semantic collision, duplicate approvals, equivalent batches and path tampering never partially import', () => {
  for (const change of [
    plan => { plan.entries[0].name = 'existing'; },
    plan => { plan.entries.push({ ...plan.entries[0] }); },
    plan => { plan.entries[0].target = '/svgs/../outside.svg'; },
  ]) {
    const ctx = fixture(), planPath = approve(ctx, change);
    assert.throws(() => applyPlan(ctx, planPath)); assert.equal(fs.readdirSync(ctx.target).length, 1);
  }
  const ctx = fixture(); fs.writeFileSync(path.join(ctx.source, 'other.svg'), svg('m1 1h7v7z'));
  assert.throws(() => applyPlan(ctx, approve(ctx)), /Equivalent approved/);
  assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('rechecks after staging and rejects external changes; exclusive lock prevents concurrent importer', () => {
  const ctx = fixture(), planPath = approve(ctx);
  assert.throws(() => applyPlan(ctx, planPath, { beforePublish: () => fs.appendFileSync(ctx.registry, '\n// concurrent') }), /Stale/);
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false);
  assert.ok(fs.readFileSync(ctx.registry, 'utf8').includes('concurrent'));
  fs.writeFileSync(path.join(ctx.root, '.icon-import.lock'), 'another importer');
  assert.throws(() => applyPlan(ctx, planPath));
});

test('publication failure rolls back only its own new assets and preserves prior metadata', () => {
  const ctx = fixture(), planPath = approve(ctx), before = bytesAt(ctx.registry);
  const original = fs.renameSync;
  fs.renameSync = () => { throw new Error('injected publication failure'); };
  try { assert.throws(() => applyPlan(ctx, planPath), /injected/); }
  finally { fs.renameSync = original; }
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false);
  assert.deepEqual(bytesAt(ctx.registry), before);
  assert.equal(fs.existsSync(path.join(ctx.root, '.icon-import.lock')), false);
});

test('documentation mismatch, duplicate registry keys and unsupported registry expressions are rejected', () => {
  const ctx = fixture(); fs.appendFileSync(ctx.docs, '');
  fs.writeFileSync(ctx.docs, fs.readFileSync(ctx.docs, 'utf8').replace('| status |', '| actions |'));
  assert.throws(() => validate(ctx), /Documentation/);
  assert.throws(() => readRegistry('export const koochIconRegistry = { ...other };'));
  assert.throws(() => readRegistry('export const koochIconRegistry = { x:{src:"/svgs/a.svg",category:"actions"}, x:{src:"/svgs/b.svg",category:"actions"} };'), /Duplicate/);
});

test('CLI review-plan creation and apply use explicit flags and do not overwrite plans', () => {
  mock.method(console, 'log', () => {});
  const ctx = fixture(), planPath = path.join(ctx.root, 'review.json');
  for (const command of ['check', 'list', 'validate']) main([command], ctx);
  main(['import', '--plan', planPath], ctx);
  assert.equal(fs.readdirSync(ctx.target).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(planPath)).approved, false);
  assert.throws(() => main(['import', '--plan', planPath], ctx));
  assert.throws(() => main(['import', '--plan', planPath, '--apply'], ctx), /approval/);
  const plan = JSON.parse(fs.readFileSync(planPath)); plan.approved = true;
  plan.entries[0].approved = true; plan.entries[0].licenseReview = 'Fixture license';
  fs.writeFileSync(planPath, JSON.stringify(plan));
  main(['import', '--plan', planPath, '--apply'], ctx);
  assert.equal(fs.readdirSync(ctx.target).length, 2);
  main(['validate'], ctx);
  assert.throws(() => main(['import', '--plan', path.join(ctx.target, 'bad.json')], ctx));
  assert.throws(() => main(['import', '--apply'], ctx));
  assert.throws(() => main(['check', '--unknown'], ctx));
});

test('detects proposed-name collisions and new target files invalidate the plan', () => {
  const ctx = fixture();
  fs.writeFileSync(path.join(ctx.source, 'fresh-1.svg'), svg('M2 2L8 2L8 8Z'));
  fs.writeFileSync(path.join(ctx.source, 'fresh1.svg'), svg('M3 3L8 3L8 8Z'));
  const report = check(ctx);
  assert.equal(report.find(item => item.source === 'fresh-1.svg').semanticConflict, true);
  assert.deepEqual(report.find(item => item.source === 'fresh1.svg').proposedNameConflicts, ['fresh-1.svg']);
  const planPath = approve(ctx, plan => { plan.entries.forEach(entry => { entry.approved = entry.source === 'fresh.svg'; }); });
  fs.writeFileSync(path.join(ctx.target, 'added.svg'), svg('M5 5L8 5L8 8Z'));
  assert.throws(() => applyPlan(ctx, planPath), /Stale/);
});

test('failure after metadata publication restores registry and docs as well as assets', () => {
  const ctx = fixture(), planPath = approve(ctx), beforeRegistry = bytesAt(ctx.registry), beforeDocs = bytesAt(ctx.docs);
  const original = fs.renameSync;
  let calls = 0;
  fs.renameSync = (...args) => { if (++calls === 3) throw new Error('receipt failure'); return original(...args); };
  try { assert.throws(() => applyPlan(ctx, planPath), /receipt failure/); }
  finally { fs.renameSync = original; }
  assert.deepEqual(bytesAt(ctx.registry), beforeRegistry); assert.deepEqual(bytesAt(ctx.docs), beforeDocs);
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false);
  assert.equal(JSON.parse(fs.readFileSync(planPath)).applied, undefined);
});

test('importer lock blocks a valid competing plan without disturbing its lock owner', () => {
  const ctx = fixture(), planPath = approve(ctx), lock = path.join(ctx.root, '.icon-import.lock');
  fs.writeFileSync(lock, 'existing owner');
  assert.throws(() => applyPlan(ctx, planPath), /EEXIST/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'existing owner');
  assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('rejects invalid stroke/opacity, transform arity, nested geometry and coordinate overflow', () => {
  for (const source of [
    svg().toString().replace('fill="#212121"', 'stroke-width="NaN"'),
    svg().toString().replace('fill="#212121"', 'opacity=""'),
    svg().toString().replace('fill="#212121"', 'transform="translate(1 2 3)"'),
    svg().toString().replace('/></svg>', '><path d="M0 0L1 1"/></path></svg>'),
    svg('M1e308 1c1e308 0 0 0 -1e308 0'),
    svg('Z'),
    Buffer.concat([svg(), Buffer.from([0xff])]),
  ]) assert.throws(() => inspectSvg(Buffer.from(source)));
});
