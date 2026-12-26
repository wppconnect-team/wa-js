#!/usr/bin/env node
'use strict';

/**
 * Apply the auto-fixable part of a heal plan to a wa-js worktree.
 *
 * Only `safeFixes.knownModuleIds` is written, and only by exact AST position in
 * `src/loader/knownModuleIds.ts`. Dry-run is the default; pass `--apply` to
 * write. Any skipped or conflicting entry makes the command refuse the whole
 * plan without writing and exit 2, so a workflow never opens a PR from a
 * partial plan.
 *
 * Usage:
 *   node tools/autoheal/apply-safe.cjs --plan <plan.json> --worktree <wa-js> [--apply]
 */

const fs = require('fs');
const path = require('path');
const { applyKnownModuleIdUpdates } = require('./lib/apply-known-ids.cjs');
const { validatePlan } = require('./lib/plan.cjs');

function parseArgs(argv) {
  const args = { plan: null, worktree: null, dryRun: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--plan') args.plan = argv[++i];
    else if (a === '--worktree') args.worktree = argv[++i];
    else if (a === '--apply') args.dryRun = false;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node tools/autoheal/apply-safe.cjs --plan <heal-plan.json> --worktree <wa-js path> [--apply]'
    );
    return;
  }
  if (!args.plan || !args.worktree) {
    console.error(
      'Usage: node tools/autoheal/apply-safe.cjs --plan <heal-plan.json> --worktree <wa-js path> [--apply]'
    );
    process.exit(64);
  }
  const plan = JSON.parse(fs.readFileSync(args.plan, 'utf8'));
  const validation = validatePlan(plan);
  if (!validation.ok) {
    console.error(`Refusing invalid plan: ${validation.errors.join(', ')}`);
    process.exitCode = 2;
    return;
  }
  const updates = (plan.safeFixes && plan.safeFixes.knownModuleIds) || [];
  const result = applyKnownModuleIdUpdates(args.worktree, updates, {
    dryRun: args.dryRun,
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.skipped.length > 0) process.exitCode = 2;
  else if (result.applied.length > 0 && args.dryRun) process.exitCode = 1;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  }
}

module.exports = { parseArgs };
