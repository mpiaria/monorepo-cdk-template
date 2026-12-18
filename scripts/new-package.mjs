#!/usr/bin/env node
/**
 * `pnpm new <lib|service> <name> [--description "…"] [--deps a,b]`
 *
 * Appends a package to template.yaml, renders its fragment into the monorepo,
 * and re-renders the list-driven root files (infra/bin/app.ts,
 * infra/test/app.test.ts, tsconfig.json, README.md) so `for` loops pick up
 * the new package.
 *
 * Positionals land in the commander-style `_` array, so parse them from there
 * rather than as flags.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { loadConfig, resolveTemplateDir, makeEnv, renderTemplate, renderTree } from './lib.mjs';

function fail(msg) {
  console.error(`error: ${msg}`);
  console.error('usage: pnpm new <lib|service> <name> [--description "…"] [--deps a,b]');
  process.exit(1);
}

const argv = process.argv.slice(2);
const flags = {};
const positionals = [];
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === '--description') flags.description = argv[++i];
  else if (arg === '--deps') flags.deps = argv[++i];
  else positionals.push(arg);
}

const type = positionals[0];
const name = positionals[1];
if (!type || !name) fail('missing <type> or <name>');
if (!['lib', 'service'].includes(type)) fail(`unknown type "${type}" (expected lib|service)`);
if (!/^[a-z][a-z0-9-]*$/.test(name)) fail(`invalid package name "${name}" (lowercase letters, digits, hyphens; must start with a letter)`);

const repoRoot = process.cwd();
const templateDir = resolveTemplateDir(repoRoot);
const config = loadConfig(repoRoot);

if (config.packages.some((p) => p.name === name)) fail(`package "${name}" already exists in template.yaml`);

const pkg = {
  name,
  type,
  ...(flags.description ? { description: flags.description } : {}),
  ...(flags.deps
    ? {
        deps: flags.deps
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean)
      }
    : {})
};
config.packages.push(pkg);

// Persist template.yaml
const configPath = path.join(repoRoot, 'template.yaml');
fs.writeFileSync(configPath, yaml.dump(config, { lineWidth: 1000 }));

// Render the new package's fragment
const env = makeEnv(templateDir);
const pkgContext = {
  name,
  type,
  description: pkg.description ?? '',
  deps: pkg.deps ?? []
};
const baseDir = type === 'lib' ? 'packages' : 'apps';
const dest = path.join(repoRoot, baseDir, name);
renderTree(env, templateDir, path.join('fragments', type), dest, pkgContext, {}, ['__infra__']);

if (type === 'service') {
  // __name__ in the FILENAME is the lowercase package name (matches the import
  // specifier in app.ts — case matters on Linux); the class name inside is
  // PascalCased via `{{ name | pascal }}`.
  renderTree(
    env,
    templateDir,
    path.join('fragments', type, '__infra__'),
    path.join(repoRoot, 'infra'),
    pkgContext,
    { __name__: name }
  );
}

// Re-render the list-driven root files against the full package list.
const listDriven = ['infra/bin/app.ts.njk', 'infra/test/app.test.ts.njk', 'tsconfig.json.njk', 'README.md.njk'];
const context = { config, packages: config.packages };
for (const rel of listDriven) {
  const out = path.join(repoRoot, rel.replace(/\.njk$/, ''));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, renderTemplate(env, templateDir, path.join('root', rel), context));
}

console.log(`Added ${type} package "${name}" to template.yaml.`);
console.log('  next: pnpm install, pnpm build, and (for services) `cd infra && pnpm exec cdk synth`');
