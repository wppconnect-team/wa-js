#!/usr/bin/env node
'use strict';

/**
 * Auto-heal operator: SENSE (read-only live probe or supplied audit JSON) ->
 * CLASSIFY -> PLAN. Outputs audit, classification report and heal plan JSON.
 *
 * Usage:
 *   node tools/autoheal/sense.cjs --live
 *   node tools/autoheal/sense.cjs --input <audit.json>
 *   node tools/autoheal/sense.cjs --live --out reports/custom-report.json --plan reports/custom-plan.json
 *
 * Exit codes: 0 = no drift, 1 = safe auto-fix available, 2 = unexplained drift.
 */

const fs = require('fs');
const path = require('path');
const { loadModel } = require('./lib/model.cjs');
const { classify } = require('./lib/classify.cjs');
const { buildPlan } = require('./lib/plan.cjs');
const { buildProbeScript } = require('./lib/probe.cjs');
const { evalInCdp, DEFAULT_CDP_URL } = require('./lib/cdp.cjs');

const AUTOHEAL_DIR = __dirname;
const RUNTIME_DIR = path.join(AUTOHEAL_DIR, '.runtime');
const REPORTS_DIR = path.join(AUTOHEAL_DIR, 'reports');

function parseArgs(argv) {
  const args = {
    live: false,
    input: null,
    out: null,
    plan: null,
    cdp: process.env.AUTOHEAL_CDP_URL || DEFAULT_CDP_URL,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--live') args.live = true;
    else if (a === '--input') args.input = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--plan') args.plan = argv[++i];
    else if (a === '--cdp') args.cdp = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

async function runLiveProbe(model, cdpUrl) {
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  const script = buildProbeScript(model);
  const probePath = path.join(RUNTIME_DIR, 'probe.generated.js');
  fs.writeFileSync(probePath, script, 'utf8');
  const parsed = await evalInCdp(script, { cdpUrl });
  if (parsed && parsed.exception) {
    throw new Error(`Live probe exception: ${parsed.exception}`);
  }
  if (parsed && parsed.error) {
    throw new Error(`Live probe error: ${parsed.error}`);
  }
  return parsed;
}

function printSummary(report, audit, paths) {
  console.log(
    `WA ${report.versions.wa || '?'} | WPP ${report.versions.wpp || '?'} | modules ${audit.modulesMapCount || '?'} | components ${
      (audit.componentMap || []).length || '?'
    }`
  );
  console.log(
    `bindings: total ${report.summary.total} | resolved ${report.summary.resolved} | failed ${report.summary.failed} | threw ${report.summary.threw}`
  );
  const classes = Object.entries(report.counts)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  console.log(`classes: ${classes || '(none)'}`);
  console.log(
    `actionable: remaps ${report.summary.remaps} | blocking ${report.summary.blocking} | lazy stale ${report.summary.lazyMetadataStale} | lazy partial ${report.summary.lazyMetadataPartial}`
  );
  console.log(`fingerprint: ${report.fingerprint} | exit ${report.exitCode}`);
  if (report.blocking.length > 0) {
    console.log('BLOCKING:');
    for (const b of report.blocking) {
      console.log(`  - ${b.binding} [${b.class}] ${b.note || ''}`);
    }
  }
  if (report.remaps.length > 0) {
    console.log('REMAPPED (safe auto-fix candidates):');
    for (const r of report.remaps) {
      console.log(`  - ${r.name}: ${r.from} -> ${r.to}`);
    }
  }
  console.log(`report: ${paths.report}`);
  console.log(`plan:   ${paths.plan}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node tools/autoheal/sense.cjs [--live [--cdp <url>] | --input <audit.json>] [--out <report.json>] [--plan <plan.json>]'
    );
    return;
  }
  if (!args.live && !args.input) {
    args.live = true;
  }
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const model = loadModel();

  const audit = args.live
    ? await runLiveProbe(model, args.cdp)
    : JSON.parse(fs.readFileSync(path.resolve(args.input), 'utf8'));

  if (args.live) {
    fs.writeFileSync(
      path.join(REPORTS_DIR, 'latest-audit.json'),
      JSON.stringify(audit, null, 2) + '\n',
      'utf8'
    );
  }
  if (Array.isArray(audit.probeErrors) && audit.probeErrors.length > 0) {
    console.error('probe warnings:', audit.probeErrors.join('; '));
  }

  const report = classify(audit, model);
  const plan = buildPlan(report, model);

  const reportPath = path.resolve(
    args.out || path.join(REPORTS_DIR, 'latest-report.json')
  );
  const planPath = path.resolve(
    args.plan || path.join(REPORTS_DIR, 'latest-plan.json')
  );
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.mkdirSync(path.dirname(planPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n', 'utf8');

  printSummary(report, audit, { report: reportPath, plan: planPath });
  process.exitCode = report.exitCode;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  });
}

module.exports = { runLiveProbe, parseArgs };
