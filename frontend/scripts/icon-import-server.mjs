import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { context, createPlan, applyPlan, readRegistry } from './icons.mjs';
import { readIconMetadata, createIconEditPlan, applyIconEditPlan } from './icon-edit.mjs';
import { replacementInfo as readReplacementInfo, createReplacementPlan, createRollbackPlan, applyReplacementPlan } from './icon-replacement.mjs';
import { createIconDeletePlan, applyIconDeletePlan } from './icon-delete.mjs';

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const tokenPattern = /^[a-f0-9]{64}$/;
const sessionPattern = /^[a-f0-9]{48}$/;
const lifetime = 30 * 60 * 1000;
const editable = ['source', 'approved', 'name', 'category', 'usage', 'mirrorInRtl', 'licenseReview'];

export class IconImportError extends Error {
  constructor(status, message) { super(message); this.name = 'IconImportError'; this.status = status; }
}
const requireValue = (condition, message, status = 400) => { if (!condition) throw new IconImportError(status, message); };

// Transport/session adapter only: validation, quote snapshots and publication remain in icons.mjs.
export function createIconImportService({ root, stagingRoot, now = Date.now }) {
  requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
  const base = context(fs.realpathSync(root));
  const privateRoot = path.resolve(stagingRoot ?? path.join(os.tmpdir(), `kooch-dev-icons-${digest(base.root).slice(0, 16)}`));

  function ensurePrivateRoot() {
    const inside = directory => {
      const relative = path.relative(directory, privateRoot);
      return relative === '' || !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
    };
    requireValue(privateRoot !== base.root && ![base.source, path.join(base.root, 'frontend'), path.join(base.root, 'backend'), path.join(base.root, 'docs'), path.join(base.root, '.kooch-dev-icons')].some(inside), 'فضای موقت معتبر نیست.', 409);
    // Validate the existing ancestor before mkdir can follow a junction/symlink outside the intended path.
    let ancestor = privateRoot;
    while (!fs.existsSync(ancestor)) {
      requireValue(!fs.lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink(), 'فضای موقت معتبر نیست.', 409);
      ancestor = path.dirname(ancestor);
    }
    requireValue(!fs.lstatSync(ancestor).isSymbolicLink() && fs.statSync(ancestor).isDirectory() && fs.realpathSync(ancestor) === ancestor, 'فضای موقت معتبر نیست.', 409);
    fs.mkdirSync(privateRoot, { recursive: true, mode: 0o700 });
    requireValue(!fs.lstatSync(privateRoot).isSymbolicLink() && fs.realpathSync(privateRoot) === privateRoot, 'فضای موقت معتبر نیست.', 409);
  }
  function directory(id) {
    requireValue(typeof id === 'string' && sessionPattern.test(id), 'شناسهٔ طرح معتبر نیست.');
    const result = path.join(privateRoot, id);
    requireValue(path.dirname(result) === privateRoot, 'شناسهٔ طرح معتبر نیست.');
    return result;
  }
  function cleanExpired() {
    for (const id of fs.readdirSync(privateRoot)) {
      if (!sessionPattern.test(id)) continue;
      const dir = directory(id);
      if (fs.lstatSync(dir).isSymbolicLink() || !fs.lstatSync(dir).isDirectory()) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
        if (typeof meta.expiresAt === 'number' && meta.expiresAt < now() && !fs.existsSync(path.join(dir, 'apply.lock'))) {
          // Delete only expired, server-owned private staging, never canonical assets/candidates.
          fs.rmSync(dir, { recursive: true });
        }
      } catch { /* Unknown or incomplete staging is never treated as safely deletable. */ }
    }
  }
  function ownerHash(owner) {
    requireValue(typeof owner === 'string' && tokenPattern.test(owner), 'نشست واردکردن معتبر نیست.', 403);
    return digest(owner);
  }
  function session(id, owner) {
    ensurePrivateRoot();
    const dir = directory(id);
    requireValue(fs.existsSync(dir) && !fs.lstatSync(dir).isSymbolicLink(), 'طرح در دسترس نیست؛ فایل‌ها را دوباره بارگذاری کنید.', 404);
    const metaPath = path.join(dir, 'session.json');
    requireValue(!fs.lstatSync(metaPath).isSymbolicLink(), 'طرح معتبر نیست.', 409);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const expected = ownerHash(owner);
    requireValue(typeof meta.ownerHash === 'string' && meta.ownerHash.length === expected.length && crypto.timingSafeEqual(Buffer.from(meta.ownerHash), Buffer.from(expected)), 'دسترسی به این طرح مجاز نیست.', 403);
    requireValue(meta.expiresAt > now(), 'مهلت بررسی طرح پایان یافته است؛ دوباره بارگذاری کنید.', 409);
    return dir;
  }
  function safeFailure(error) {
    if (error instanceof IconImportError) throw error;
    if (error?.code === 'EEXIST') throw new IconImportError(409, 'واردکردن دیگری در حال اجراست؛ پس از پایان آن دوباره بررسی کنید.');
    if (error?.message === 'No owned replacement to restore') throw new IconImportError(403, 'جایگزینی قابل بازگردانی متعلق به این نشست نیست یا قبلاً بازگردانده شده است.');
    if (/Stale|changed|Concurrent|Applied plan/.test(error?.message ?? '')) throw new IconImportError(409, 'طرح کهنه شده یا فایل‌ها تغییر کرده‌اند؛ فایل‌ها را دوباره بارگذاری و بررسی کنید.');
    const messages = {
      'Invalid semantic name': 'نام معنایی باید با حرف کوچک انگلیسی شروع شود و فقط حروف انگلیسی و عدد داشته باشد.',
      'Duplicate semantic approval': 'نام معنایی آیکون‌های تأییدشده تکراری است.',
      'Equivalent approved candidates; approve only one': 'دو آیکون تأییدشده هم‌هندسه‌اند؛ فقط یکی را تأیید کنید.',
      'Explicit license review/evidence required (metadata is not legal approval)': 'اطلاعات بررسی مجوز برای هر آیکون تأییدشده الزامی است.',
      'No approved candidates': 'حداقل یک آیکون معتبر را صریحاً تأیید کنید.',
      'Unknown icon': 'آیکون در رجیستری موجود نیست.',
      'Semantic-name conflict': 'نام معنایی انتخاب‌شده از قبل ثبت شده است.',
      'Unresolved icon references': 'ارجاع حل‌نشده وجود دارد؛ تغییر نام خودکار مجاز نیست.',
      'Category, RTL, usage and license review required': 'دسته‌بندی، کاربرد، جهت و اطلاعات بررسی مجوز الزامی است.',
      'Dependency scan limit exceeded': 'دامنهٔ وابستگی بیش از حد ایمن است؛ بررسی دستی لازم است.',
      'Replacement license review required': 'بررسی مجوز فایل جایگزین الزامی است.',
      'Replacement asset conflict': 'مسیر فایل جایگزین تعارض دارد؛ هیچ فایل موجودی بازنویسی نمی‌شود.',
      'Replacement history full': 'تاریخچهٔ محلی پر است؛ پیش از عملیات جدید به بررسی دستی نیاز دارد.',
      'Blocked deletion plan': 'وابستگی یا ابهام حل‌نشده وجود دارد؛ حذف مجاز نیست.',
    };
    if (Object.hasOwn(messages, error?.message)) throw new IconImportError(400, messages[error.message]);
    throw new IconImportError(400, 'اعتبارسنجی طرح ناموفق بود؛ نام‌ها، مجوز، تکرارها و تعارض‌ها را بررسی کنید.');
  }

  function allocate(ownerDigest) {
    ensurePrivateRoot(); cleanExpired();
    const metas = fs.readdirSync(privateRoot).filter(id => sessionPattern.test(id)).flatMap(id => {
      try { return [JSON.parse(fs.readFileSync(path.join(directory(id), 'session.json'), 'utf8'))]; } catch { return []; }
    });
    requireValue(metas.length < 32 && metas.filter(meta => meta.ownerHash === ownerDigest).length < 16, 'تعداد طرح‌های موقت بیش از حد مجاز است؛ پس از انقضای طرح‌های قبلی دوباره تلاش کنید.', 429);
    const id = crypto.randomBytes(24).toString('hex'), dir = directory(id), expiresAt = now() + lifetime;
    fs.mkdirSync(dir, { mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({ ownerHash: ownerDigest, expiresAt }), { flag: 'wx', mode: 0o600 });
    return { id, dir, expiresAt };
  }

  function stage(files, owner) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    const ownerDigest = ownerHash(owner);
    requireValue(Array.isArray(files) && files.length > 0 && files.length <= 8, 'در هر بار ۱ تا ۸ فایل SVG انتخاب کنید.');
    const filenames = new Set();
    const inputs = files.map(file => {
      requireValue(file && Object.keys(file).sort().join(',') === 'base64,filename', 'اطلاعات فایل معتبر نیست.');
      requireValue(typeof file.filename === 'string' && file.filename.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/.test(file.filename), 'نام فایل باید SVG و فقط شامل حروف کوچک انگلیسی، عدد و خط تیره باشد؛ مسیر فایل مجاز نیست.');
      requireValue(!/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\.svg$/i.test(file.filename), 'نام رزروشدهٔ سیستم برای فایل مجاز نیست.');
      requireValue(!filenames.has(file.filename), 'نام فایل‌های انتخاب‌شده نباید تکراری باشد.'); filenames.add(file.filename);
      requireValue(typeof file.base64 === 'string' && file.base64.length <= 349528 && file.base64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(file.base64), 'محتوای فایل معتبر نیست.');
      const bytes = Buffer.from(file.base64, 'base64');
      requireValue(bytes.length > 0 && bytes.length <= 256 * 1024 && bytes.toString('base64') === file.base64, 'هر فایل باید غیرخالی و حداکثر ۲۵۶ کیلوبایت باشد.');
      return { filename: file.filename, bytes };
    });
    const { id, dir, expiresAt } = allocate(ownerDigest);
    try {
      const source = path.join(dir, 'files'); fs.mkdirSync(source, { mode: 0o700 });
      for (const input of inputs) fs.writeFileSync(path.join(source, input.filename), input.bytes, { flag: 'wx', mode: 0o600 });
      const ctx = { ...base, source };
      const plan = createPlan(ctx);
      fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan), { flag: 'wx', mode: 0o600 });
      return { sessionId: id, expiresAt: new Date(expiresAt).toISOString(), entries: plan.entries.map(entry => ({
        source: entry.source, status: entry.status, name: entry.name ?? '', category: entry.category ?? 'actions', usage: entry.usage ?? '', mirrorInRtl: entry.mirrorInRtl ?? false,
        approved: false, licenseReview: '', error: entry.error, warnings: entry.warnings ?? [], matches: entry.matches ?? [], matchType: entry.matchType,
        duplicates: entry.candidateDuplicates ?? [], nameConflicts: entry.proposedNameConflicts ?? [], semanticConflict: entry.semanticConflict ?? false,
        // Only engine-validated bytes get a preview; never inject SVG DOM or preview invalid input.
        preview: entry.status !== 'invalid' ? `data:image/svg+xml;base64,${inputs.find(input => input.filename === entry.source).bytes.toString('base64')}` : undefined,
      })) };
    } catch (error) {
      requireValue(path.dirname(dir) === privateRoot && sessionPattern.test(path.basename(dir)), 'فضای موقت معتبر نیست.', 409);
      fs.rmSync(dir, { recursive: true });
      safeFailure(error);
    }
  }

  function apply(id, edits, confirmed, owner) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    requireValue(confirmed === true, 'تأیید صریح واردکردن الزامی است.');
    const dir = session(id, owner);
    requireValue(Array.isArray(edits) && edits.length > 0 && edits.length <= 8, 'موارد طرح معتبر نیستند.');
    const planPath = path.join(dir, 'plan.json');
    requireValue(!fs.lstatSync(planPath).isSymbolicLink(), 'طرح معتبر نیست.', 409);
    const lockPath = path.join(dir, 'apply.lock');
    let lock;
    try { lock = fs.openSync(lockPath, 'wx', 0o600); } catch (error) { safeFailure(error); }
    let original;
    try {
      original = fs.readFileSync(planPath);
      const plan = JSON.parse(original);
      requireValue(!plan.kind, 'نوع طرح با عملیات سازگار نیست.');
      const choices = new Map();
      const registry = readRegistry(fs.readFileSync(base.registry, 'utf8')).entries;
      for (const edit of edits) {
        requireValue(edit && Object.keys(edit).every(key => editable.includes(key)) && Object.keys(edit).length === editable.length, 'فقط اطلاعات قابل بازبینی طرح مجاز است.');
        requireValue(typeof edit.source === 'string' && plan.entries.some(entry => entry.source === edit.source) && !choices.has(edit.source), 'فایل طرح معتبر نیست.');
        for (const field of ['name', 'category', 'usage', 'licenseReview']) requireValue(typeof edit[field] === 'string' && edit[field].length <= (field === 'licenseReview' ? 2000 : field === 'usage' ? 500 : 64), 'اطلاعات بازبینی معتبر نیست.');
        requireValue(typeof edit.approved === 'boolean' && typeof edit.mirrorInRtl === 'boolean', 'تأیید و جهت آیکون معتبر نیست.');
        if (edit.approved && !plan.applied) requireValue(!Object.keys(registry).some(name => name.toLowerCase() === edit.name.toLowerCase()), 'نام معنایی از قبل ثبت شده است؛ ویرایش آیکون موجود مجاز نیست.', 409);
        choices.set(edit.source, edit);
      }
      plan.entries = plan.entries.map(entry => ({ ...entry, ...(choices.get(entry.source) ?? { approved: false }) }));
      plan.approved = true;
      fs.writeFileSync(planPath, JSON.stringify(plan), { mode: 0o600 });
      return applyPlan({ ...base, source: path.join(dir, 'files') }, planPath);
    } catch (error) {
      if (original) fs.writeFileSync(planPath, original, { mode: 0o600 });
      safeFailure(error);
    } finally { fs.closeSync(lock); fs.unlinkSync(lockPath); }
  }
  function metadata(name) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    try { return readIconMetadata(base, name); } catch (error) { safeFailure(error); }
  }
  function stageEdit(originalName, choice, owner) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    const digest = ownerHash(owner);
    requireValue(choice && typeof choice === 'object' && !Array.isArray(choice), 'اطلاعات ویرایش معتبر نیست.');
    for (const [field, limit] of [['name', 64], ['category', 64], ['usage', 500], ['licenseReview', 2000]]) requireValue(typeof choice[field] === 'string' && choice[field].length <= limit, 'اطلاعات ویرایش معتبر نیست.');
    let staging;
    try {
      const { plan, preview } = createIconEditPlan(base, originalName, choice);
      staging = allocate(digest);
      fs.writeFileSync(path.join(staging.dir, 'plan.json'), JSON.stringify(plan), { flag: 'wx', mode: 0o600 });
      return { sessionId: staging.id, expiresAt: new Date(staging.expiresAt).toISOString(), reviewHash: plan.reviewHash, ...plan.entries[0], preview };
    } catch (error) {
      if (staging) fs.rmSync(staging.dir, { recursive: true });
      safeFailure(error);
    }
  }
  function applyReviewed(id, reviewHash, confirmed, owner, kind) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    requireValue(confirmed === true, 'تأیید صریح ویرایش الزامی است.');
    const dir = session(id, owner), planPath = path.join(dir, 'plan.json'), lockPath = path.join(dir, 'apply.lock');
    requireValue(typeof reviewHash === 'string' && /^[a-f0-9]{64}$/.test(reviewHash), 'شناسهٔ بررسی معتبر نیست.');
    requireValue(!fs.lstatSync(planPath).isSymbolicLink(), 'طرح معتبر نیست.', 409);
    let lock, original;
    try {
      lock = fs.openSync(lockPath, 'wx', 0o600);
      original = fs.readFileSync(planPath);
      const plan = JSON.parse(original);
      requireValue((kind === 'edit' ? plan.kind === 'edit' : kind === 'delete' ? ['deleteSemantic', 'deleteAsset'].includes(plan.kind) : ['replacement', 'rollback'].includes(plan.kind)) && plan.reviewHash === reviewHash, 'طرح یا تأیید آن کهنه شده است؛ دوباره بررسی کنید.', 409);
      if (kind === 'edit') requireValue(plan.entries[0].blockers.length === 0, 'ارجاع حل‌نشده وجود دارد؛ تغییر نام خودکار مجاز نیست.', 409);
      else if (kind === 'delete') requireValue(plan.entries[0].blockers.length === 0, 'وابستگی یا ابهام حل‌نشده وجود دارد؛ حذف مجاز نیست.', 409);
      else requireValue(!plan.entries[0].noChange, 'فایل انتخاب‌شده با فایل فعلی یکسان است؛ تغییری لازم نیست.');
      plan.approved = true;
      fs.writeFileSync(planPath, JSON.stringify(plan), { mode: 0o600 });
      return kind === 'edit' ? applyIconEditPlan(base, planPath) : kind === 'delete' ? applyIconDeletePlan(base, planPath) : applyReplacementPlan(base, planPath);
    } catch (error) {
      if (original) fs.writeFileSync(planPath, original, { mode: 0o600 });
      safeFailure(error);
    } finally { if (lock !== undefined) { fs.closeSync(lock); fs.unlinkSync(lockPath); } }
  }
  const applyEdit = (id, hash, confirmed, owner) => applyReviewed(id, hash, confirmed, owner, 'edit');
  const applyAsset = (id, hash, confirmed, owner) => applyReviewed(id, hash, confirmed, owner, 'asset');
  const applyDeletion = (id, hash, confirmed, owner) => applyReviewed(id, hash, confirmed, owner, 'delete');
  function replacementInfo(name, owner) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    try { return readReplacementInfo(base, name, ownerHash(owner)); } catch (error) { safeFailure(error); }
  }
  const assetReview = (plan, staged) => ({ sessionId: staged.id, expiresAt: new Date(staged.expiresAt).toISOString(), reviewHash: plan.reviewHash, kind: plan.kind, ...plan.entries[0] });
  function stageReplacement(name, file, licenseReview, owner) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    requireValue(typeof licenseReview === 'string' && licenseReview.trim() && licenseReview.length <= 2000, 'بررسی مجوز فایل جایگزین الزامی است.');
    let dir;
    try {
      const upload = stage([file], owner);
      dir = session(upload.sessionId, owner);
      requireValue(upload.entries[0].status !== 'invalid', `فایل SVG معتبر نیست: ${upload.entries[0].error ?? ''}`);
      const plan = createReplacementPlan(base, name, path.join(dir, 'files', file.filename), licenseReview, ownerHash(owner));
      fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan), { mode: 0o600 });
      return assetReview(plan, { id: upload.sessionId, expiresAt: Date.parse(upload.expiresAt) });
    } catch (error) {
      if (dir) fs.rmSync(dir, { recursive: true });
      safeFailure(error);
    }
  }
  function stageRollback(name, owner) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    let staged;
    try {
      const digest = ownerHash(owner), plan = createRollbackPlan(base, name, digest);
      staged = allocate(digest);
      fs.writeFileSync(path.join(staged.dir, 'plan.json'), JSON.stringify(plan), { flag: 'wx', mode: 0o600 });
      return assetReview(plan, staged);
    } catch (error) {
      if (staged) fs.rmSync(staged.dir, { recursive: true });
      safeFailure(error);
    }
  }
  function stageDeletion(name, owner, semanticSession) {
    requireValue(process.env.NODE_ENV === 'development', 'یافت نشد.', 404);
    let staged;
    try {
      const digest = ownerHash(owner);
      let source;
      if (semanticSession !== undefined) {
        const dir = session(semanticSession, owner), planFile = path.join(dir, 'plan.json');
        requireValue(!fs.lstatSync(planFile).isSymbolicLink(), 'طرح معتبر نیست.', 409);
        const previous = JSON.parse(fs.readFileSync(planFile, 'utf8'));
        requireValue(previous.kind === 'deleteSemantic' && previous.applied, 'ابتدا حذف نام معنایی باید با موفقیت تأیید شود.', 409);
        name = previous.entries[0].name; source = previous.entries[0].src;
        const asset = path.join(base.target, source.slice(6)), key = path.relative(base.root, asset).replaceAll('\\', '/');
        requireValue(fs.existsSync(asset) && digestFile(asset) === previous.applied.after[key], 'فایل پس از حذف نام تغییر کرده است؛ حذف مجاز نیست.', 409);
      }
      const plan = createIconDeletePlan(base, name, source);
      staged = allocate(digest);
      fs.writeFileSync(path.join(staged.dir, 'plan.json'), JSON.stringify(plan), { flag: 'wx', mode: 0o600 });
      return assetReview(plan, staged);
    } catch (error) {
      if (staged) fs.rmSync(staged.dir, { recursive: true });
      safeFailure(error);
    }
  }
  const digestFile = file => digest(fs.readFileSync(file));
  const stageAssetDeletion = (id, owner) => stageDeletion(undefined, owner, id);
  return { stage, apply, metadata, stageEdit, applyEdit, replacementInfo, stageReplacement, stageRollback, applyAsset, stageDeletion, stageAssetDeletion, applyDeletion };
}
