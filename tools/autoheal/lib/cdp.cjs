'use strict';

/**
 * Minimal read-only Chrome DevTools Protocol helper (Node 24 built-in fetch
 * and WebSocket). It finds the WhatsApp Web page target and evaluates one
 * expression in it. No other CDP methods are exposed or called.
 */

const DEFAULT_CDP_URL = 'http://127.0.0.1:9222';
const WHATSAPP_WEB_ORIGIN = 'https://web.whatsapp.com';

function isWhatsAppWebUrl(value) {
  try {
    return new URL(String(value || '')).origin === WHATSAPP_WEB_ORIGIN;
  } catch (_) {
    return false;
  }
}

function selectWhatsAppPage(targets) {
  const pages = (Array.isArray(targets) ? targets : []).filter(
    (target) => target && target.type === 'page'
  );
  return {
    page: pages.find((target) => isWhatsAppWebUrl(target.url)) || null,
    pages,
  };
}

function normalizeCdpUrl(value) {
  return String(
    value || process.env.AUTOHEAL_CDP_URL || DEFAULT_CDP_URL
  ).replace(/\/+$/, '');
}

function openSocket(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch (_) {
        // ignore close failure after timeout
      }
      reject(new Error('CDP websocket open timed out'));
    }, timeoutMs);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('CDP websocket connection failed'));
    };
  });
}

async function evalInCdp(script, options = {}) {
  const cdpUrl = normalizeCdpUrl(options.cdpUrl);
  const timeoutMs = options.timeoutMs || 30000;
  let targets;
  try {
    const response = await fetch(`${cdpUrl}/json`);
    if (!response.ok) {
      throw new Error(`GET /json returned ${response.status}`);
    }
    targets = await response.json();
  } catch (error) {
    throw new Error(
      `Cannot reach Chrome DevTools at ${cdpUrl}: ${
        error && error.message ? error.message : String(error)
      }`
    );
  }
  const { page, pages } = selectWhatsAppPage(targets);
  if (!page) {
    throw new Error(
      `No web.whatsapp.com page target at ${cdpUrl} (pages: ${pages
        .map((target) => target.url || '?')
        .join(', ')})`
    );
  }
  if (typeof WebSocket === 'undefined') {
    throw new Error('Built-in WebSocket is required (Node 24 or newer)');
  }

  const ws = await openSocket(page.webSocketDebuggerUrl, timeoutMs);
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch (_) {
      return;
    }
    if (message && message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  try {
    const reply = await send('Runtime.evaluate', {
      expression: script,
      awaitPromise: true,
      returnByValue: true,
    });
    if (reply.error) {
      throw new Error(
        `CDP Runtime.evaluate failed: ${reply.error.message || JSON.stringify(reply.error)}`
      );
    }
    const result = reply.result;
    if (result && result.exceptionDetails) {
      throw new Error(
        `CDP evaluation exception: ${
          result.exceptionDetails.text ||
          (result.exceptionDetails.exception &&
            result.exceptionDetails.exception.description) ||
          'unknown'
        }`
      );
    }
    const value = result && result.result && result.result.value;
    if (typeof value !== 'string') {
      throw new Error('CDP evaluation did not return a JSON string');
    }
    return JSON.parse(value);
  } finally {
    try {
      ws.close();
    } catch (_) {
      // ignore close failure
    }
  }
}

module.exports = {
  DEFAULT_CDP_URL,
  WHATSAPP_WEB_ORIGIN,
  normalizeCdpUrl,
  isWhatsAppWebUrl,
  selectWhatsAppPage,
  evalInCdp,
};
