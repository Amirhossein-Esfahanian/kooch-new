import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { context, inventoryBlock, readRegistry, validate } from './icons.mjs';
import { createIconImportService } from './icon-import-server.mjs';

const roots = [], originalEnv = process.env.NODE_ENV;
afterEach(() => {
  if (originalEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalEnv;
  for (const root of roots.splice(0)) {
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('kooch-import-http-test-'));
    fs.rmSync(root, { recursive: true });
  }
});
const owner = 'a'.repeat(64), other = 'b'.repeat(64);
const svg = geometry => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- Copyright Fixture; SPDX-License-Identifier: MIT --><path d="${geometry}"/></svg>`);
const fresh = svg('M1 1L8 1L8 8Z');
const file = (filename = 'fresh.svg', bytes = fresh) => ({ filename, base64: bytes.toString('base64') });
const choices = review => review.entries.map(({ source, name, category, usage, mirrorInRtl }) => ({ source, name, category, usage, mirrorInRtl, approved: true, licenseReview: 'MIT; fixture source and usage reviewed' }));
function fixture() {
  process.env.NODE_ENV = 'development';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kooch-import-http-test-')); roots.push(root);
  const ctx = context(root);
  for (const dir of [ctx.source, ctx.target, path.dirname(ctx.registry), path.dirname(ctx.docs)]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(ctx.source, 'untouched.svg'), fresh);
  fs.writeFileSync(path.join(ctx.target, 'existing.svg'), svg('M0 0L4 0L4 4Z'));
  fs.writeFileSync(ctx.registry, `export const koochIconRegistry = {\n${Array.from({ length: 57 }, (_, i) => `old${i}: {src: "/svgs/existing.svg", category: "status", mirrorInRtl: false}`).join(',\n')}\n} as const;`);
  const existing = readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries;
  fs.writeFileSync(ctx.docs, '# Icons\n' + inventoryBlock(existing, {}) + '\nTail.');
  let time = Date.now();
  const stagingRoot = path.join(root, 'private');
  const service = createIconImportService({ root, stagingRoot, now: () => time });
  return { ctx, service, stagingRoot, existing, advance: ms => { time += ms; } };
}
const status = code => error => error.name === 'IconImportError' && error.status === code;

test('stages without canonical writes; imports exact validated bytes and preserves all 57 mappings, originals and docs', () => {
  const { ctx, service, existing } = fixture();
  const before = fs.readFileSync(ctx.registry), source = fs.readFileSync(path.join(ctx.source, 'untouched.svg'));
  const review = service.stage([file()], owner);
  assert.deepEqual(fs.readFileSync(ctx.registry), before); assert.equal(fs.readdirSync(ctx.target).length, 1);
  assert.equal(review.entries[0].preview, 'data:image/svg+xml;base64,' + fresh.toString('base64'));
  assert.equal(review.entries[0].approved, false);
  const result = service.apply(review.sessionId, choices(review), true, owner);
  assert.deepEqual(result, { imported: 1, reused: 0, registered: 1, idempotent: false });
  const after = readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries;
  for (const [name, entry] of Object.entries(existing)) assert.deepEqual(after[name], entry);
  assert.deepEqual(fs.readFileSync(path.join(ctx.target, 'fresh.svg')), fresh);
  assert.deepEqual(fs.readFileSync(path.join(ctx.source, 'untouched.svg')), source);
  assert.deepEqual(validate(ctx), { registered: 58, documentationConsistent: true });
  assert.equal(service.apply(review.sessionId, choices(review), true, owner).idempotent, true);
});

test('invalid content has no preview, conflicts and duplicates are reported; failed batch publishes nothing', () => {
  const { ctx, service } = fixture();
  const review = service.stage([file(), file('bad.svg', Buffer.from('<svg><script/></svg>')), file('existing.svg', fresh)], owner);
  assert.equal(review.entries.find(entry => entry.source === 'bad.svg').preview, undefined);
  assert.equal(review.entries.find(entry => entry.source === 'existing.svg').status, 'filename-conflict');
  assert.deepEqual(review.entries.find(entry => entry.source === 'fresh.svg').duplicates, ['existing.svg']);
  const before = fs.readFileSync(ctx.registry);
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(400));
  assert.deepEqual(fs.readFileSync(ctx.registry), before); assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('reuses equivalent asset under a new semantic name, never edits an existing mapping', () => {
  const { ctx, service } = fixture();
  const review = service.stage([file('alias.svg', svg('m0 0h4v4z'))], owner);
  assert.equal(review.entries[0].status, 'reuse'); assert.equal(review.entries[0].matchType, 'geometry');
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(409));
  const edits = choices(review); edits[0].name = 'safeAlias';
  assert.equal(service.apply(review.sessionId, edits, true, owner).reused, 1);
  assert.equal(fs.readdirSync(ctx.target).length, 1);
});

test('explicit approval, license evidence and server-owned plan identity are required', () => {
  const { service } = fixture(); const review = service.stage([file()], owner);
  assert.throws(() => service.apply(review.sessionId, choices(review), false, owner), status(400));
  const edits = choices(review); edits[0].licenseReview = '';
  assert.throws(() => service.apply(review.sessionId, edits, true, owner), status(400));
  edits[0].licenseReview = 'MIT reviewed'; edits[0].target = '/arbitrary';
  assert.throws(() => service.apply(review.sessionId, edits, true, owner), status(400));
  delete edits[0].target; edits[0].source = '../fresh.svg';
  assert.throws(() => service.apply(review.sessionId, edits, true, owner), status(400));
});

test('engine semantic-name errors are localized without weakening its validation or publishing files', () => {
  const { ctx, service } = fixture(); const review = service.stage([file()], owner), edits = choices(review);
  edits[0].name = 'Invalid-name';
  assert.throws(() => service.apply(review.sessionId, edits, true, owner), error => error.status === 400 && error.message.startsWith('نام معنایی باید'));
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false);
});

test('ownership, expiration and environment are enforced even without HTTP', () => {
  const { service, advance } = fixture(); const review = service.stage([file()], owner);
  assert.throws(() => service.apply(review.sessionId, choices(review), true, other), status(403));
  assert.throws(() => service.apply('../escape', choices(review), true, owner), status(400));
  advance(30 * 60 * 1000);
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(409));
  process.env.NODE_ENV = 'production';
  assert.throws(() => service.stage([file()], owner), status(404));
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(404));
});

for (const part of ['asset', 'registry', 'docs', 'staging']) test(`rejects stale ${part} snapshots without partial import`, () => {
  const { ctx, service, stagingRoot } = fixture(); const review = service.stage([file()], owner);
  const changed = part === 'asset' ? path.join(ctx.target, 'existing.svg') : part === 'staging' ? path.join(stagingRoot, review.sessionId, 'files', 'fresh.svg') : ctx[part];
  fs.appendFileSync(changed, '\n');
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(409));
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false);
});

test('shared CLI lock and per-session lock reject concurrent publication; retry remains valid', () => {
  const { ctx, service, stagingRoot } = fixture(); const review = service.stage([file()], owner);
  const globalLock = path.join(ctx.root, '.icon-import.lock'); fs.writeFileSync(globalLock, 'other process');
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(409));
  assert.equal(fs.existsSync(path.join(ctx.target, 'fresh.svg')), false); fs.unlinkSync(globalLock);
  const sessionLock = path.join(stagingRoot, review.sessionId, 'apply.lock'); fs.writeFileSync(sessionLock, 'other request');
  assert.throws(() => service.apply(review.sessionId, choices(review), true, owner), status(409)); fs.unlinkSync(sessionLock);
  assert.equal(service.apply(review.sessionId, choices(review), true, owner).imported, 1);
});

test('rejects unsafe filenames, extra fields, duplicate filenames, invalid base64 and oversized uploads', () => {
  const { service } = fixture();
  for (const files of [[file('../escape.svg')], [file('C:\\bad.svg')], [file('bad.SVG')], [file('con.svg')], [file('file name.svg')], [file(), file()], [{ ...file(), command: 'anything' }], [{ ...file(), base64: '@@@@' }], [file('huge.svg', Buffer.alloc(256 * 1024 + 1))], Array.from({ length: 9 }, () => file())]) {
    assert.throws(() => service.stage(files, owner), status(400));
  }
});
