import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { addIconRevisionWrite } from './icon-replacement-history.mjs';

const parser = new (new JSDOM('').window.DOMParser)();
const categories = ['actions', 'controls', 'navigation', 'status', 'files'];
const begin = '<!-- icons:inventory:start -->';
const end = '<!-- icons:inventory:end -->';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const fail = message => { throw new Error(message); };
export function validateSemanticName(name) {
  assert(typeof name === 'string' && /^[a-z][a-zA-Z0-9]*$/.test(name) && !['__proto__', 'constructor', 'prototype'].includes(name), 'Invalid semantic name');
}
export function validateIconMetadata(entry) {
  validateSemanticName(entry.name);
  assert(categories.includes(entry.category) && typeof entry.mirrorInRtl === 'boolean' && typeof entry.usage === 'string' && entry.usage.trim(), 'Category, RTL and usage approval required');
  assert(typeof entry.licenseReview === 'string' && entry.licenseReview.trim(), 'Explicit license review/evidence required (metadata is not legal approval)');
}
const numbers = value => value.trim().split(/[\s,]+/).map(Number);
const numberPattern = /[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi;

// Canonicalize supported SVG path commands, validating arity and arc flags.
// This deliberately does not claim arbitrary geometric equivalence.
function pathData(value) {
  const tokens = value.match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? [];
  assert(tokens.join('').toLowerCase() === value.replace(/[\s,]/g, '').toLowerCase(), 'Invalid path characters');
  const arities = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
  let i = 0, command, x = 0, y = 0, startX = 0, startY = 0;
  const result = [];
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++];
    assert(command, 'Missing path command');
    const upper = command.toUpperCase(), relative = command !== upper;
    if (upper === 'Z') { assert(result.length, 'Path must start with moveto'); result.push(['Z']); x = startX; y = startY; command = null; continue; }
    const count = arities[upper];
    assert(count && i + count <= tokens.length, 'Invalid path command/arity');
    const values = tokens.slice(i, i + count).map(Number);
    assert(values.every(Number.isFinite), 'Invalid path number');
    i += count;
    assert(result.length || upper === 'M', 'Path must start with moveto');
    if (upper === 'A') assert(values[0] >= 0 && values[1] >= 0 && [0, 1].includes(values[3]) && [0, 1].includes(values[4]), 'Invalid arc');
    if (upper === 'H') { x = values[0] + (relative ? x : 0); result.push(['L', x, y]); }
    else if (upper === 'V') { y = values[0] + (relative ? y : 0); result.push(['L', x, y]); }
    else {
      for (let n = upper === 'A' ? 5 : 0; n < values.length; n += 2) {
        if (relative) { values[n] += x; values[n + 1] += y; }
      }
      assert(values.every(Number.isFinite), 'Path coordinate overflow');
      x = values.at(-2); y = values.at(-1);
      if (upper === 'M') { startX = x; startY = y; command = relative ? 'l' : 'L'; }
      result.push([upper, ...values]);
    }
    assert(Number.isFinite(x) && Number.isFinite(y), 'Path coordinate overflow');
  }
  assert(result.length > 0, 'Empty path');
  return result;
}

export function inspectSvg(bytes) {
  assert(bytes.length > 0 && bytes.length <= 256 * 1024, 'SVG must be nonempty and at most 256KiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  assert(!/<!DOCTYPE|<!ENTITY|<\?/i.test(text.replace(/^\uFEFF?<\?xml\s[^?]*\?>/i, '')), 'DTD/entities/processing instructions forbidden');
  const doc = parser.parseFromString(text, 'image/svg+xml');
  assert(!doc.querySelector('parsererror'), 'Invalid SVG XML');
  const root = doc.documentElement;
  assert(root.localName === 'svg' && root.namespaceURI === 'http://www.w3.org/2000/svg', 'Invalid SVG namespace/root');
  const viewBox = numbers(root.getAttribute('viewBox') ?? '');
  assert(viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0, 'Invalid/missing viewBox');
  for (const axis of ['width', 'height']) {
    const value = root.getAttribute(axis);
    if (value !== null) assert(/^\d+(?:\.\d+)?(?:px)?$/.test(value) && Number.isFinite(parseFloat(value)) && parseFloat(value) > 0, 'Invalid dimension');
  }
  if (root.hasAttribute('width') && root.hasAttribute('height')) {
    assert(Math.abs(parseFloat(root.getAttribute('width')) / parseFloat(root.getAttribute('height')) - viewBox[2] / viewBox[3]) < 1e-10, 'Intrinsic/viewBox aspect mismatch');
  }
  const tags = new Set(['svg', 'g', 'path', 'title', 'desc']);
  const paints = ['fill', 'stroke', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-rule', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit'];
  const attrs = new Set(['xmlns', 'viewBox', 'width', 'height', 'class', 'id', 'data-color', 'd', 'transform', 'preserveAspectRatio', ...paints]);
  const geometry = [];
  let count = 0;
  function walk(element, inherited = {}, transforms = [], opacity = 1, depth = 1) {
    assert(++count <= 2048 && depth <= 32, 'SVG complexity limit');
    assert(tags.has(element.localName) && element.namespaceURI === root.namespaceURI && (element === root || element.localName !== 'svg'), 'Unsupported/unsafe SVG element');
    if (['title', 'desc'].includes(element.localName)) assert(element.children.length === 0, 'Non-text metadata');
    if (element.localName === 'path') assert([...element.children].every(child => ['title', 'desc'].includes(child.localName)), 'Geometry nested inside path');
    const local = {};
    for (const attribute of element.attributes) {
      const { name, value } = attribute;
      assert(attrs.has(name) && !/^on/i.test(name) && !/(?:url\s*\(|javascript:|data:|https?:|@import)/i.test(value.replace(/\s/g, '')) || name === 'xmlns' && value === root.namespaceURI, `Unsafe/unsupported attribute ${name}`);
      assert(!['d', 'viewBox', 'width', 'height', 'xmlns', 'preserveAspectRatio'].includes(name) || name === 'd' && element.localName === 'path' || name !== 'd' && element === root, `Misplaced attribute ${name}`);
      if (name === 'preserveAspectRatio') assert(/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value), 'Invalid aspect-ratio policy');
      if (name === 'fill' || name === 'stroke') {
        assert(/^(?:none|currentColor|transparent|#[\da-f]{3}|#[\da-f]{6})$/i.test(value), 'Unsupported/nonopaque paint');
        local[name] = /^(none|transparent)$/i.test(value) ? 'none' : 'solid';
      } else if (paints.includes(name)) {
        if (name.includes('opacity')) assert(value.trim() && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1, 'Invalid opacity');
        if (['stroke-width', 'stroke-miterlimit'].includes(name)) assert(value.trim() && Number.isFinite(Number(value)) && Number(value) >= 0, 'Invalid stroke number');
        if (['fill-rule', 'clip-rule'].includes(name)) assert(['nonzero', 'evenodd'].includes(value), 'Invalid fill rule');
        if (name === 'stroke-linecap') assert(['butt', 'round', 'square'].includes(value), 'Invalid stroke cap');
        if (name === 'stroke-linejoin') assert(['miter', 'round', 'bevel'].includes(value), 'Invalid stroke join');
        local[name] = value;
      }
    }
    const next = { ...inherited, ...local };
    const nextOpacity = opacity * Number(local.opacity ?? 1);
    delete next.opacity;
    const transform = element.getAttribute('transform');
    if (transform) {
      assert(/^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([\d.,+eE\s-]+\)\s*)+$/.test(transform), 'Invalid transform');
      for (const part of transform.matchAll(/([a-zA-Z]+)\s*\(([^)]+)\)/g)) {
        const values = numbers(part[2]);
        assert(values.every(Number.isFinite) && ({ matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewX: [1], skewY: [1] })[part[1]].includes(values.length), 'Invalid transform values');
      }
      transforms = [...transforms, transform.replace(/\s+/g, ' ').trim()];
    }
    if (!['svg', 'g', 'title', 'desc'].includes(element.localName)) {
      const shape = {};
      for (const a of element.attributes) if (!attrs.has(a.name) || !['class', 'id', 'data-color', 'transform', ...paints].includes(a.name)) shape[a.name] = a.value;
      if (element.localName === 'path') shape.d = pathData(element.getAttribute('d') ?? '');
      geometry.push({ tag: element.localName, shape: Object.fromEntries(Object.entries(shape).sort()), paint: Object.fromEntries(Object.entries({ fill: 'solid', stroke: 'none', ...next }).sort()), opacity: nextOpacity, transforms });
    }
    for (const node of element.childNodes) {
      if (node.nodeType === 1) walk(node, next, transforms, nextOpacity, depth + 1);
      else if (node.nodeType === 3) assert(!node.textContent.trim() || ['title', 'desc'].includes(element.localName), 'Unsupported SVG text');
      else assert(node.nodeType === 8, 'Unsupported SVG content');
    }
  }
  walk(root);
  assert(geometry.length, 'No mask geometry');
  assert(geometry.some(item => item.opacity > 0 && (item.paint.fill !== 'none' && Number(item.paint['fill-opacity'] ?? 1) > 0 || item.paint.stroke !== 'none' && Number(item.paint['stroke-opacity'] ?? 1) > 0)), 'Invisible mask');
  return { hash: hash(bytes), geometryHash: hash(JSON.stringify({ viewBox, geometry })), viewBox, licensePresent: /(?:<!--[^]*?(?:copyright|license|SPDX)[^]*?-->|<(?:title|desc)[^>]*>[^<]*(?:copyright|license|SPDX))/i.test(text) };
}

export function files(directory) {
  if (!fs.existsSync(directory)) return [];
  assert(!fs.lstatSync(directory).isSymbolicLink(), `Symlink directory not supported: ${directory}`);
  return fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const full = path.join(directory, entry.name);
    assert(!entry.isSymbolicLink(), `Symlink not supported: ${full}`);
    return entry.isDirectory() ? files(full) : [full];
  });
}

export function context(root) {
  return { root: path.resolve(root), source: path.join(root, 'icon-candidates'), target: path.join(root, 'frontend/public/svgs'), registry: path.join(root, 'frontend/components/KoochIcon.tsx'), docs: path.join(root, 'docs/KoochIcons.md') };
}

function unwrap(expression) {
  while (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression;
}

export function readRegistry(text) {
  const file = ts.createSourceFile('KoochIcon.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert(!file.parseDiagnostics.length, 'Invalid registry TypeScript');
  const declarations = file.statements.filter(ts.isVariableStatement).flatMap(s => [...s.declarationList.declarations]).filter(d => d.name.getText(file) === 'koochIconRegistry');
  assert(declarations.length === 1 && declarations[0].initializer, 'Expected one central registry');
  const object = unwrap(declarations[0].initializer);
  assert(ts.isObjectLiteralExpression(object), 'Registry must remain a literal object');
  const entries = Object.create(null);
  const propertyName = node => ts.isIdentifier(node) || ts.isStringLiteral(node) ? node.text : fail('Unsupported registry key');
  for (const property of object.properties) {
    assert(ts.isPropertyAssignment(property) && ts.isObjectLiteralExpression(property.initializer), 'Unsupported registry entry');
    const name = propertyName(property.name);
    validateSemanticName(name);
    assert(!Object.keys(entries).some(key => key.toLowerCase() === name.toLowerCase()), `Duplicate semantic name: ${name}`);
    const entry = {};
    for (const member of property.initializer.properties) {
      assert(ts.isPropertyAssignment(member), 'Unsupported registry metadata');
      const key = propertyName(member.name);
      assert(!Object.hasOwn(entry, key), 'Duplicate registry metadata');
      const value = member.initializer;
      entry[key] = ts.isStringLiteral(value) ? value.text : value.kind === ts.SyntaxKind.TrueKeyword ? true : value.kind === ts.SyntaxKind.FalseKeyword ? false : fail('Registry metadata must be literal');
    }
    assert(/^\/svgs\/[a-z0-9/-]+\.svg$/.test(entry.src) && !entry.src.includes('..') && categories.includes(entry.category) && (entry.mirrorInRtl === undefined || typeof entry.mirrorInRtl === 'boolean'), 'Invalid registry metadata');
    entries[name] = entry;
  }
  return { file, object, entries };
}

function updateRegistry(text, additions) {
  const { file, object } = readRegistry(text);
  const fields = additions.map(entry => ts.factory.createPropertyAssignment(entry.name, ts.factory.createObjectLiteralExpression([
    ts.factory.createPropertyAssignment('src', ts.factory.createStringLiteral(entry.src)),
    ts.factory.createPropertyAssignment('category', ts.factory.createStringLiteral(entry.category)),
    ts.factory.createPropertyAssignment('mirrorInRtl', entry.mirrorInRtl ? ts.factory.createTrue() : ts.factory.createFalse()),
  ])));
  const transformed = ts.transform(file, [ctx => node => {
    const visit = current => current === object ? ts.factory.updateObjectLiteralExpression(object, [...object.properties, ...fields]) : ts.visitEachChild(current, visit, ctx);
    return ts.visitNode(node, visit);
  }]);
  try { return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(transformed.transformed[0]); }
  finally { transformed.dispose(); }
}

export function inventoryBounds(text) {
  const start = text.indexOf(begin), stop = text.indexOf(end);
  assert(start >= 0 && stop > start && text.indexOf(begin, start + begin.length) < 0 && text.indexOf(end, stop + end.length) < 0, 'Missing/duplicate managed inventory markers');
  return { start, stop: stop + end.length, content: text.slice(start, stop + end.length) };
}

const cell = value => String(value).replace(/[\r\n]/g, ' ').replace(/\|/g, '&#124;').replace(/</g, '&lt;');
export function inventoryBlock(entries, usage = {}, licenses = {}) {
  const withLicense = Object.keys(entries).some(name => licenses[name]);
  return [begin, '| Name | File under /svgs/ | Category | Mirror in RTL | Intended usage |' + (withLicense ? ' License review |' : ''), '| --- | --- | --- | --- | --- |' + (withLicense ? ' --- |' : ''), ...Object.entries(entries).map(([name, entry]) => `| \`${name}\` | ${entry.src.slice(6)} | ${entry.category} | ${entry.mirrorInRtl ?? false} | ${cell(usage[name] ?? name)} |` + (withLicense ? ` ${cell(licenses[name] ?? '')} |` : '')), end].join('\n');
}

export function documentationMetadata(text) {
  const usage = {}, licenses = {};
  const decode = value => value.replaceAll('&#124;', '|').replaceAll('&lt;', '<');
  for (const line of inventoryBounds(text).content.split(/\r?\n/)) {
    const cells = line.split('|').map(value => value.trim());
    const name = cells[1]?.match(/^`([a-z][a-zA-Z0-9]*)`$/)?.[1];
    if (!name || ![7, 8].includes(cells.length)) continue;
    usage[name] = decode(cells[5]); licenses[name] = cells.length === 8 ? decode(cells[6]) : '';
  }
  return { usage, licenses };
}

export function updateDocs(text, entries, descriptions, licenseReviews = {}) {
  const bounds = inventoryBounds(text);
  const current = documentationMetadata(text);
  return text.slice(0, bounds.start) + inventoryBlock(entries, { ...current.usage, ...descriptions }, { ...current.licenses, ...licenseReviews }) + text.slice(bounds.stop);
}

function snapshot(ctx) {
  const paths = [...files(ctx.source), ...files(ctx.target), ctx.registry, ctx.docs];
  return Object.fromEntries(paths.sort().map(file => [path.relative(ctx.root, file).replaceAll('\\', '/'), hash(fs.readFileSync(file))]));
}

function assets(ctx) {
  return files(ctx.target).filter(file => file.endsWith('.svg')).map(file => {
    const bytes = fs.readFileSync(file);
    try { return { file, src: '/svgs/' + path.relative(ctx.target, file).replaceAll('\\', '/'), ...inspectSvg(bytes) }; }
    catch { return { file, hash: hash(bytes) }; } // Legacy unregistered assets are never rewritten.
  });
}

export function check(ctx) {
  const existing = assets(ctx);
  const { entries } = readRegistry(fs.readFileSync(ctx.registry, 'utf8'));
  const candidates = files(ctx.source).filter(file => file.endsWith('.svg')).map(file => {
      const source = path.relative(ctx.source, file).replaceAll('\\', '/');
    try {
      assert(/^[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/.test(path.basename(file)), 'Candidate filename must be lowercase kebab-case SVG');
      const inspected = inspectSvg(fs.readFileSync(file));
      const exact = existing.filter(asset => asset.hash === inspected.hash);
      const equivalent = existing.filter(asset => asset.geometryHash && asset.geometryHash === inspected.geometryHash);
      const matches = exact.length ? exact : equivalent;
      const sameName = existing.filter(asset => path.basename(asset.file).toLowerCase() === path.basename(file).toLowerCase());
      const conflict = sameName.some(asset => !matches.includes(asset));
      const reuse = matches[0];
      const registered = reuse && Object.entries(entries).find(([, entry]) => entry.src === reuse.src);
      const name = registered?.[0] ?? path.basename(file, '.svg').replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
      return { source, ...inspected, status: conflict ? 'filename-conflict' : reuse ? 'reuse' : 'new', matchType: exact.length ? 'exact' : equivalent.length ? 'geometry' : null, target: reuse?.src ?? '/svgs/' + path.basename(file), matches: matches.map(asset => asset.src), name, category: registered?.[1].category ?? 'actions', mirrorInRtl: registered?.[1].mirrorInRtl ?? false, semanticConflict: Object.hasOwn(entries, name) && entries[name].src !== reuse?.src, warnings: inspected.licensePresent ? [] : ['Missing embedded license information'] };
    } catch (error) { return { source, status: 'invalid', error: error.message }; }
  });
  for (const candidate of candidates) {
    candidate.candidateDuplicates = candidates.filter(other => other !== candidate && other.geometryHash && other.geometryHash === candidate.geometryHash).map(other => other.source);
    candidate.candidateExactDuplicates = candidates.filter(other => other !== candidate && other.hash && other.hash === candidate.hash).map(other => other.source);
    candidate.proposedNameConflicts = candidates.filter(other => other !== candidate && candidate.name && other.name?.toLowerCase() === candidate.name.toLowerCase() && other.target !== candidate.target).map(other => other.source);
    candidate.semanticConflict = Boolean(candidate.semanticConflict || candidate.proposedNameConflicts.length);
  }
  return candidates;
}

export function createPlan(ctx) {
  return { version: 1, approved: false, baseline: snapshot(ctx), entries: check(ctx).map(entry => ({ ...entry, approved: false, usage: entry.name ?? '', licenseReview: '' })) };
}

export function validate(ctx) {
  const { entries } = readRegistry(fs.readFileSync(ctx.registry, 'utf8'));
  for (const [name, entry] of Object.entries(entries)) {
    const asset = path.join(ctx.target, entry.src.slice(6));
    assert(fs.existsSync(asset), `Missing asset for ${name}`);
    inspectSvg(fs.readFileSync(asset));
  }
  const docs = fs.readFileSync(ctx.docs, 'utf8');
  const metadata = documentationMetadata(docs);
  assert(inventoryBounds(docs).content === inventoryBlock(entries, metadata.usage, metadata.licenses), 'Documentation inventory differs from registry');
  return { registered: Object.keys(entries).length, documentationConsistent: true };
}

const approvalHash = plan => hash(json({ approved: plan.approved, entries: plan.entries }));

export function applyPlan(ctx, planPath, { beforePublish } = {}) {
  assert(!fs.lstatSync(planPath).isSymbolicLink(), 'Plan symlinks are not supported');
  const planBytes = fs.readFileSync(planPath), plan = JSON.parse(planBytes);
  assert(plan.version === 1 && plan.approved === true && Array.isArray(plan.entries), 'Explicit plan approval required');
  const current = snapshot(ctx);
  if (plan.applied) {
    assert(plan.applied.approvalHash === approvalHash(plan) && json(plan.applied.after) === json(current), 'Applied plan or repository changed; create a fresh plan');
    return { imported: 0, idempotent: true };
  }
  assert(json(current) === json(plan.baseline), 'Stale plan: source, target, registry or documentation changed');
  validate(ctx);
  const selected = plan.entries.filter(entry => entry.approved === true);
  assert(selected.length, 'No approved candidates');
  const live = check(ctx);
  let registryText = fs.readFileSync(ctx.registry, 'utf8');
  const originalDocs = fs.readFileSync(ctx.docs, 'utf8');
  for (const [file, text] of [[ctx.registry, registryText], [ctx.docs, originalDocs]]) {
    assert(hash(Buffer.from(text)) === plan.baseline[path.relative(ctx.root, file).replaceAll('\\', '/')], 'Stale metadata read');
  }
  const { entries } = readRegistry(registryText);
  const additions = [], imports = [], descriptions = {}, licenses = {}, targets = new Set(), names = new Set();
  for (const entry of selected) {
    const actual = live.find(item => item.source === entry.source);
    assert(actual && ['new', 'reuse'].includes(actual.status), `Invalid/conflicting candidate: ${entry.source}`);
    assert(actual.hash === entry.hash && actual.target === entry.target, 'Plan candidate identity/target changed');
    validateIconMetadata(entry);
    assert(!names.has(entry.name.toLowerCase()), 'Duplicate semantic approval');
    names.add(entry.name.toLowerCase());
    assert(!selected.some(other => other !== entry && other.source === entry.source), 'Repeated candidate in plan');
    const prior = Object.keys(entries).find(name => name.toLowerCase() === entry.name.toLowerCase());
    if (prior) {
      assert(prior === entry.name && entries[prior].src === actual.target && entries[prior].category === entry.category && (entries[prior].mirrorInRtl ?? false) === entry.mirrorInRtl, `Semantic-name conflict: ${entry.name}`);
    } else {
      assert(!additions.some(item => item.name.toLowerCase() === entry.name.toLowerCase()), 'Duplicate semantic approval');
      additions.push({ name: entry.name, src: actual.target, category: entry.category, mirrorInRtl: entry.mirrorInRtl });
    }
    descriptions[entry.name] = entry.usage;
    licenses[entry.name] = entry.licenseReview;
    if (actual.status === 'new') {
      assert(!targets.has(actual.target.toLowerCase()), 'Duplicate target approval');
      assert(!imports.some(item => item.geometryHash === actual.geometryHash), 'Equivalent approved candidates; approve only one');
      targets.add(actual.target.toLowerCase());
      const bytes = fs.readFileSync(path.join(ctx.source, actual.source));
      assert(hash(bytes) === actual.hash, 'Candidate changed while preparing import');
      imports.push({ ...actual, bytes });
    }
  }
  registryText = additions.length ? updateRegistry(registryText, additions) : registryText;
  const finalEntries = readRegistry(registryText).entries;
  const docsText = updateDocs(originalDocs, finalEntries, descriptions, licenses);
  const writes = [...imports.map(entry => ({ file: path.join(ctx.target, entry.target.slice(6)), bytes: entry.bytes, exclusive: true })),
    ...[[ctx.registry, registryText], [ctx.docs, docsText]].filter(([file, text]) => !fs.readFileSync(file).equals(Buffer.from(text))).map(([file, text]) => ({ file, bytes: Buffer.from(text), before: fs.readFileSync(file) }))];
  publishIconPlan(ctx, planPath, planBytes, plan, writes, () => snapshot(ctx), { beforePublish });
  return { imported: imports.length, reused: selected.length - imports.length, registered: additions.length, idempotent: false };
}

// Import and metadata migration share the same lock, stale check, receipts and rollback.
export function publishIconPlan(ctx, planPath, planBytes, plan, writes, state, { beforePublish, directories = [] } = {}) {
  const lockPath = path.join(ctx.root, '.icon-import.lock');
  const lock = fs.openSync(lockPath, 'wx');
  const published = [];
  let staging;
  try {
    addIconRevisionWrite(ctx, writes);
    staging = fs.mkdtempSync(path.join(ctx.root, '.icon-import-'));
    writes.forEach((write, index) => { write.staged = path.join(staging, String(index)); fs.writeFileSync(write.staged, write.bytes, { flag: 'wx' }); });
    beforePublish?.();
    assert(json(state()) === json(plan.baseline) && fs.readFileSync(planPath).equals(planBytes), 'Stale plan before publication');
    for (const directory of directories) {
      assert(path.dirname(directory) === ctx.root, 'Invalid metadata directory');
      assert(!fs.existsSync(directory) || !fs.lstatSync(directory).isSymbolicLink() && fs.realpathSync(directory) === directory, 'Invalid metadata directory');
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    for (const write of writes) {
      if (write.remove) {
        assert(fs.readFileSync(write.file).equals(write.before), 'Concurrent asset edit');
        fs.unlinkSync(write.file);
      } else if (write.exclusive) fs.copyFileSync(write.staged, write.file, fs.constants.COPYFILE_EXCL);
      else {
        assert(fs.readFileSync(write.file).equals(write.before), 'Concurrent metadata edit');
        fs.renameSync(write.staged, write.file);
      }
      published.push(write);
    }
    const receipt = { ...plan, applied: { approvalHash: approvalHash(plan), after: state() } };
    assert(fs.readFileSync(planPath).equals(planBytes), 'Plan changed during publication');
    const receiptPath = path.join(staging, 'receipt');
    fs.writeFileSync(receiptPath, json(receipt), { flag: 'wx' });
    fs.renameSync(receiptPath, planPath);
  } catch (error) {
    for (const write of published.reverse()) {
      if (write.remove) {
        assert(!fs.existsSync(write.file), 'Concurrent asset recreation prevented rollback');
        fs.copyFileSync(write.staged, write.file, fs.constants.COPYFILE_EXCL);
        continue;
      }
      if (!fs.existsSync(write.file) || !fs.readFileSync(write.file).equals(write.bytes)) throw new Error(`Concurrent modification prevented rollback of ${write.file}; preserve files and inspect manually`, { cause: error });
      if (write.before) fs.writeFileSync(write.file, write.before);
      else fs.unlinkSync(write.file); // Only this operation's newly created, unchanged file.
    }
    throw error;
  } finally {
    if (staging) {
      assert(path.dirname(staging) === ctx.root && path.basename(staging).startsWith('.icon-import-'), 'Unsafe staging cleanup path');
      fs.rmSync(staging, { recursive: true });
    }
    fs.closeSync(lock); fs.unlinkSync(lockPath);
  }
}

export function main(args = process.argv.slice(2), ctx = context(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'))) {
  const [command, ...options] = args;
  const allowed = command === 'import' ? ['--plan', '--apply'] : [];
  for (let i = 0; i < options.length; i++) { assert(allowed.includes(options[i]), `Unknown option ${options[i]}`); if (options[i] === '--plan') i++; }
  if (command === 'check') {
    const report = check(ctx); console.log(json(report));
    if (report.some(entry => ['invalid', 'filename-conflict'].includes(entry.status) || entry.semanticConflict)) process.exitCode = 1;
  } else if (command === 'list') console.log(json(readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries));
  else if (command === 'validate') console.log(json(validate(ctx)));
  else if (command === 'import') {
    const index = options.indexOf('--plan');
    assert(index >= 0 && options[index + 1] && !options[index + 1].startsWith('--'), 'Use icons:import -- --plan <path> [--apply]');
    const planPath = path.resolve(options[index + 1]);
    assert(![ctx.source, ctx.target].some(dir => planPath === dir || planPath.startsWith(dir + path.sep)) && ![ctx.registry, ctx.docs].includes(planPath), 'Keep plan outside source/target and metadata files');
    if (options.includes('--apply')) console.log(json(applyPlan(ctx, planPath)));
    else { fs.writeFileSync(planPath, json(createPlan(ctx)), { flag: 'wx' }); console.log(`Review plan created: ${planPath}. No icons imported.`); }
  } else fail('Commands: check, import, list, validate');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
