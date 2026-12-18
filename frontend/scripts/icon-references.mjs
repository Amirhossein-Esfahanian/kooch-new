import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const code = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const text = /\.(?:[cm]?[jt]s|[jt]sx|json|mdx?|html|css|ya?ml)$/;
const deletionText = /\.(?:cs|cshtml|svg|ps1|sh)$/;
const ignored = new Set(['node_modules', '.next', '.git', '.agents', '.impeccable', 'public', 'coverage', 'bin', 'obj']);

// Bounded dependency search, not a site-wide source rewrite. New/deleted files enter the snapshot.
export function iconReferenceFiles(ctx, { forDeletion = false } = {}) {
  const found = []; let bytes = 0;
  function add(full) {
    const size = fs.statSync(full).size; bytes += size;
    if (size > 2 * 1024 * 1024 || bytes > 40 * 1024 * 1024 || found.length >= 6000) throw new Error('Dependency scan limit exceeded');
    found.push(full);
  }
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('Unsupported dependency symlink');
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ignored.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Unsupported dependency symlink');
      if (entry.isDirectory()) walk(full);
      else if (text.test(entry.name) || forDeletion && deletionText.test(entry.name)) add(full);
    }
  }
  walk(path.join(ctx.root, 'frontend')); walk(path.join(ctx.root, 'docs'));
  if (forDeletion) {
    walk(path.join(ctx.root, 'backend')); walk(path.join(ctx.root, 'gpt')); walk(path.join(ctx.root, 'scripts'));
    walk(ctx.target);
  }
  for (const entry of fs.readdirSync(ctx.root, { withFileTypes: true })) {
    if (/\.(md|json|ya?ml)$/.test(entry.name)) {
      if (entry.isSymbolicLink()) throw new Error('Unsupported dependency symlink');
      if (entry.isFile()) add(path.join(ctx.root, entry.name));
    }
  }
  return found.sort();
}

export function scanIconReferences(ctx, oldName, newName, src, inputs, { assetDeletion = false } = {}) {
  const normalize = file => path.resolve(file).replaceAll('\\', '/');
  inputs = Object.fromEntries(Object.entries(inputs).map(([file, value]) => [normalize(file), value]));
  const registryPath = normalize(ctx.registry), docsPath = normalize(ctx.docs);
  const paths = Object.keys(inputs).filter(file => code.test(file));
  const options = { noLib: true, noResolve: true, types: [], allowJs: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.Latest,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, baseUrl: path.join(ctx.root, 'frontend'), paths: { '@/*': ['*'] } };
  const host = ts.createCompilerHost(options);
  host.readFile = file => inputs[file];
  host.getSourceFile = (file, languageVersion) => inputs[file] === undefined ? undefined : ts.createSourceFile(file, inputs[file], languageVersion, true);
  const program = ts.createProgram(paths, options, host), checker = program.getTypeChecker();
  const registryFile = program.getSourceFile(registryPath);
  const module = registryFile && checker.getSymbolAtLocation(registryFile);
  if (!module) throw new Error('Registry symbols unavailable');
  const exports = checker.getExportsOfModule(module);
  const symbols = Object.fromEntries(['KoochIcon', 'koochIconRegistry', 'KoochIconName'].map(name => [name, exports.find(symbol => symbol.name === name)]));
  const cachedSymbols = new WeakMap(), identifierUses = new Map();
  const resolveSymbol = node => {
    if (cachedSymbols.has(node)) return cachedSymbols.get(node);
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    cachedSymbols.set(node, symbol);
    return symbol;
  };
  const namespaces = new Map();
  function isIconNamespace(node) {
    const symbol = resolveSymbol(node);
    if (!symbol || !(symbol.flags & ts.SymbolFlags.Module)) return false;
    if (!namespaces.has(symbol)) namespaces.set(symbol, checker.getExportsOfModule(symbol).some(entry => {
      const actual = entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry;
      return actual === symbols.KoochIcon || actual === symbols.koochIconRegistry;
    }));
    return namespaces.get(symbol);
  }
  function isRegistry(node, seen = new Set()) {
    if (!node) return false;
    const symbol = resolveSymbol(node);
    if (!symbol || seen.has(symbol)) return false;
    if (symbol === symbols.koochIconRegistry) return true;
    seen.add(symbol);
    return symbol.declarations?.some(declaration => ts.isVariableDeclaration(declaration) && declaration.initializer && isRegistry(declaration.initializer, seen));
  }
  function isComponent(node, seen = new Set()) {
    const symbol = resolveSymbol(node);
    if (!symbol || seen.has(symbol)) return false;
    if (symbol === symbols.KoochIcon) return true;
    seen.add(symbol);
    return symbol.declarations?.some(declaration => ts.isVariableDeclaration(declaration) && declaration.initializer && isComponent(declaration.initializer, seen));
  }
  const literals = new Set(), safeExpressions = new Set(), references = [], blockers = [], edits = new Map(), covered = new Map();
  const relative = file => path.relative(ctx.root, file).replaceAll('\\', '/');
  function record(file, node, kind, replacement) {
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    const item = { file: relative(file.fileName), line, kind, text: node.getText(file).slice(0, 180) };
    references.push(item);
    if (replacement !== undefined) {
      const list = edits.get(file.fileName) ?? [];
      const change = { start: node.getStart(file), end: node.end, replacement };
      if (!list.some(old => old.start === change.start && old.end === change.end)) list.push(change);
      edits.set(file.fileName, list);
      const ranges = covered.get(file.fileName) ?? []; ranges.push([change.start, change.end]); covered.set(file.fileName, ranges);
    }
  }
  function block(file, node, reason) {
    blockers.push({ file: relative(file.fileName), line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, reason });
  }
  const combine = results => results.some(value => value === null) ? null : results.flat();
  function values(node, seen = new Set()) {
    if (!node || seen.has(node)) return null;
    seen = new Set(seen).add(node);
    while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
    if (ts.isStringLiteralLike(node)) return [node];
    if (ts.isConditionalExpression(node)) return combine([values(node.whenTrue, seen), values(node.whenFalse, seen)]);
    if (ts.isArrayLiteralExpression(node)) return combine(node.elements.map(item => values(item, seen)));
    if (isRegistry(node)) return []; // Values/names derived from the registry follow its renamed key.
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const call = node.expression;
      if (ts.isIdentifier(call.expression) && call.expression.text === 'Object' && !resolveSymbol(call.expression) && ['entries', 'keys', 'values'].includes(call.name.text) && isRegistry(node.arguments[0])) return [];
      if (call.name.text === 'filter') return values(call.expression, seen);
    }
    const symbol = resolveSymbol(ts.isPropertyAccessExpression(node) ? node.name : node);
    const declarations = symbol?.declarations ?? [];
    if (!declarations.length) return null;
    return combine(declarations.map(declaration => {
      if ((ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) && declaration.initializer) return values(declaration.initializer, seen);
      const parameter = ts.isBindingElement(declaration) ? declaration.parent.parent : declaration;
      if (ts.isParameter(parameter)) {
        const fn = parameter.parent, call = fn.parent;
        if (ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'map') return values(call.expression.expression, seen);
      }
      return null;
    }));
  }
  function selectValues(file, expression) {
    if (expression) safeExpressions.add(expression);
    const found = values(expression);
    if (found === null) block(file, expression, 'نام آیکون پویا یا وابستگی حل‌نشده است؛ پیش از تغییر نام باید صریح شود.');
    else for (const literal of found) if (literal.text === oldName) literals.add(literal);
  }
  for (const file of program.getSourceFiles()) {
    if (file.fileName === registryPath) continue;
    if (file.parseDiagnostics.length) {
      block(file, file, 'کد وابسته قابل تجزیه نیست.');
      continue;
    }
    function visit(node) {
      if (assetDeletion && ts.isStringLiteralLike(node)) {
        let value = node.text;
        try { value = decodeURIComponent(value); } catch { /* Raw path scanning remains active. */ }
        if (value.includes(src.split('/').at(-1))) record(file, node, 'unchanged asset path');
      }
      if (assetDeletion && ts.isPropertyAssignment(node) && ['mask', 'WebkitMask', 'maskImage', 'WebkitMaskImage', 'backgroundImage'].includes(node.name.getText(file).replace(/^['"]|['"]$/g, '')) && values(node.initializer) === null) {
        block(file, node, 'مسیر تصویر یا ماسک پویا است و حذف ایمن فایل قابل اثبات نیست.');
      }
      if (assetDeletion && ts.isJsxAttribute(node) && ['src', 'href', 'srcSet', 'xlinkHref'].includes(node.name.getText(file)) &&
        node.initializer && ts.isJsxExpression(node.initializer) && values(node.initializer.expression) === null) {
        block(file, node, 'مسیر دارایی پویا است و نبود وابستگی به فایل قابل اثبات نیست.');
      }
      if (assetDeletion && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) && /(?:^|\/)svgs(?:\/|$)/.test(node.text ?? node.getText(file)) &&
        !(ts.isStringLiteralLike(node) && /^\/?svgs\/[a-z0-9/-]+\.svg(?:[?#].*)?$/.test(node.text))) {
        block(file, node, 'مسیر SVG پویا یا ناقص است؛ حذف فایل نیازمند بررسی دستی است.');
      }
      if (ts.isImportSpecifier(node)) {
        const imported = (node.propertyName ?? node.name).text;
        if (symbols[imported] && resolveSymbol(node.name) !== symbols[imported]) block(file, node, 'واردکردن مؤلفه/نوع آیکون به نماد مرجع قابل حل نیست.');
      }
      if (ts.isIdentifier(node)) {
        const symbol = resolveSymbol(node);
        if (symbol) { const uses = identifierUses.get(symbol) ?? []; uses.push(node); identifierUses.set(symbol, uses); }
        if (isIconNamespace(node) && !ts.isNamespaceImport(node.parent) && !ts.isTypeQueryNode(node.parent) &&
          !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node)) block(file, node, 'انتقال فضای نام ماژول آیکون نیازمند بررسی دستی است.');
      }
      if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && isComponent(node.tagName)) {
        const attributes = node.attributes.properties;
        if (attributes.some(ts.isJsxSpreadAttribute)) block(file, node, 'انتقال props با spread نیازمند بررسی دستی است.');
        const attribute = attributes.find(item => ts.isJsxAttribute(item) && item.name.getText(file) === 'name');
        if (!attribute?.initializer) block(file, node, 'نام آیکون قابل تعیین نیست.');
        else selectValues(file, ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer);
      }
      if (ts.isPropertyAccessExpression(node) && isRegistry(node.expression) && node.name.text === oldName) record(file, node.name, 'registry property', newName);
      if (ts.isElementAccessExpression(node) && isRegistry(node.expression)) {
        safeExpressions.add(node.argumentExpression);
        const found = values(node.argumentExpression);
        if (found === null) block(file, node, 'کلید پویای رجیستری قابل مهاجرت نیست.');
        else for (const literal of found) if (literal.text === oldName) literals.add(literal);
      }
      if (ts.isVariableDeclaration(node) && node.initializer && isRegistry(node.initializer) && ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const key = element.propertyName ?? element.name;
          if (key.getText(file).replace(/^['"]|['"]$/g, '') === oldName) record(file, key, 'registry binding', element.propertyName ? newName : `${newName}: ${oldName}`);
        }
      }
      if (ts.isStringLiteralLike(node) && node.text === oldName && checker.getContextualType(node)?.aliasSymbol === symbols.KoochIconName) literals.add(node);
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === 'require') &&
        node.arguments.some(argument => ts.isStringLiteralLike(argument) && /(?:^|\/)KoochIcon(?:\.[cm]?[jt]sx?)?$/.test(argument.text))) block(file, node, 'بارگذاری پویای رجیستری/مؤلفه قابل مهاجرت خودکار نیست.');
      if ((ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) && isRegistry(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
        const parent = node.parent;
        const enumeration = ts.isCallExpression(parent) && parent.arguments[0] === node && ts.isPropertyAccessExpression(parent.expression) &&
          ts.isIdentifier(parent.expression.expression) && parent.expression.expression.text === 'Object' && !resolveSymbol(parent.expression.expression) && ['entries', 'keys', 'values'].includes(parent.expression.name.text);
        if (!ts.isImportSpecifier(parent) && !ts.isExportSpecifier(parent) && !ts.isTypeQueryNode(parent) &&
          !(ts.isPropertyAccessExpression(parent) && parent.expression === node) && !(ts.isElementAccessExpression(parent) && parent.expression === node) &&
          !(ts.isVariableDeclaration(parent) && parent.initializer === node) && !enumeration) block(file, node, 'استفادهٔ بازتابی یا حل‌نشده از رجیستری نیازمند بررسی دستی است.');
      }
      // Passing the renderer as data/calling it cannot be proven safe by JSX analysis.
      if ((ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) && isComponent(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !ts.isImportSpecifier(node.parent) && !ts.isExportSpecifier(node.parent) &&
        !ts.isJsxOpeningElement(node.parent) && !ts.isJsxClosingElement(node.parent) && !ts.isJsxSelfClosingElement(node.parent) &&
        !(ts.isVariableDeclaration(node.parent) && node.parent.initializer === node)) block(file, node, 'ارجاع غیر JSX به مؤلفه نیازمند بررسی دستی است.');
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  for (const literal of literals) {
    const file = literal.getSourceFile();
    let container = literal.parent;
    while (container && !ts.isVariableDeclaration(container) && !ts.isFunctionLike(container)) container = container.parent;
    if (container && ts.isVariableDeclaration(container)) {
      const declaration = container;
      if (!(declaration.parent.flags & ts.NodeFlags.Const) || declaration.parent.parent.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) block(file, declaration, 'ثابت نام، تغییرپذیر یا صادرشده است و نیازمند بررسی دستی است.');
      const symbol = ts.isIdentifier(declaration.name) && resolveSymbol(declaration.name);
      if (!symbol) block(file, declaration, 'ثابت نام به‌صورت ایمن قابل مهاجرت نیست.');
      for (const node of identifierUses.get(symbol) ?? []) {
        if (node === declaration.name) continue;
        let ancestor = node;
        while (ancestor && !safeExpressions.has(ancestor)) ancestor = ancestor.parent;
        if (!ancestor) block(node.getSourceFile(), node, 'ثابت مشترک خارج از ارجاع آیکون استفاده شده است؛ تغییر خودکار مجاز نیست.');
      }
    }
    if (file.fileName !== registryPath) record(file, literal, 'static icon name', `${literal.getText(file)[0]}${newName}${literal.getText(file)[0]}`);
  }
  // Path search deliberately does not replace physical asset references. Ambiguous text blocks rename.
  for (const [filename, source] of Object.entries(inputs)) {
    if (filename === registryPath) continue;
    let searchable = source;
    if (filename === docsPath) {
      const start = source.indexOf('<!-- icons:inventory:start -->'), end = source.indexOf('<!-- icons:inventory:end -->');
      if (start >= 0 && end > start) searchable = source.slice(0, start) + ' '.repeat(end + '<!-- icons:inventory:end -->'.length - start) + source.slice(end + '<!-- icons:inventory:end -->'.length);
    }
    const file = program.getSourceFile(filename);
    if (file) {
      const inspect = node => {
        if (ts.isStringLiteralLike(node) && new RegExp(`(?<![a-zA-Z0-9])${oldName}(?![a-zA-Z0-9])`).test(node.text) && !node.text.includes(src) &&
          !(covered.get(filename) ?? []).some(([a, b]) => a <= node.getStart(file) && b >= node.end)) block(file, node, 'رشتهٔ هم‌نام با معنای نامشخص؛ تغییر خودکار مجاز نیست.');
        ts.forEachChild(node, inspect);
      };
      inspect(file);
    } else {
      if (assetDeletion && (/url\(\s*(?:var\(|\$\{)/.test(searchable) || /["']svgs["']/.test(searchable) ||
        [...searchable.matchAll(/\/?svgs\/[^"'`\s<>()]*/g)].some(match => !/^\/?svgs\/[a-z0-9/-]+\.svg(?:[?#].*)?$/.test(match[0])))) {
        blockers.push({ file: relative(filename), line: 1, reason: 'مسیر SVG یا تصویر پویا در فایل قدیمی قابل حل نیست.' });
      }
      const needle = new RegExp(`(?<![a-zA-Z0-9])${oldName}(?![a-zA-Z0-9])`, 'g');
      for (const match of searchable.matchAll(needle)) {
        const line = searchable.slice(0, match.index).split('\n').length;
        const lineText = searchable.split('\n')[line - 1];
        if (lineText.includes(src)) continue;
        blockers.push({ file: relative(filename), line, reason: 'ارجاع متنی/پیکربندی نیازمند مهاجرت دستی است.' });
      }
    }
    const assetNeedle = assetDeletion ? src.split('/').at(-1) : src;
    const pathSource = assetDeletion ? searchable : source;
    for (const match of pathSource.matchAll(new RegExp(assetNeedle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))) references.push({ file: relative(filename), line: pathSource.slice(0, match.index).split('\n').length, kind: 'unchanged asset path', text: assetNeedle });
  }
  const changes = {};
  for (const [filename, list] of edits) {
    let result = inputs[filename], previous = Infinity;
    for (const edit of list.sort((a, b) => b.start - a.start)) {
      if (edit.end > previous) throw new Error('Overlapping reference edits');
      result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end); previous = edit.start;
    }
    changes[path.resolve(filename)] = result;
  }
  return { references, blockers: [...new Map(blockers.map(item => [JSON.stringify(item), item])).values()], changes };
}
