'use strict';

/**
 * Classify a read-only live compatibility audit against the repository's
 * compatibility metadata.
 *
 * Expected classes do not block:
 *   - LAZY_BUNDLE: binding resolves on demand after ensureLazyModule()
 *   - IGNORED_LEGACY: binding is in the CI and/or runtime ignore list
 *   - OPTIONAL_FALLBACK: binding belongs to a conditional backend (text status)
 *
 * Actionable classes:
 *   - REMAPPED_MODULE: live probe resolved the binding under a different real
 *     module id than KNOWN_MODULE_IDS records (deterministic, safe to refresh)
 *   - NATIVE_MODULE_AVAILABLE: a fallback_ binding now has a real native module
 *     (informational, needs review before changing older-version behavior)
 *   - UNEXPLAINED / KNOWN_MODULE_MISSING / EXPORT_NOT_FOUND_IN_MODULE /
 *     MODULE_NOT_EVALUATED / LAZY_EXPORT_MISMATCH / THREW: needs investigation
 */

const crypto = require('crypto');

const EXPECTED_CLASSES = new Set([
  'LAZY_BUNDLE',
  'IGNORED_LEGACY',
  'OPTIONAL_FALLBACK',
]);

const UNEXPLAINED_CLASSES = new Set([
  'UNEXPLAINED',
  'KNOWN_MODULE_MISSING',
  'EXPORT_NOT_FOUND_IN_MODULE',
  'MODULE_NOT_EVALUATED',
  'LAZY_EXPORT_MISMATCH',
]);

function shortName(binding) {
  return binding.split('.').pop();
}

function buildSets(model) {
  const ciIgnore = new Map();
  for (const item of model.ciIgnore || []) {
    ciIgnore.set(item.name, item.reason || null);
  }
  const runtimeIgnore = new Map();
  for (const item of model.runtimeIgnore || []) {
    runtimeIgnore.set(item.name, item.reason || null);
  }
  return {
    known: model.known || {},
    lazy: model.lazy || {},
    ciIgnore,
    runtimeIgnore,
    optional: new Set(model.optionalBindings || []),
  };
}

function lazyEvidence(moduleId, audit, lazyEntry) {
  const presence = audit.modulePresence && audit.modulePresence[moduleId];
  return {
    moduleId,
    recordedComponents: lazyEntry.components,
    recordedResources: lazyEntry.resources,
    hasPattern: !!lazyEntry.pattern,
    livePresence: presence || null,
    reason: lazyEntry.reason || null,
  };
}

function classifyLazyMetadata(model, audit) {
  if (!Array.isArray(audit.componentMap) || audit.componentMap.length === 0) {
    return { checked: false, entries: [] };
  }
  const componentSet = new Set(audit.componentMap);
  const entries = [];
  for (const [moduleId, entry] of Object.entries(model.lazy || {})) {
    const present = entry.components.filter((c) => componentSet.has(c));
    const missing = entry.components.filter((c) => !componentSet.has(c));
    let patternMatches = [];
    if (entry.pattern) {
      try {
        const flags = (entry.pattern.flags || '').replace(/g/g, '');
        const re = new RegExp(entry.pattern.source, flags);
        patternMatches = audit.componentMap
          .filter((c) => re.test(c))
          .slice(0, 12);
      } catch (_) {
        patternMatches = [];
      }
    }
    const stale = entry.components.length > 0 && present.length === 0;
    if (missing.length > 0 || stale) {
      entries.push({
        moduleId,
        presentComponents: present,
        missingComponents: missing,
        patternMatches,
        stale,
        allRecordedMissing: stale,
      });
    }
  }
  return { checked: true, entries };
}

function classify(audit, model) {
  if (!audit || typeof audit !== 'object') {
    throw new Error('audit must be an object');
  }
  const sets = buildSets(model);
  const classifications = [];
  const failed = Array.isArray(audit.failed) ? audit.failed : [];
  const threw = Array.isArray(audit.threw) ? audit.threw : [];
  const moduleIds = audit.moduleIds || {};

  // Resolved bindings: check known module id drift.
  //
  // _moduleIdMap is a WeakMap keyed by the exported value, so a function
  // re-exported by several modules maps to whichever binding touched it last
  // (live example: websocket.smax alternates between WASmaxJsx and WAWap even
  // though WAWap does not export smax). Only treat a different id as a remap
  // when the recorded module is visibly absent from the live module map;
  // otherwise record it as ambiguous and never auto-edit.
  const remaps = [];
  for (const [binding, actual] of Object.entries(moduleIds)) {
    const short = shortName(binding);
    const expected = sets.known[short];
    if (!expected || expected === actual) continue;
    if (String(actual).startsWith('fallback_')) continue;
    if (String(expected).startsWith('fallback_')) {
      classifications.push({
        binding,
        class: 'NATIVE_MODULE_AVAILABLE',
        expectedModuleId: expected,
        actualModuleId: actual,
        autoFixable: false,
        note: 'KNOWN_MODULE_IDS records a WA-JS fallback id; live WhatsApp now resolves a real module. Review old-version behavior before changing.',
      });
      continue;
    }
    const expectedPresence =
      audit.modulePresence && audit.modulePresence[expected];
    const actualPresence = audit.modulePresence && audit.modulePresence[actual];
    const expectedAbsent = !!(
      expectedPresence && expectedPresence.present === false
    );
    const actualConfirmed = !!(
      actualPresence && actualPresence.present === true
    );
    if (!expectedAbsent || !actualConfirmed) {
      classifications.push({
        binding,
        class: 'MODULE_ID_AMBIGUOUS',
        expectedModuleId: expected,
        actualModuleId: actual,
        autoFixable: false,
        livePresence: {
          expected: expectedPresence || null,
          actual: actualPresence || null,
        },
        note: 'Resolved value maps to a different module id, but the probe did not confirm the recorded module is absent and the new module is present. Shared export references make _moduleIdMap order-dependent; no auto-fix.',
      });
      continue;
    }
    remaps.push({ name: short, binding, from: expected, to: actual });
    classifications.push({
      binding,
      class: 'REMAPPED_MODULE',
      expectedModuleId: expected,
      actualModuleId: actual,
      autoFixable: true,
      note: 'Recorded module is absent and live probe resolved the binding under another real module id. Deterministic KNOWN_MODULE_IDS refresh.',
    });
  }

  // Unresolved bindings.
  for (const binding of failed) {
    const short = shortName(binding);
    const expected = sets.known[short];
    const inRuntime = sets.runtimeIgnore.has(short);
    const inCi = sets.ciIgnore.has(binding) || sets.ciIgnore.has(short);
    const runtimeReason = inRuntime ? sets.runtimeIgnore.get(short) : null;
    const ciReason = inCi
      ? (sets.ciIgnore.get(binding) ?? sets.ciIgnore.get(short) ?? null)
      : null;
    const lists = [inCi ? 'ci' : null, inRuntime ? 'runtime' : null].filter(
      Boolean
    );
    if (sets.optional.has(binding)) {
      classifications.push({
        binding,
        class: 'OPTIONAL_FALLBACK',
        autoFixable: false,
        note: 'Conditional backend binding; see inspectTextStatusCompatibility optionalBindings.',
      });
      continue;
    }

    if (expected && sets.lazy[expected]) {
      const lazyEntry = sets.lazy[expected];
      const presence = audit.modulePresence && audit.modulePresence[expected];
      const loadedButUnresolved = !!(presence && presence.finished);
      classifications.push({
        binding,
        class: loadedButUnresolved ? 'LAZY_EXPORT_MISMATCH' : 'LAZY_BUNDLE',
        expectedModuleId: expected,
        autoFixable: false,
        lazy: lazyEvidence(expected, audit, lazyEntry),
        note: loadedButUnresolved
          ? 'Lazy module is evaluated but the binding still does not resolve; export condition or wrapper needs review.'
          : 'Module maps to a known lazy bundle; wrappers must call ensureLazyModule() before reading it.',
      });
      continue;
    }

    if (expected) {
      const presence = audit.modulePresence && audit.modulePresence[expected];
      let cls = 'KNOWN_MODULE_MISSING';
      let note = `Known module ${expected} is absent from the live module map.`;
      if (presence && presence.present && presence.finished) {
        cls = 'EXPORT_NOT_FOUND_IN_MODULE';
        note = `Known module ${expected} is evaluated but does not expose the expected binding condition.`;
      } else if (presence && presence.present && !presence.finished) {
        cls = 'MODULE_NOT_EVALUATED';
        note = `Known module ${expected} is present but not evaluated on this page state.`;
      }
      classifications.push({
        binding,
        class: cls,
        expectedModuleId: expected,
        autoFixable: false,
        livePresence: presence || null,
        note,
      });
      continue;
    }
    if (lists.length > 0) {
      classifications.push({
        binding,
        class: 'IGNORED_LEGACY',
        autoFixable: false,
        lists,
        ciReason,
        runtimeReason,
        note:
          lists.length === 1
            ? `Only listed in ${lists[0]} ignore list (lists are not synchronized).`
            : 'Listed in both CI and runtime ignore lists.',
      });
      continue;
    }

    classifications.push({
      binding,
      class: 'UNEXPLAINED',
      autoFixable: false,
      note: 'Unresolved, not lazy, not optional, not ignored. Investigate.',
    });
  }

  for (const item of threw) {
    classifications.push({
      binding: String(item).split(':')[0],
      class: 'THREW',
      autoFixable: false,
      detail: String(item),
      note: 'Accessing the binding threw.',
    });
  }

  const unexplained = classifications.filter((c) =>
    UNEXPLAINED_CLASSES.has(c.class)
  );
  const threwList = classifications.filter((c) => c.class === 'THREW');
  const blocking = [...unexplained, ...threwList];

  const counts = {};
  for (const c of classifications) {
    counts[c.class] = (counts[c.class] || 0) + 1;
  }

  const lazyMetadata = classifyLazyMetadata(model, audit);
  const fingerprint = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        wa: audit.wa || null,
        remaps: remaps.map((r) => `${r.name}:${r.from}->${r.to}`).sort(),
        blocking: blocking.map((b) => `${b.binding}:${b.class}`).sort(),
      })
    )
    .digest('hex')
    .slice(0, 12);

  const exitCode = blocking.length > 0 ? 2 : remaps.length > 0 ? 1 : 0;

  return {
    generatedAt: new Date().toISOString(),
    versions: { wa: audit.wa || null, wpp: audit.wpp || null },
    summary: {
      total: audit.total || 0,
      resolved: audit.resolved || 0,
      failed: failed.length,
      threw: threw.length,
      expected: classifications.filter((c) => EXPECTED_CLASSES.has(c.class))
        .length,
      remaps: remaps.length,
      blocking: blocking.length,
      lazyMetadataStale: lazyMetadata.entries.filter((e) => e.stale).length,
      lazyMetadataPartial: lazyMetadata.entries.filter(
        (e) => !e.stale && e.missingComponents.length > 0
      ).length,
    },
    counts,
    remaps,
    blocking,
    lazyMetadata,
    classifications,
    fingerprint,
    exitCode,
  };
}

module.exports = {
  classify,
  EXPECTED_CLASSES,
  UNEXPLAINED_CLASSES,
  shortName,
  classifyLazyMetadata,
};
