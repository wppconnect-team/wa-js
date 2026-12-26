# Auto-heal toolkit

Experimental read-only compatibility auditor and narrowly scoped metadata repairer for WA-JS. **No scheduled automation is enabled by this directory.** The GitHub Actions file is a template because it needs a dedicated read-only probe runner, a write-capable bot token and maintainer approval.

## What it does

WA-JS resolution metadata drifts when WhatsApp Web moves, renames or removes internal modules. This toolkit observes the live page without invoking feature APIs, classifies each unresolved binding, and separates deterministic metadata updates from changes that need a human.

| Class                                                                                    | Action                                                                             |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| R1 stale `KNOWN_MODULE_IDS` hint (recorded module absent, replacement confirmed present) | Safe apply to `src/loader/knownModuleIds.ts`, then validate and prepare a draft PR |
| R2 lazy module metadata (`LAZY_MODULES`)                                                 | Review note only                                                                   |
| R3 ignore-list drift (`ignoreFailModules` vs `IGNORE_FAIL_MODULES`)                      | Review only; never auto-adds ignores                                               |
| R4 native binding/signature/export failure                                               | Deduplicated issue draft; no code changes                                          |
| R5 ambiguous module id (`_moduleIdMap` shared-export attribution)                        | Informational only; never rewritten                                                |
| R6 `fallback_*` now has a native module                                                  | Review note; fallback stays for older WA versions                                  |

The R1 check is deliberately strict: `_moduleIdMap` is keyed by exported value, so a re-exported function can be attributed to another module. A rewrite requires the recorded module to be absent **and** the replacement module to be present. The refreshed hint is also safe for older WA versions because `searchId()` validates the hint with the export condition and falls back to the full scan.

The generated probe records only binding names, module ids, module presence, Bootloader component names and version strings. It never calls feature functions or reads chats, contacts, phone numbers or tokens. Live runs require a Chrome DevTools endpoint with an authenticated WhatsApp Web page; use `--cdp <url>` or `AUTOHEAL_CDP_URL` (default `http://127.0.0.1:9222`).

## Commands

```bash
# Unit tests
npm run test:autoheal

# Live read-only probe -> reports
node tools/autoheal/sense.cjs --live --cdp http://127.0.0.1:9222

# Reclassify a saved audit without a browser
node tools/autoheal/sense.cjs --input tools/autoheal/reports/latest-audit.json

# Validate a plan artifact before the write job applies, pushes or posts it
node tools/autoheal/validate-plan.cjs --plan tools/autoheal/reports/latest-plan.json

# Dry-run / apply the safe metadata portion of a plan
node tools/autoheal/apply-safe.cjs --plan tools/autoheal/reports/latest-plan.json --worktree . --dry-run
node tools/autoheal/apply-safe.cjs --plan tools/autoheal/reports/latest-plan.json --worktree . --apply

# Churn evidence
node tools/autoheal/churn-report.cjs --since 2026-01-01
```

Exit codes:

- `sense.cjs`: `0` no actionable drift, `1` R1 apply candidate exists, `2` blocking/unexplained drift, other non-zero runtime failure.
- `validate-plan.cjs`: `0` plan is valid and narrowly scoped to R1 `knownModuleIds`; non-zero invalid or widened plan.
- `apply-safe.cjs`: `0` clean/applied, `1` changes pending in dry-run, `2` skipped, conflicting or invalid plan. It refuses the entire plan without writing when any entry is skipped. Never open a PR when apply exits `2`.

Generated `reports/` and `.runtime/` files are ignored. The validator rejects plans with unexpected target files, `fallback_*` targets, unsafe module ids, non-empty `lazyMetadata`, mismatched branch/fingerprint/title/file scope, or missing blocking issue drafts. `apply-safe` only edits exact AST positions in `src/loader/knownModuleIds.ts`, refuses the whole plan when any entry is a duplicate/missing key, current-value mismatch, `fallback_*` target or unsafe target id, and only emits low-risk metadata changes.

## Workflow activation

`autoheal-workflow.template.yml` is a design template and is not active. It splits the security boundary into two jobs:

1. `probe` runs only on the dedicated `[self-hosted, wa-live-readonly]` runner with `contents: read`. It never receives `AUTOHEAL_APP_TOKEN`, checks out the run's immutable `github.sha` with `persist-credentials: false`, runs the read-only live probe and uploads only the audit/report/plan artifact.
2. `publish` runs on GitHub-hosted `ubuntu-latest` with no DevTools/live session. It checks out the same immutable `github.sha`, downloads the artifact, validates the plan with `validate-plan.cjs` before any write, and exposes `AUTOHEAL_APP_TOKEN` only to the issue/PR publishing steps. It applies R1 metadata updates on a branch, runs `tsc`, lint, `build:prd`, the toolkit tests and `tests/loader-known-module-id.unit.spec.ts` (the full Playwright suite runs on the draft PR's CI), pushes the branch and opens or reuses one deduplicated draft PR or issue.

Pinning both jobs to the same immutable `github.sha` prevents a concurrent merge to `main` from making `publish` interpret the artifact with different source or validation code. The CDP helper selects a DevTools page only when its parsed URL origin is exactly `https://web.whatsapp.com`; HTTP, different-port and lookalike-subdomain origins are skipped.

The recommended rollout is report-only first, then deduplicated issues, then draft PRs for R1 only. Enabling it requires a maintainer decision on all of:

1. A dedicated self-hosted runner labelled `wa-live-readonly` with an isolated read-only WhatsApp Web browser profile and local CDP. Never store a personal session in repository secrets.
2. A GitHub App installation token (`AUTOHEAL_APP_TOKEN`) with `contents: write`, `pull-requests: write` and `issues: write`, because PRs created with the default `GITHUB_TOKEN` do not trigger normal pull-request workflows.
3. An `autoheal` label and repository rules that keep `main` protected. The bot never merges, never pushes to `main`, never closes PRs/issues and never edits wrapper code.

Generated draft PRs must still pass the repository's full validation (`npx tsc --noEmit`, `npm run lint`, `npm run build:prd`, the Playwright suite), reclassify the captured audit with zero remaps and zero blocking entries, and be re-probed live after a maintainer rebuilds the bundle.
