#!/usr/bin/env node
'use strict';

/**
 * Validate a heal plan artifact before the write job consumes it.
 *
 * Exit code 0 means the plan is narrowly scoped to safe knownModuleIds
 * updates; any other exit code means the plan must not be applied, pushed or
 * posted.
 *
 * Usage:
 *   node tools/autoheal/validate-plan.cjs --plan <plan.json>
 */

const fs = require('fs');
const path = require('path');
const { validatePlan } = require('./lib/plan.cjs');

function parseArgs(argv) {
  const args = {
    plan: path.join(__dirname, 'reports', 'latest-plan.json'),
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--plan') args.plan = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node tools/autoheal/validate-plan.cjs --plan <heal-plan.json>'
    );
    return;
  }
  const plan = JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8'));
  const result = validatePlan(plan);
  if (!result.ok) {
    console.error(`Invalid auto-heal plan: ${result.errors.join(', ')}`);
    process.exitCode = 1;
    return;
  }
  const updates = plan.safeFixes.knownModuleIds.length;
  console.log(
    `Valid auto-heal plan: fingerprint ${plan.fingerprint}, exit ${plan.exitCode}, ${updates} safe update(s), ${plan.issueDrafts.length} issue draft(s)`
  );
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
