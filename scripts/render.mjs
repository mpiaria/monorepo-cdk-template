#!/usr/bin/env node
/**
 * `pnpm render` — render the whole monorepo from template.yaml into this repo.
 *
 * In the template repo this is primarily how validate.mjs works (into a temp
 * dir). In a consumer repo it re-renders the root files and any missing
 * fragment files without touching existing package.json.
 */
import path from 'node:path';
import { loadConfig, resolveTemplateDir, renderRepo } from './lib.mjs';

const repoRoot = process.cwd();
const templateDir = resolveTemplateDir(repoRoot);
const config = loadConfig(repoRoot);

const written = renderRepo(repoRoot, config, templateDir);
console.log(`Rendered ${written.length} file(s) from ${templateDir}`);
console.log('  next: pnpm install, pnpm build, pnpm test, and `cd infra && pnpm exec cdk synth`');
