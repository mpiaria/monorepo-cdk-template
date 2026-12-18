#!/usr/bin/env node
/**
 * Shared rendering helpers for render.mjs / new-package.mjs / validate.mjs.
 *
 * Template resolution:
 *   - canonical (template repo): <scriptDir>/../.template  (has root/package.json.njk)
 *   - consumer bundle:           <cwd>/.template
 *
 * repoRoot is always process.cwd(): in the template repo the scripts run from
 * the repo root (via `pnpm validate` / `node scripts/...`), and consumer repos
 * have the scripts + .template/ bundled at their root too.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';
import nunjucks from 'nunjucks';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

export function resolveTemplateDir(repoRoot = process.cwd()) {
  const canonical = path.join(scriptDir, '..', '.template');
  if (fs.existsSync(path.join(canonical, 'root', 'package.json.njk'))) return canonical;
  const consumer = path.join(repoRoot, '.template');
  if (fs.existsSync(consumer)) return consumer;
  throw new Error(
    `No .template directory found (looked in ${canonical} and ${consumer}). ` +
      'Consumer repos must bundle .template/ alongside scripts/.'
  );
}

export function loadConfig(repoRoot = process.cwd()) {
  const configPath = path.join(repoRoot, 'template.yaml');
  const doc = yaml.load(fs.readFileSync(configPath, 'utf8'));
  if (!doc || typeof doc !== 'object') throw new Error(`${configPath} is empty`);
  if (!doc.name) throw new Error('template.yaml: missing required key `name`');
  doc.packages = Array.isArray(doc.packages) ? doc.packages : [];
  for (const pkg of doc.packages) {
    if (!pkg.name) throw new Error('template.yaml: every package needs a `name`');
    if (!['lib', 'service'].includes(pkg.type)) {
      throw new Error(`template.yaml: package "${pkg.name}" has unknown type "${pkg.type}" (expected lib|service)`);
    }
  }
  return doc;
}

export function makeEnv(templateDir) {
  const env = new nunjucks.Environment(
    new nunjucks.FileSystemLoader(templateDir),
    {
      autoescape: false,
      trimBlocks: true,
      lstripBlocks: true,
      // Root templates live in <templateDir>/root and reference `config` +
      // `packages`; fragments reference flat vars (name, description, deps).
    }
  );
  env.addFilter('pascal', (s) =>
    String(s)
      .split(/[-_ ]+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('')
  );
  return env;
}

/** Render one template file to a string. `.njk` files are rendered; anything else is copied. */
export function renderTemplate(env, templateDir, relativePath, context = {}) {
  const src = path.join(templateDir, relativePath);
  const raw = fs.readFileSync(src, 'utf8');
  if (!relativePath.endsWith('.njk')) return raw;
  return env.renderString(raw, context);
}

/**
 * Copy a whole source dir into dest, rendering `.njk` files and copying the
 * rest verbatim. When `substitutions` is given, a filename containing `__name__`
 * has that token replaced with the (already PascalCased) package name — the
 * token is used INSTEAD of `{{ name }}` so Nunjucks never sees a `{{ }}` in a
 * file path it is told to load.
 *
 * Returns the list of written relative paths.
 *
 * `skipDirs` lists directory names (relative to the walked tree's root level)
 * that must never be written — used to keep a package's fragment from
 * materializing its `__infra__` subdir inside the package dir (that subtree
 * renders separately into infra/lib with the __name__ token substituted).
 */
export function renderTree(
  env,
  templateDir,
  srcRel,
  destDir,
  context = {},
  substitutions = {},
  skipDirs = []
) {
  const srcDir = path.join(templateDir, srcRel);
  if (!fs.existsSync(srcDir)) return [];
  const written = [];
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const srcName = entry.name;
    const destName = srcName;
    if (entry.isDirectory() && skipDirs.includes(srcName)) continue;
    // `.njk` is stripped from the destination name (the source keeps it so the
    // template tree is self-describing); other files copy verbatim.
    let finalDestName = destName;
    for (const [token, value] of Object.entries(substitutions)) {
      finalDestName = finalDestName.split(token).join(value);
    }
    finalDestName = finalDestName.replace(/\.njk$/, '');
    const rel = path.join(srcRel, srcName);
    const dest = path.join(destDir, finalDestName);
    if (entry.isDirectory()) {
      // skipDirs applies only at this level: a skipped dir is the whole subtree.
      written.push(...renderTree(env, templateDir, rel, dest, context, substitutions));
    } else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const content = renderTemplate(env, templateDir, rel, context);
      fs.writeFileSync(dest, content);
      written.push(dest);
    }
  }
  return written;
}

/**
 * Copy the consumer bundle (the scaffolding that keeps `pnpm new` working
 * after generation) into repoRoot:
 *   - .template/   (fragments + list-driven root templates, verbatim copy)
 *   - scripts/     (render.mjs, new-package.mjs, lib.mjs)
 *   - template.yaml (the config actually used for this render)
 *
 * Skipped when repoRoot already is the source root (rendering in place).
 * `validate.mjs` is deliberately NOT bundled (template-repo only), and the
 * rendered consumer `package.json` is never overwritten.
 */
function bundleConsumer(repoRoot, templateDir, config) {
  const canonicalTemplate = path.join(scriptDir, '..', '.template');
  const isCanonical = path.resolve(templateDir) === path.resolve(canonicalTemplate);
  const sourceRoot = path.resolve(isCanonical ? path.join(scriptDir, '..') : repoRoot);
  if (sourceRoot === path.resolve(repoRoot)) return;

  fs.cpSync(path.join(sourceRoot, '.template'), path.join(repoRoot, '.template'), {
    recursive: true,
    force: true
  });
  const scriptsDest = path.join(repoRoot, 'scripts');
  for (const f of ['render.mjs', 'new-package.mjs', 'lib.mjs']) {
    const src = path.join(sourceRoot, 'scripts', f);
    if (fs.existsSync(src)) {
      fs.mkdirSync(scriptsDest, { recursive: true });
      fs.copyFileSync(src, path.join(scriptsDest, f));
    }
  }
  const destYaml = path.join(repoRoot, 'template.yaml');
  const srcYaml = path.join(sourceRoot, 'template.yaml');
  if (path.resolve(srcYaml) !== path.resolve(destYaml)) {
    fs.writeFileSync(destYaml, yaml.dump(config, { lineWidth: 1000 }));
  }
}

/**
 * Full render of a monorepo into repoRoot from `config`.
 *
 * 1. root tree (`.template/root/**`) rendered once with {config, packages}.
 * 2. one fragment per package (`.template/fragments/<type>/**`) rendered into
 *    packages/<name> (lib) or apps/<name> (service).
 * 3. service `__infra__` fragment rendered into infra/lib/<Name>-stack.ts with
 *    the __name__ filename token substituted.
 * 4. optional consumer bundle (see bundleConsumer).
 *
 * Never overwrites an existing rendered consumer package.json at repo root
 * (that file is created only if absent — consumer repos own it after first render).
 */
export function renderRepo(repoRoot, config, templateDir, { bundle = false } = {}) {
  const env = makeEnv(templateDir);
  const context = { config, packages: config.packages };
  const written = [];

  // 1. root tree
  const rootFiles = renderTree(env, templateDir, 'root', repoRoot, context);
  const rootPkgJson = path.join(repoRoot, 'package.json');
  if (!fs.existsSync(rootPkgJson)) {
    fs.writeFileSync(rootPkgJson, renderTemplate(env, templateDir, 'root/package.json.njk', context));
  }
  written.push(...rootFiles.filter((f) => f !== rootPkgJson));

  // 2. + 3. fragments
  for (const pkg of config.packages) {
    const pkgContext = {
      name: pkg.name,
      type: pkg.type,
      description: pkg.description ?? '',
      deps: pkg.deps ?? []
    };
    const baseDir = pkg.type === 'lib' ? 'packages' : 'apps';
    const dest = path.join(repoRoot, baseDir, pkg.name);
    // __infra__ must NOT materialize inside the package dir; it renders into
    // infra/lib below (with the __name__ token).
    written.push(
      ...renderTree(env, templateDir, path.join('fragments', pkg.type), dest, pkgContext, {}, ['__infra__'])
    );
    if (pkg.type === 'service') {
      // __name__ in the FILENAME is the lowercase package name so the rendered
      // file (infra/lib/main-stack.ts) matches the import specifier in
      // app.ts ('../lib/main-stack') — case matters on Linux. The class name
      // inside the file is PascalCased via the `{{ name | pascal }}` filter.
      const infraDest = path.join(repoRoot, 'infra');
      written.push(
        ...renderTree(
          env,
          templateDir,
          path.join('fragments', pkg.type, '__infra__'),
          infraDest,
          pkgContext,
          { __name__: pkgContext.name }
        )
      );
    }
  }
  if (bundle) bundleConsumer(repoRoot, templateDir, config);
  return written;
}
