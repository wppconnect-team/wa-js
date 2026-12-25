#!/usr/bin/env node
'use strict';

/**
 * Churn analysis: why wa-js keeps needing commits when WhatsApp Web changes.
 *
 * Heuristically categorizes fix commits since a cutoff by the compatibility
 * surface they touch, and combines that with the wa-version release cadence
 * and the latest live audit report. Output is deterministic evidence for the
 * auto-heal design; it is not used by the runtime tool.
 *
 * Usage: node tools/autoheal/churn-report.cjs [--since 2026-01-01]
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadModel, DEFAULT_REPO_ROOT } = require('./lib/model.cjs');

const REPORTS_DIR = path.join(__dirname, 'reports');

const COMPAT_FILES = {
  'src/loader/lazyModules.ts': 'lazyModules',
  'src/loader/knownModuleIds.ts': 'knownModuleIds',
  'src/loader/blacklist.ts': 'blacklist',
  'src/loader/index.ts': 'loader/index',
  'src/whatsapp/exportModule.ts': 'exportModule',
  'src/tools/updateModuleID.ts': 'updateModuleID',
};

function git(repoRoot, args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function parseArgs(argv) {
  const args = { since: '2026-01-01' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--since') args.since = argv[++i];
  }
  return args;
}

function classifyCommit(subject, files, patchAdded) {
  const lower = subject.toLowerCase();
  if (
    files.some((f) => f === 'src/loader/lazyModules.ts') ||
    /ensureLazyModule|ensureCommunityJob|ensure[A-Z]\w*Job\b/.test(patchAdded)
  ) {
    return 'lazy-bundle';
  }
  if (
    /options object|signature|named .*param|named .*argument|named .*encryption|version >?=|supported versions|new label deletion/.test(
      lower
    ) ||
    /compare\(\s*SANITIZED_VERSION|SANITIZED_VERSION_STR/.test(patchAdded)
  ) {
    return 'signature-or-version-gate';
  }
  if (
    files.some(
      (f) =>
        f === 'src/loader/index.ts' ||
        f === 'src/loader/blacklist.ts' ||
        f === 'src/whatsapp/exportModule.ts'
    )
  ) {
    return 'loader-runtime';
  }
  if (
    files.some((f) => f.startsWith('src/whatsapp/')) ||
    files.includes('src/loader/knownModuleIds.ts') ||
    /\bmodule\b|\bbinding\b|\bnative\b|\bremoved\b|\bmoved\b|\brenamed\b/.test(
      lower
    )
  ) {
    return 'native-binding';
  }
  return 'wrapper-logic';
}

function churn(repoRoot, since) {
  const sinceIso = `${since} 00:00:00`;
  const totalCommits = Number(
    git(repoRoot, ['rev-list', '--count', `--since=${sinceIso}`, 'HEAD']).trim()
  );
  const compatPaths = [
    'src/whatsapp',
    'src/loader',
    'src/tools/updateModuleID.ts',
  ];
  const compatCommits = Number(
    git(repoRoot, [
      'rev-list',
      '--count',
      `--since=${sinceIso}`,
      'HEAD',
      '--',
      ...compatPaths,
    ]).trim()
  );
  const fixCommitsAll = Number(
    git(repoRoot, [
      'rev-list',
      '--count',
      `--since=${sinceIso}`,
      'HEAD',
      '--grep=^fix',
    ]).trim()
  );
  const fixSrc = git(repoRoot, [
    'log',
    `--since=${sinceIso}`,
    '--format=%H%x1f%ad%x1f%s',
    '--date=short',
    '--grep=^fix',
    '--',
    'src',
  ])
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, date, subject] = line.split('\x1f');
      return { sha, date, subject };
    });

  const fileChurn = {};
  for (const rel of Object.keys(COMPAT_FILES)) {
    fileChurn[rel] = Number(
      git(repoRoot, [
        'rev-list',
        '--count',
        `--since=${sinceIso}`,
        'HEAD',
        '--',
        rel,
      ]).trim()
    );
  }

  const categories = {};
  const recent = [];
  for (const commit of fixSrc) {
    const files = git(repoRoot, [
      'diff-tree',
      '--no-commit-id',
      '--name-only',
      '-r',
      commit.sha,
    ])
      .trim()
      .split('\n')
      .filter(Boolean);
    const patch = git(repoRoot, [
      'show',
      '--format=',
      '--unified=0',
      commit.sha,
      '--',
      'src',
    ]);
    const added = patch
      .split('\n')
      .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
      .join('\n');
    const category = classifyCommit(commit.subject, files, added);
    categories[category] = categories[category] || { count: 0, sample: [] };
    categories[category].count++;
    if (categories[category].sample.length < 6) {
      categories[category].sample.push({
        sha: commit.sha.slice(0, 10),
        date: commit.date,
        subject: commit.subject,
      });
    }
    recent.push({
      sha: commit.sha.slice(0, 10),
      date: commit.date,
      subject: commit.subject,
      category,
    });
  }

  return {
    since,
    totalCommits,
    fixCommitsAll,
    fixCommitsTouchingSrc: fixSrc.length,
    compatTouchingCommits: compatCommits,
    compatShareOfCommits:
      totalCommits > 0 ? +((compatCommits / totalCommits) * 100).toFixed(1) : 0,
    fileChurn,
    categories,
    recent,
  };
}

function waCadence(repoRoot) {
  const versionsPath = path.join(
    repoRoot,
    'node_modules',
    '@wppconnect',
    'wa-version',
    'versions.json'
  );
  if (!fs.existsSync(versionsPath)) return null;
  const data = JSON.parse(fs.readFileSync(versionsPath, 'utf8'));
  const versions = Array.isArray(data.versions) ? data.versions : [];
  const days = new Set(versions.map((v) => String(v.released).slice(0, 10)));
  const sorted = [...days].sort();
  return {
    catalogVersionCount: versions.length,
    firstDay: sorted[0] || null,
    lastDay: sorted[sorted.length - 1] || null,
    days: days.size,
    avgVersionsPerDay: days.size
      ? +(versions.length / days.size).toFixed(1)
      : 0,
    currentVersion: data.currentVersion || null,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const repoRoot = DEFAULT_REPO_ROOT;
  const model = loadModel(repoRoot);
  const reportPath = path.join(REPORTS_DIR, 'latest-report.json');
  const liveAudit = fs.existsSync(reportPath)
    ? (() => {
        const r = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        return {
          generatedAt: r.generatedAt,
          versions: r.versions,
          summary: r.summary,
          counts: r.counts,
          fingerprint: r.fingerprint,
        };
      })()
    : null;

  const out = {
    generatedAt: new Date().toISOString(),
    churn: churn(repoRoot, args.since),
    waVersionCadence: waCadence(repoRoot),
    liveAudit,
    metadataSurface: {
      knownModuleIds: Object.keys(model.known).length,
      lazyModules: Object.keys(model.lazy).length,
      ciIgnoreFailModules: model.ciIgnore.length,
      runtimeIgnoreFailModules: model.runtimeIgnore.length,
      optionalBindings: model.optionalBindings.length,
      ciRuntimeIgnoreOverlap: (() => {
        const runtime = new Set(model.runtimeIgnore.map((x) => x.name));
        return model.ciIgnore.filter((x) =>
          runtime.has(x.name.split('.').pop())
        ).length;
      })(),
    },
  };

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const outPath = path.join(REPORTS_DIR, 'churn-report.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');

  console.log(
    `commits since ${args.since}: total ${out.churn.totalCommits}, fix (src) ${out.churn.fixCommitsTouchingSrc}, compatibility paths ${out.churn.compatTouchingCommits} (${out.churn.compatShareOfCommits}%)`
  );
  console.log('file churn:', JSON.stringify(out.churn.fileChurn));
  console.log('categories:');
  for (const [cat, v] of Object.entries(out.churn.categories)) {
    console.log(`  ${cat}: ${v.count}`);
  }
  if (out.waVersionCadence) {
    console.log(
      `wa-version catalog: ${out.waVersionCadence.catalogVersionCount} versions across ${out.waVersionCadence.days} days (${out.waVersionCadence.firstDay}..${out.waVersionCadence.lastDay}), avg ${out.waVersionCadence.avgVersionsPerDay}/day`
    );
  }
  console.log('metadata surface:', JSON.stringify(out.metadataSurface));
  console.log('report:', outPath);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  }
}

module.exports = { churn, classifyCommit, waCadence };
