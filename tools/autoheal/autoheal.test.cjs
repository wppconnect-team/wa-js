'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const path = require('path');

const { loadModel, DEFAULT_REPO_ROOT } = require('./lib/model.cjs');
const { classify } = require('./lib/classify.cjs');
const { buildPlan, validatePlan } = require('./lib/plan.cjs');
const { applyKnownModuleIdUpdates } = require('./lib/apply-known-ids.cjs');
const { buildProbeScript } = require('./lib/probe.cjs');
const { classifyCommit } = require('./churn-report.cjs');
const {
  evalInCdp,
  isWhatsAppWebUrl,
  selectWhatsAppPage,
} = require('./lib/cdp.cjs');

function fixtureModel() {
  return {
    known: {
      foo: 'WAWebFoo',
      moved: 'WAWebOld',
      shared: 'WAWebShared',
      lazyFn: 'WAWebLazy',
      statusFn: 'WAWebLegacyStatus',
    },
    lazy: {
      WAWebLazy: {
        id: 'WAWebLazy',
        components: ['CompLazy'],
        resources: [],
        pattern: null,
      },
      WAWebLazyStale: {
        id: 'WAWebLazyStale',
        components: ['DeadComp'],
        resources: [],
        pattern: { source: 'Other', flags: '' },
      },
    },
    ciIgnore: [{ name: 'functions.legacyFn', reason: 'removed' }],
    runtimeIgnore: [{ name: 'legacyFn', reason: 'removed' }],
    optionalBindings: ['functions.statusFn'],
  };
}

function fixtureAudit() {
  return {
    wa: '2.3000.9999999999',
    wpp: '4.8.6',
    total: 8,
    resolved: 3,
    failed: [
      'functions.legacyFn',
      'functions.lazyFn',
      'functions.statusFn',
      'functions.brandNew',
    ],
    threw: [],
    moduleIds: {
      'functions.foo': 'WAWebFoo',
      'functions.moved': 'WAWebNew',
      'functions.shared': 'WAWebOther',
    },
    modulePresence: {
      WAWebFoo: { present: true, finished: true },
      WAWebOld: { present: false, finished: false },
      WAWebNew: { present: true, finished: true },
      WAWebShared: { present: true, finished: true },
      WAWebOther: { present: true, finished: true },
      WAWebLazy: { present: false, finished: false },
    },
    componentMap: ['CompLazy', 'OtherComp'],
  };
}

test('parses the real wa-js compatibility metadata', () => {
  const model = loadModel(DEFAULT_REPO_ROOT);
  assert.ok(Object.keys(model.known).length > 400);
  assert.ok(model.ciIgnore.length > 20);
  assert.ok(model.runtimeIgnore.length > 10);
  assert.ok(Object.keys(model.lazy).length > 10);
  assert.ok(model.lazy.WAWebChatForwardMessage);
  assert.ok(model.optionalBindings.includes('functions.getStatus'));
});

test('classifies expected, auto-fixable and blocking drift', () => {
  const report = classify(fixtureAudit(), fixtureModel());
  const byBinding = Object.fromEntries(
    report.classifications.map((c) => [c.binding, c])
  );

  assert.equal(
    byBinding['functions.foo'],
    undefined,
    'resolved binding is omitted'
  );
  assert.equal(byBinding['functions.moved'].class, 'REMAPPED_MODULE');
  assert.equal(byBinding['functions.moved'].expectedModuleId, 'WAWebOld');
  assert.equal(byBinding['functions.moved'].actualModuleId, 'WAWebNew');
  assert.equal(byBinding['functions.shared'].class, 'MODULE_ID_AMBIGUOUS');
  assert.equal(byBinding['functions.shared'].autoFixable, false);
  assert.equal(byBinding['functions.legacyFn'].class, 'IGNORED_LEGACY');
  assert.deepEqual(byBinding['functions.legacyFn'].lists, ['ci', 'runtime']);
  assert.equal(byBinding['functions.lazyFn'].class, 'LAZY_BUNDLE');
  assert.equal(byBinding['functions.statusFn'].class, 'OPTIONAL_FALLBACK');
  assert.equal(byBinding['functions.brandNew'].class, 'UNEXPLAINED');

  assert.equal(report.summary.expected, 3);
  assert.equal(report.summary.remaps, 1);
  assert.equal(report.summary.blocking, 1);
  assert.equal(report.summary.lazyMetadataStale, 1);
  assert.equal(report.exitCode, 2);
  assert.equal(report.remaps.length, 1);
  assert.equal(report.remaps[0].name, 'moved');
  assert.equal(report.blocking.length, 1);
  assert.equal(report.blocking[0].binding, 'functions.brandNew');
  assert.match(report.fingerprint, /^[0-9a-f]{12}$/);
});

test('does not auto-remap when the replacement module presence is unconfirmed', () => {
  const audit = fixtureAudit();
  audit.failed = [];
  delete audit.modulePresence.WAWebNew;
  const report = classify(audit, fixtureModel());
  assert.equal(report.remaps.length, 0);
  const moved = report.classifications.find(
    (c) => c.binding === 'functions.moved'
  );
  assert.equal(moved.class, 'MODULE_ID_AMBIGUOUS');
  assert.equal(moved.autoFixable, false);
  assert.equal(report.exitCode, 0);
});

test('plan emits a PR draft for safe remaps and an issue for unexplained drift', () => {
  const report = classify(fixtureAudit(), fixtureModel());
  const plan = buildPlan(report, fixtureModel());
  assert.equal(plan.safeFixes.knownModuleIds.length, 1);
  assert.deepEqual(plan.safeFixes.knownModuleIds[0], {
    name: 'moved',
    binding: 'functions.moved',
    from: 'WAWebOld',
    to: 'WAWebNew',
    file: 'src/loader/knownModuleIds.ts',
    risk: 'low',
    rationale: plan.safeFixes.knownModuleIds[0].rationale,
  });
  assert.ok(plan.prDraft);
  assert.match(
    plan.prDraft.branch,
    /^autoheal\/known-module-ids-[0-9a-f]{12}$/
  );
  assert.match(plan.prDraft.body, /WAWebOld/);
  assert.equal(plan.prDraft.requiresManualApproval, true);
  assert.equal(plan.issueDrafts.length, 1);
  assert.match(plan.issueDrafts[0].title, /1 unresolved compatibility binding/);
  assert.match(plan.issueDrafts[0].body, /functions\.brandNew/);
  assert.ok(plan.issueDrafts[0].body.includes(plan.fingerprint));
  assert.deepEqual(plan.issueDrafts[0].labels, ['autoheal']);
  assert.equal(plan.lazyMetadataReview[0].moduleId, 'WAWebLazyStale');
  assert.equal(plan.lazyMetadataReview[0].stale, true);
  assert.deepEqual(plan.lazyMetadataReview[0].patternMatches, ['OtherComp']);
  assert.equal(plan.ignoreListReview.autoFixable, false);
  assert.equal(plan.ignoreListReview.overlapCount, 1);
  assert.deepEqual(plan.ignoreListReview.ciOnly, []);
  assert.deepEqual(plan.ignoreListReview.runtimeOnly, []);
});

test('explained drift only produces exit code 0 and no drafts', () => {
  const audit = fixtureAudit();
  audit.failed = [
    'functions.legacyFn',
    'functions.lazyFn',
    'functions.statusFn',
  ];
  audit.moduleIds = { 'functions.foo': 'WAWebFoo' };
  const report = classify(audit, fixtureModel());
  assert.equal(report.exitCode, 0);
  assert.equal(report.summary.blocking, 0);
  assert.equal(report.summary.remaps, 0);
  const plan = buildPlan(report, fixtureModel());
  assert.equal(plan.prDraft, null);
  assert.equal(plan.issueDrafts.length, 0);
});

test('generated live probe is read-only and embeds known module ids only', () => {
  const script = buildProbeScript(fixtureModel());
  assert.match(script, /window\.WPP\.whatsapp/);
  assert.match(script, /WAWebOld/);
  assert.match(script, /'contants'/);
  assert.doesNotMatch(script, /fallback_/);
  assert.doesNotMatch(script, /\.send\(|\.delete\(|ensureLazyModule\(/);
});

test('applies known module id updates by AST position with dry-run support', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autoheal-test-'));
  const file = path.join(tmp, 'src', 'loader', 'knownModuleIds.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const original = [
    'export const KNOWN_MODULE_IDS: { readonly [exportName: string]: string } = {',
    "  moved: 'WAWebOld',",
    "  stable: 'WAWebStable',",
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(file, original, 'utf8');

  const updates = [
    { name: 'moved', from: 'WAWebOld', to: 'WAWebNew' },
    { name: 'stable', from: 'WrongOld', to: 'WAWebShouldNotApply' },
    { name: 'missing', from: 'A', to: 'B' },
    { name: 'moved', from: 'WAWebOld', to: 'WAWebDuplicate' },
  ];

  const dry = applyKnownModuleIdUpdates(tmp, updates, { dryRun: true });
  assert.equal(dry.changed, false);
  assert.equal(dry.refused, true);
  assert.equal(dry.applied.length, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), original);

  const partial = applyKnownModuleIdUpdates(tmp, updates, { dryRun: false });
  assert.equal(partial.changed, false);
  assert.equal(partial.refused, true);
  assert.deepEqual(partial.applied, [
    { name: 'moved', from: 'WAWebOld', to: 'WAWebNew' },
  ]);
  assert.equal(partial.skipped.length, 3);
  assert.equal(fs.readFileSync(file, 'utf8'), original);

  const applied = applyKnownModuleIdUpdates(tmp, [updates[0]], {
    dryRun: false,
  });
  assert.equal(applied.changed, true);
  assert.equal(applied.refused, false);
  assert.deepEqual(applied.applied, [
    { name: 'moved', from: 'WAWebOld', to: 'WAWebNew' },
  ]);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /moved: 'WAWebNew'/);
  assert.match(text, /stable: 'WAWebStable'/);
  assert.doesNotMatch(text, /WAWebShouldNotApply/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('rejects unsafe target ids in apply step', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autoheal-test-'));
  const file = path.join(tmp, 'src', 'loader', 'knownModuleIds.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    "export const KNOWN_MODULE_IDS = {\n  moved: 'WAWebOld',\n};\n",
    'utf8'
  );
  const result = applyKnownModuleIdUpdates(
    tmp,
    [{ name: 'moved', from: 'WAWebOld', to: "WAWebX'; alert(1); //" }],
    { dryRun: false }
  );
  assert.equal(result.applied.length, 0);
  assert.equal(result.refused, true);
  assert.equal(result.skipped[0].reason, 'unsafe_target_id');
  assert.match(fs.readFileSync(file, 'utf8'), /moved: 'WAWebOld'/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('CLI helpers enforce plan validation and exit codes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autoheal-cli-'));
  const worktree = path.join(tmp, 'wa-js');
  const file = path.join(worktree, 'src', 'loader', 'knownModuleIds.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const original =
    "export const KNOWN_MODULE_IDS = {\n  moved: 'WAWebOld',\n};\n";
  fs.writeFileSync(file, original, 'utf8');

  const plan = buildPlan(
    classify(fixtureAudit(), fixtureModel()),
    fixtureModel()
  );
  const validPlan = path.join(tmp, 'valid-plan.json');
  fs.writeFileSync(validPlan, JSON.stringify(plan), 'utf8');
  const invalidPlan = path.join(tmp, 'invalid-plan.json');
  const widened = structuredClone(plan);
  widened.safeFixes.knownModuleIds[0].to = "WAWebNew'; process.exit(1); //";
  fs.writeFileSync(invalidPlan, JSON.stringify(widened), 'utf8');

  const node = (script, args) =>
    spawnSync(process.execPath, [path.join(__dirname, script), ...args], {
      encoding: 'utf8',
    });

  const validated = node('validate-plan.cjs', ['--plan', validPlan]);
  assert.equal(validated.status, 0);
  assert.match(validated.stdout, /Valid auto-heal plan/);
  const rejected = node('validate-plan.cjs', ['--plan', invalidPlan]);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /Invalid auto-heal plan/);

  const dry = node('apply-safe.cjs', [
    '--plan',
    validPlan,
    '--worktree',
    worktree,
    '--dry-run',
  ]);
  assert.equal(dry.status, 1);
  assert.equal(JSON.parse(dry.stdout).refused, false);
  assert.equal(fs.readFileSync(file, 'utf8'), original);

  const invalidApply = node('apply-safe.cjs', [
    '--plan',
    invalidPlan,
    '--worktree',
    worktree,
    '--apply',
  ]);
  assert.equal(invalidApply.status, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), original);

  const applied = node('apply-safe.cjs', [
    '--plan',
    validPlan,
    '--worktree',
    worktree,
    '--apply',
  ]);
  assert.equal(applied.status, 0);
  assert.equal(JSON.parse(applied.stdout).changed, true);
  assert.match(fs.readFileSync(file, 'utf8'), /moved: 'WAWebNew'/);

  const conflicting = node('apply-safe.cjs', [
    '--plan',
    validPlan,
    '--worktree',
    worktree,
    '--apply',
  ]);
  assert.equal(conflicting.status, 2);
  const conflictResult = JSON.parse(conflicting.stdout);
  assert.equal(conflictResult.changed, false);
  assert.equal(conflictResult.refused, true);
  assert.match(fs.readFileSync(file, 'utf8'), /moved: 'WAWebNew'/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('churn classifier recognizes lazy, signature and loader commits', () => {
  assert.equal(
    classifyCommit('fix(x): whatever', ['src/loader/lazyModules.ts'], ''),
    'lazy-bundle'
  );
  assert.equal(
    classifyCommit(
      'fix(x): y',
      ['src/chat/functions/foo.ts'],
      '+await ensureLazyModule("WAWebFoo");'
    ),
    'lazy-bundle'
  );
  assert.equal(
    classifyCommit(
      'fix(chat): pass options object to markUnread on WhatsApp >= 2.3000.1051327739',
      ['src/chat/functions/markUnread.ts'],
      ''
    ),
    'signature-or-version-gate'
  );
  assert.equal(
    classifyCommit('fix(loader): retry', ['src/loader/index.ts'], ''),
    'loader-runtime'
  );
  assert.equal(
    classifyCommit(
      'fix(chat): await clear action promise',
      ['src/chat/functions/clear.ts'],
      ''
    ),
    'wrapper-logic'
  );
});

test('validates plans before the write job consumes them', () => {
  const report = classify(fixtureAudit(), fixtureModel());
  const plan = buildPlan(report, fixtureModel());
  assert.deepEqual(validatePlan(plan), { ok: true, errors: [] });

  const widened = structuredClone(plan);
  widened.safeFixes.lazyMetadata = [{ moduleId: 'WAWebLazy' }];
  widened.safeFixes.knownModuleIds[0].to = "WAWebNew'; process.exit(1); //";
  widened.prDraft.files = ['src/loader/knownModuleIds.ts', 'src/index.ts'];
  const invalid = validatePlan(widened);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.includes('knownModuleIds[0].invalid_to'));
  assert.ok(invalid.errors.includes('lazy_metadata_not_writable'));
  assert.ok(invalid.errors.includes('invalid_pr_files'));

  const wrongBranch = structuredClone(plan);
  wrongBranch.prDraft.branch = 'main';
  assert.ok(validatePlan(wrongBranch).errors.includes('invalid_pr_branch'));
});

test('workflow template separates read-only probe from validated write job', () => {
  const template = fs.readFileSync(
    path.join(__dirname, 'autoheal-workflow.template.yml'),
    'utf8'
  );
  const probeStart = template.indexOf('\n  probe:\n');
  const publishStart = template.indexOf('\n  publish:\n');
  assert.ok(probeStart >= 0 && publishStart > probeStart);
  const probe = template.slice(probeStart, publishStart);
  const publish = template.slice(publishStart);
  for (const job of [probe, publish]) {
    assert.match(job, /ref: \$\{\{ github\.sha \}\}/);
    assert.doesNotMatch(job, /ref: main/);
  }

  assert.match(probe, /runs-on: \[self-hosted, wa-live-readonly\]/);
  assert.match(probe, /permissions:\n\s+contents: read/);
  assert.match(probe, /actions\/upload-artifact@/);
  assert.doesNotMatch(
    probe,
    /AUTOHEAL_APP_TOKEN|contents: write|pull-requests: write|issues: write|token:/
  );

  assert.match(publish, /needs: probe/);
  assert.match(publish, /runs-on: ubuntu-latest/);
  assert.match(publish, /actions\/download-artifact@/);
  assert.match(
    publish,
    /validate-plan\.cjs --plan tools\/autoheal\/reports\/latest-plan\.json/
  );
  assert.doesNotMatch(publish, /wa-live-readonly/);
  assert.match(publish, /npm run test:autoheal/);
  assert.match(publish, /tests\/loader-known-module-id\.unit\.spec\.ts/);
  assert.doesNotMatch(publish, /playwright test --project tests/);
  assert.ok(
    publish.indexOf('Validate auto-heal plan') <
      publish.indexOf('AUTOHEAL_APP_TOKEN')
  );
});

test('DevTools page selection requires the exact HTTPS WhatsApp Web origin', () => {
  const wrongPages = [
    { type: 'page', url: 'https://web.whatsapp.com.evil.test/' },
    { type: 'page', url: 'https://evil.test/web.whatsapp.com/' },
    { type: 'page', url: 'http://web.whatsapp.com/' },
    { type: 'page', url: 'https://web.whatsapp.com:8443/' },
    { type: 'page', url: 'not a url' },
  ];
  const serviceWorker = {
    type: 'service_worker',
    url: 'https://web.whatsapp.com/',
  };
  const realPage = { type: 'page', url: 'https://web.whatsapp.com/send' };

  assert.equal(isWhatsAppWebUrl(realPage.url), true);
  for (const target of wrongPages) {
    assert.equal(isWhatsAppWebUrl(target.url), false);
  }
  assert.equal(selectWhatsAppPage(wrongPages).page, null);
  assert.equal(selectWhatsAppPage([...wrongPages, serviceWorker]).page, null);
  const selected = selectWhatsAppPage([...wrongPages, serviceWorker, realPage]);
  assert.equal(selected.page, realPage);
  assert.equal(selected.pages.length, wrongPages.length + 1);
});

test('DevTools diagnostics omit endpoint and unrelated page URLs', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => [{ type: 'page', url: 'https://example.test/private' }],
  }));
  const options = { cdpUrl: 'https://example.test/devtools' };
  await assert.rejects(evalInCdp('', options), {
    message: 'No web.whatsapp.com page target (1 page targets checked)',
  });

  fetch.mock.mockImplementation(async () => {
    throw new Error('connection failed at https://example.test/devtools');
  });
  await assert.rejects(evalInCdp('', options), {
    message: 'Cannot reach Chrome DevTools',
  });
});
