# monorepo-cdk-template

A [GitHub template repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-repository-template) for building monorepos with:

- **[pnpm](https://pnpm.io) workspaces** — one workspace per package (`packages/*`, `apps/*`) plus the `infra/` CDK app
- **[TypeScript](https://www.typescriptlang.org)** — strict, ES2022
- **[AWS CDK](https://docs.aws.amazon.com/cdk/latest/guide/home.html)** — pinned `aws-cdk-lib` 2.279.0 / `aws-cdk` 2.1151.0 (bump both together)
- **[Nunjucks](https://nunjucks.io)** — the scaffolding language: the repo *is* the template

## How it works

The consumer of this template edits **`template.yaml`** (the list of packages:
`lib` → `packages/<name>`, `service` → `apps/<name>` + a CDK stack in
`infra/lib/<name>-stack.ts`), then runs the scaffolding:

| Command | What it does |
| --- | --- |
| `pnpm render` | Re-renders root files + any missing fragment files from `template.yaml` |
| `pnpm new <lib\|service> <name> [--description "…"] [--deps a,b]` | Appends a package to `template.yaml`, renders its fragment, and re-renders the list-driven root files (`infra/bin/app.ts`, `infra/test/app.test.ts`, `tsconfig.json`, `README.md`) |

Because the scripts and `.template/` tree are bundled into every consumer repo,
`pnpm new` keeps working for the life of the generated project — the renderer
lives with the consumer, not in a remote tool.

## Layout

```
.template/
  root/                    # rendered once into the repo root
    package.json.njk       #   root package.json (never overwritten after first render)
    tsconfig.json.njk      #   list-driven: includes every package
    README.md.njk          #   list-driven: package table
    AGENTS.md, .gitignore, pnpm-workspace.yaml
    infra/
      bin/app.ts.njk       #   list-driven: instantiates one stack per service
      cdk.json             #   context key: appEnvironment (NOT "environment" — see below)
      test/app.test.ts.njk #   list-driven: one synth test per service stack
  fragments/
    lib/                   # → packages/<name>  (package.json, tsconfig, src/index.ts)
    service/               # → apps/<name>
      __infra__/lib/__name__-stack.ts.njk   # → infra/lib/<Name>-stack.ts
scripts/
  render.mjs               # `pnpm render`
  new-package.mjs          # `pnpm new …`
  lib.mjs                  # shared renderer (also how consumers resolve .template/)
validate.mjs               # CI guard (template repo only, NOT bundled into consumers)
template.yaml              # the config source of truth
```

### Design decisions

- **`__name__` is a filename token, not `{{ name }}`** — the renderer
  substitutes the mapped (PascalCased) basename, so Nunjucks never sees
  `{{ }}` in a path it loads.
- **No Stack field named `environment`** — that shadows CDK's built-in
  account/region spec and fails synth with
  `Unable to parse environment specification`. This template uses an
  `appEnvironment` context key → `appEnv` local instead.
- **CI validates in token mode** — without `CDK_DEFAULT_ACCOUNT`, CDK
  synthesizes without AWS calls or credentials.

## Using this as a GitHub template

1. GitHub → this repo → **Settings** → **General** → **Repository template** →
   **Create a template repository**.
2. **Use this template** → create your repo (GitHub's "Use this template" UI
   copies the tree, including `template.yaml` and `.template/`).
3. In the new repo:
   ```sh
   # 1. make it yours
   #    - rename in template.yaml (name/description)
   #    - adjust packages as needed
   pnpm install
   pnpm build
   pnpm test
   cd infra && pnpm exec cdk synth
   ```
4. Add packages with `pnpm new service billing --description "Billing service" --deps shared`.
5. Delete the template's git history (`git init` + fresh commit) before you
   build on it.

## Validating the template

```sh
pnpm install
pnpm validate
```

`validate.mjs` renders into a temp dir, then runs `pnpm install` → `pnpm build`
→ `pnpm test` → `cdk synth --quiet` (token mode), then smoke-tests `pnpm new`
by adding a `worker` service and re-running the full chain. This is what CI
runs on every push/PR (`.github/workflows/ci.yml`).
