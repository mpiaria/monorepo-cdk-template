#!/usr/bin/env node
/**
 * CI guard: render the template into a temp dir, then prove the result is
 * sound: pnpm install → pnpm build → pnpm test → cdk synth (token mode: no
 * CDK_DEFAULT_ACCOUNT, no AWS calls, no credentials needed).
 *
 * Also smoke-tests `new-package.mjs` by adding a package to the temp render
 * and re-rendering its fragment + list-driven root files.
 *
 * Usage: node validate.mjs [--keep]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, resolveTemplateDir, renderRepo } from './scripts/lib.mjs';

const repoRoot = path.dirname(fileURLToPath(import.meta.url)); // template repo root
const keep = process.argv.includes('--keep');
const templateDir = resolveTemplateDir(repoRoot);
const config = loadConfig(repoRoot);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-template-'));
console.log(`rendering into ${tmp}`);
renderRepo(tmp, config, templateDir, { bundle: true });

/** Run a command in dir; NODE_ENV is stripped so a production shell can't
 * make pnpm skip devDeps (build fails confusingly). */
function run(cmd, args, dir) {
  const env = { ...process.env };
  delete env.NODE_ENV;
  console.log(`\n$ ${cmd} ${args.join(' ')}  (in ${path.relative(tmp, dir) || '.'})`);
  execFileSync(cmd, args, { cwd: dir, env, stdio: 'inherit' });
}

try {
  run('pnpm', ['install', '--no-frozen-lockfile'], tmp);
  run('pnpm', ['build'], tmp);
  run('pnpm', ['test'], tmp);
  run('pnpm', ['exec', 'cdk', 'synth', '--quiet'], path.join(tmp, 'infra'));

  // Smoke-test the consumer scaffolder inside the rendered repo.
  run('node', ['scripts/new-package.mjs', 'service', 'worker', '--description', 'Smoke-test worker', '--deps', 'shared'], tmp);
  run('pnpm', ['install', '--no-frozen-lockfile'], tmp);
  run('pnpm', ['build'], tmp);
  run('pnpm', ['test'], tmp);
  run('pnpm', ['exec', 'cdk', 'synth', '--quiet'], path.join(tmp, 'infra'));

  console.log('\n✅ validate: render → install → build → test → synth → new package → re-synth all passed');
} finally {
  if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
  else console.log(`(kept render at ${tmp})`);
}
