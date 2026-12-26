'use strict';

/**
 * Apply KNOWN_MODULE_IDS metadata refreshes to a wa-js worktree.
 *
 * This is the only auto-fix class implemented for writes in the first slice:
 * it edits string literal values in src/loader/knownModuleIds.ts using exact
 * TypeScript AST positions. Unknown keys, conflicting current values, and
 * suspicious module ids are skipped instead of guessed.
 */

const fs = require('fs');
const path = require('path');
const { loadTypeScript } = require('./model.cjs');

const TARGET_REL = 'src/loader/knownModuleIds.ts';
const SAFE_ID = /^[A-Za-z0-9_$.-]+$/;

function applyKnownModuleIdUpdates(worktree, updates, options = {}) {
  const dryRun = !!options.dryRun;
  const filePath = path.join(worktree, TARGET_REL);
  if (!fs.existsSync(filePath)) {
    throw new Error(`knownModuleIds.ts not found under ${worktree}`);
  }

  const ts = loadTypeScript(worktree);
  const source = fs.readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(
    TARGET_REL,
    source,
    ts.ScriptTarget.Latest,
    true
  );

  let knownObject = null;
  const visit = (node) => {
    if (
      !knownObject &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'KNOWN_MODULE_IDS' &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      knownObject = node.initializer;
    }
    if (!knownObject) ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!knownObject) {
    throw new Error('KNOWN_MODULE_IDS object literal not found');
  }

  const props = new Map();
  for (const p of knownObject.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    if (!ts.isStringLiteral(p.initializer)) continue;
    const name = p.name.getText(sf).replace(/^['"]|['"]$/g, '');
    props.set(name, p.initializer);
  }

  const applied = [];
  const skipped = [];
  const replacements = [];
  const seen = new Set();

  for (const u of updates) {
    const name = u && u.name;
    if (!name || seen.has(name)) {
      skipped.push({ name: name || null, reason: 'duplicate_or_missing_name' });
      continue;
    }
    seen.add(name);
    const node = props.get(name);
    if (!node) {
      skipped.push({ name, reason: 'key_not_found' });
      continue;
    }
    const current = node.text;
    if (current !== u.from) {
      skipped.push({
        name,
        reason: 'current_value_mismatch',
        expectedFrom: u.from,
        actualCurrent: current,
      });
      continue;
    }
    if (
      typeof u.to !== 'string' ||
      !SAFE_ID.test(u.to) ||
      u.to.startsWith('fallback_')
    ) {
      skipped.push({ name, reason: 'unsafe_target_id', target: u.to });
      continue;
    }
    replacements.push({
      start: node.getStart(sf),
      end: node.getEnd(),
      text: `'${u.to.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`,
    });
    applied.push({ name, from: current, to: u.to });
  }

  let output = source;
  replacements.sort((a, b) => b.start - a.start);
  for (const r of replacements) {
    output = output.slice(0, r.start) + r.text + output.slice(r.end);
  }

  // Refuse the whole plan if any requested update is skipped. Writing only
  // the valid subset would leave partially refreshed metadata behind even
  // though the caller rejects the plan with exit code 2.
  const refused = skipped.length > 0;
  if (!dryRun && applied.length > 0 && !refused) {
    fs.writeFileSync(filePath, output, 'utf8');
  }

  return {
    file: TARGET_REL,
    dryRun,
    changed: applied.length > 0 && !dryRun && !refused,
    applied,
    skipped,
    refused,
  };
}

module.exports = { applyKnownModuleIdUpdates, TARGET_REL };
