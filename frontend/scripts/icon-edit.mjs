import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';
import { files, readRegistry, documentationMetadata, updateDocs, validateSemanticName, validateIconMetadata, inspectSvg, validate, publishIconPlan } from './icons.mjs';
import { iconReferenceFiles, scanIconReferences } from './icon-references.mjs';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const key = (ctx, file) => path.relative(ctx.root, file).replaceAll('\\', '/');
export function state(ctx) {
  return Object.fromEntries([...new Set([...iconReferenceFiles(ctx), ...files(ctx.target), ctx.registry, ctx.docs])].sort().map(file => [key(ctx, file), hash(fs.readFileSync(file))]));
}

export function readIconMetadata(ctx, name) {
  validateSemanticName(name);
  const entry = readRegistry(fs.readFileSync(ctx.registry, 'utf8')).entries[name];
  assert(entry, 'Unknown icon');
  const metadata = documentationMetadata(fs.readFileSync(ctx.docs, 'utf8'));
  const bytes = fs.readFileSync(path.join(ctx.target, entry.src.slice(6))); inspectSvg(bytes);
  return { metadata: { name, src: entry.src, category: entry.category, mirrorInRtl: entry.mirrorInRtl ?? false, usage: metadata.usage[name] ?? '', licenseReview: metadata.licenses[name] ?? '' }, preview: `data:image/svg+xml;base64,${bytes.toString('base64')}` };
}

export function editRegistry(source, oldName, after) {
  const { file, object } = readRegistry(source);
  const transformed = ts.transform(file, [context => root => {
    const visit = node => {
      if (node !== object) return ts.visitEachChild(node, visit, context);
      return ts.factory.updateObjectLiteralExpression(object, object.properties.filter(property => after !== null || property.name.getText(file).replace(/^['"]|['"]$/g, '') !== oldName).map(property => {
        if (property.name.getText(file).replace(/^['"]|['"]$/g, '') !== oldName) return property;
        const members = property.initializer.properties.map(member => {
          const field = member.name.getText(file).replace(/^['"]|['"]$/g, '');
          if (field === 'category') return ts.factory.updatePropertyAssignment(member, member.name, ts.factory.createStringLiteral(after.category));
          if (field === 'mirrorInRtl') return ts.factory.updatePropertyAssignment(member, member.name, after.mirrorInRtl ? ts.factory.createTrue() : ts.factory.createFalse());
          if (field === 'src') return ts.factory.updatePropertyAssignment(member, member.name, ts.factory.createStringLiteral(after.src));
          return member;
        });
        if (!members.some(member => member.name.getText(file).replace(/^['"]|['"]$/g, '') === 'mirrorInRtl') && after.mirrorInRtl) members.push(ts.factory.createPropertyAssignment('mirrorInRtl', ts.factory.createTrue()));
        return ts.factory.updatePropertyAssignment(property, ts.factory.createIdentifier(after.name), ts.factory.updateObjectLiteralExpression(property.initializer, members));
      }));
    };
    return ts.visitNode(root, visit);
  }]);
  try { return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(transformed.transformed[0]); }
  finally { transformed.dispose(); }
}

export function createIconEditPlan(ctx, originalName, choice) {
  assert(choice && Object.keys(choice).sort().join(',') === 'category,licenseReview,mirrorInRtl,name,usage', 'Invalid edit fields');
  validateSemanticName(originalName); validateIconMetadata(choice);
  const baseline = state(ctx);
  validate(ctx);
  const { metadata: before, preview } = readIconMetadata(ctx, originalName);
  const after = { ...before, ...choice };
  const inputs = Object.fromEntries(iconReferenceFiles(ctx).map(file => [file, fs.readFileSync(file, 'utf8')]));
  const entries = readRegistry(inputs[ctx.registry]).entries;
  assert(!Object.keys(entries).some(name => name !== originalName && name.toLowerCase() === after.name.toLowerCase()), 'Semantic-name conflict');
  const scan = originalName === after.name ? { references: [], blockers: [], changes: {} } : scanIconReferences(ctx, originalName, after.name, before.src, inputs);
  assert(scan.references.length + scan.blockers.length <= 10000, 'Dependency scan limit exceeded');
  const changedRegistry = editRegistry(inputs[ctx.registry], originalName, after);
  const nextEntries = readRegistry(changedRegistry).entries;
  const changedDocs = updateDocs(inputs[ctx.docs], nextEntries, { [after.name]: after.usage }, { [after.name]: after.licenseReview });
  const changes = { ...scan.changes, [ctx.registry]: changedRegistry, [ctx.docs]: changedDocs };
  const writes = Object.entries(changes).filter(([file, value]) => inputs[file] !== value).map(([file, value]) => ({ file: key(ctx, file), content: value }));
  assert(json(state(ctx)) === json(baseline), 'Stale dependency scan');
  const entry = { before, after, references: scan.references, blockers: scan.blockers, affectedFiles: writes.map(write => write.file) };
  const plan = { version: 1, kind: 'edit', approved: false, baseline, entries: [entry], writes };
  return { plan: { ...plan, reviewHash: hash(json(plan)) }, preview };
}

export function applyIconEditPlan(ctx, planPath, options = {}) {
  assert(!fs.lstatSync(planPath).isSymbolicLink(), 'Unsupported plan symlink');
  const planBytes = fs.readFileSync(planPath), plan = JSON.parse(planBytes);
  assert(plan.kind === 'edit' && plan.version === 1 && plan.approved === true && plan.entries.length === 1, 'Invalid edit plan');
  const current = state(ctx);
  if (plan.applied) {
    assert(plan.applied.approvalHash === hash(json({ approved: plan.approved, entries: plan.entries })) && json(current) === json(plan.applied.after), 'Applied plan or repository changed');
    return { changed: 0, idempotent: true };
  }
  assert(json(current) === json(plan.baseline), 'Stale edit plan');
  const { before, after, blockers } = plan.entries[0];
  assert(!blockers.length, 'Unresolved icon references');
  const { src: _src, ...choice } = after;
  const fresh = createIconEditPlan(ctx, before.name, choice).plan;
  assert(fresh.reviewHash === plan.reviewHash && json(fresh.writes) === json(plan.writes), 'Stale edit review');
  const writes = fresh.writes.map(write => {
    const file = path.resolve(ctx.root, write.file);
    assert(Object.hasOwn(plan.baseline, write.file) && file !== ctx.target && !file.startsWith(ctx.target + path.sep) &&
      file.startsWith(ctx.root + path.sep), 'Invalid edit destination');
    return { file, bytes: Buffer.from(write.content), before: fs.readFileSync(file) };
  });
  publishIconPlan(ctx, planPath, planBytes, plan, writes, () => state(ctx), options);
  return { changed: writes.length, idempotent: false };
}
