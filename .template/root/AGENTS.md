# AGENTS.md

This is a pnpm + TypeScript monorepo. Infrastructure is defined with AWS CDK
in TypeScript: the app entry point is `infra/bin/app.ts` (creates the `App`), each
service's stack is `infra/lib/<name>-stack.ts`, and `infra/cdk.json` tells the
CDK Toolkit how to run the app.

- `packages/<name>/` — shared TypeScript libraries (consumed via `workspace:*`)
- `apps/<name>/` — service source code
- `infra/` — the CDK app; `bin/app.ts` instantiates one stack per `service`

Packages are scaffolded from `template.yaml` + the `.template/` tree:
`pnpm new <lib|service> <name>` appends the package and re-renders the
list-driven root files (`infra/bin/app.ts`, `infra/test/app.test.ts`,
`tsconfig.json`, `README.md`).

## Read the construct library docs before writing code

AWS CDK service documentation ships inside the aws-cdk-lib package. After you
install dependencies with `pnpm install` (so `infra/node_modules/aws-cdk-lib`
exists) and before you write CDK constructs, find the service READMEs once:

```sh
find infra/node_modules/aws-cdk-lib -name README.md
```

For each AWS service you use, read that service's module README (for example,
`infra/node_modules/aws-cdk-lib/aws-s3/README.md`) first and follow its
documented construct usage and patterns. Not every service has a README; a
missing one is not an error.

Before reading a service README, list its section headings with
`grep -n '^#' infra/node_modules/aws-cdk-lib/<module>/README.md`, then read
only the sections for the constructs you use (for example with
`sed -n '<start>,<end>p'`). Do not read a whole README into context or
re-read a section you have already read.

## Check your work

- `pnpm build` — type-check every package + infra.
- `pnpm test` — run the jest unit tests.
- `cd infra && pnpm exec cdk synth` — synthesize the CloudFormation templates.
- `cd infra && pnpm exec cdk diff` — compare against the deployed stack.
- `pnpm exec cdk deploy` changes a real AWS account. Ask the user first.

## More resources

- [AWS CDK Reference](https://docs.aws.amazon.com/cdk/api/)
