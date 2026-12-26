'use strict';

/**
 * Build the read-only browser probe evaluated in the WhatsApp Web page.
 *
 * Safety: the probe only enumerates exported binding names and reads module
 * metadata/version strings. It never calls a WPP feature function, never sends
 * messages, and never reads chats/contacts/session data.
 */

function buildProbeScript(model) {
  const knownIds = [
    ...new Set([
      ...Object.values(model.known || {}),
      ...Object.keys(model.lazy || {}),
    ]),
  ]
    .filter((id) => typeof id === 'string' && !id.startsWith('fallback_'))
    .sort();

  return `(() => {
  const knownIds = ${JSON.stringify(knownIds)};
  const out = {
    wa: null,
    wpp: null,
    total: 0,
    resolved: 0,
    failed: [],
    threw: [],
    moduleIds: {},
    modulePresence: {},
    componentMap: [],
    modulesMapCount: 0,
    probeErrors: []
  };
  try { out.wa = (window.Debug && window.Debug.VERSION) || null; } catch (e) { out.probeErrors.push('wa:' + String(e && e.message || e)); }
  try { out.wpp = (window.WPP && window.WPP.version) || null; } catch (e) { out.probeErrors.push('wpp:' + String(e && e.message || e)); }
  try {
    const dbg = window.require('__debug');
    const map = (dbg && dbg.modulesMap) || {};
    out.modulesMapCount = Object.keys(map).length;
    for (const id of knownIds) {
      const entry = map[id];
      out.modulePresence[id] = { present: !!entry, finished: !!(entry && entry.factoryFinished) };
    }
  } catch (e) { out.probeErrors.push('debug:' + String(e && e.message || e)); }
  try {
    const mod = window.require('Bootloader');
    const bl = typeof (mod && mod.loadModules) === 'function' ? mod : mod && mod.default;
    const cm = bl && bl.__debug && bl.__debug.componentMap;
    if (cm && typeof cm.keys === 'function') out.componentMap = [...cm.keys()];
  } catch (e) { out.probeErrors.push('bootloader:' + String(e && e.message || e)); }
  const dirs = ['functions', 'models', 'collections', 'stores', 'misc', 'enums', 'contants', 'multidevice', 'websocket'];
  const root = window.WPP && window.WPP.whatsapp;
  if (!root) { out.probeErrors.push('no WPP.whatsapp'); return JSON.stringify(out); }
  let idMap = null;
  try { idMap = root._moduleIdMap || null; } catch (e) {}
  for (const dir of ['', ...dirs]) {
    let sub;
    try { sub = dir ? root[dir] : root; } catch (e) { out.probeErrors.push('dir:' + dir + ':' + String(e && e.message || e)); continue; }
    if (!sub) continue;
    let keys = [];
    try { keys = Object.keys(sub); } catch (e) { out.probeErrors.push('keys:' + dir + ':' + String(e && e.message || e)); continue; }
    for (const name of keys) {
      if (name === '_moduleIdMap') continue;
      const resultName = dir ? dir + '.' + name : name;
      out.total++;
      try {
        const value = sub[name];
        if (value === undefined || value === null) {
          out.failed.push(resultName);
        } else {
          out.resolved++;
          try {
            const id = idMap && idMap.get(value);
            if (id) out.moduleIds[resultName] = id;
          } catch (e) {}
        }
      } catch (e) {
        out.threw.push(resultName + ': ' + (e && e.message ? e.message : String(e)));
      }
    }
  }
  return JSON.stringify(out);
})()
`;
}

module.exports = { buildProbeScript };
