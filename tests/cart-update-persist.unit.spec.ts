/*!
 * Copyright 2026 WPPConnect Team
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import * as path from 'path';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

class WPPError extends Error {
  constructor(
    public code: string,
    message: string,
    extra: Record<string, any> = {}
  ) {
    super(message);
    Object.assign(this, extra);
  }
}

function loadFunction(file: string, dependencies: Record<string, any>) {
  const exports: any = {};
  runInNewContext(
    transpileModule(readFileSync(path.join(__dirname, '..', file), 'utf8'), {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2017,
      },
    }).outputText,
    {
      exports,
      require(id: string) {
        if (id in dependencies) return dependencies[id];
        throw new Error(`Unexpected dependency ${id}`);
      },
    }
  );
  return exports;
}

function createDeferred(observeRejection: boolean) {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  if (observeRejection) promise.catch(() => undefined);
  return { promise, resolve, reject };
}

async function microtasks(count = 20) {
  for (let i = 0; i < count; i++) await Promise.resolve();
}

function clearHarness(updateCart: () => Promise<void>) {
  const changes: string[] = [];
  const cart = {
    cartItemCollection: { length: 1, reset: () => changes.push('reset') },
    set: () => changes.push('set'),
    trigger: () => changes.push('trigger'),
  };
  const api = loadFunction('src/cart/functions/clear.ts', {
    '../../util': { WPPError },
    '../../whatsapp': { CartStore: { findCart: () => cart } },
    '../../whatsapp/cartActions': { ensureCartActions: async () => undefined },
    '../../whatsapp/functions': { updateCart },
  });
  return { api, changes };
}

interface SubmitHooks {
  send?: (message: any) => Promise<string | void>;
  clear?: () => Promise<void>;
}

function submitHarness(
  calls: string[],
  updateCart: () => Promise<void>,
  hooks: SubmitHooks = {}
) {
  const cart = {
    cartItemCollection: { length: 1, toArray: () => [] },
    itemCount: 1,
    message: '',
    set: () => undefined,
    trigger: () => undefined,
  };
  return loadFunction('src/cart/functions/submit.ts', {
    '../../assert': {
      assertFindChat: async () => ({ id: '1@c.us', name: 'Chat' }),
    },
    '../../chat': {
      getMessageById: async () => ({ id: 'MSG' }),
      prepareRawMessage: async (_chat: any, options: any) => ({
        id: 'MSG',
        orderId: options.orderId,
      }),
    },
    '../../conn': { getMyUserId: () => 'me@c.us' },
    '../../util': { createWid: (id: string) => id, WPPError },
    '../../whatsapp': { CartStore: { findCart: () => cart } },
    '../../whatsapp/cartActions': { ensureCartActions: async () => undefined },
    '../../whatsapp/enums': { SendMsgResult: { OK: 'OK' } },
    '../../whatsapp/functions': {
      addAndSendMsgToChat: async (_chat: any, message: any) => {
        calls.push('send');
        return [
          Promise.resolve({ id: 'MSG' }),
          (async () => ({
            messageSendResult: (await hooks.send?.(message)) ?? 'OK',
          }))(),
        ];
      },
      createOrder: async () => ({
        id: 'ORDER',
        token: 'TOKEN',
        price: { total: '100', currency: 'USD' },
      }),
      updateCart,
    },
    './': {
      clear: async () => {
        calls.push('clear');
        if (hooks.clear) await hooks.clear();
        else cart.cartItemCollection.length = 0;
      },
      getThumbFromCart: async () => undefined,
    },
  });
}

test('clear waits for the cart update to persist before resolving', async () => {
  const events: string[] = [];
  const db = createDeferred(false);
  const { api, changes } = clearHarness(() => {
    events.push('db-start');
    return db.promise.then(() => {
      events.push('db-done');
    });
  });

  let resolved = false;
  const pending = api.clear('1@c.us').then(() => {
    resolved = true;
  });
  await microtasks();
  expect(events).toEqual(['db-start']);
  expect(changes).toEqual(['reset', 'set', 'trigger']);
  expect(resolved).toBe(false);

  db.resolve();
  await pending;
  expect(resolved).toBe(true);
  expect(events).toEqual(['db-start', 'db-done']);
});

test('clear rejects when the cart update fails', async () => {
  const db = createDeferred(true);
  const { api } = clearHarness(() => db.promise);

  const outcome = api.clear('1@c.us').then(
    () => null,
    (error: Error) => error
  );
  await microtasks();
  db.reject(new Error('update failed'));
  const error = await outcome;
  expect(error?.message).toBe('update failed');
});

test('submit waits for the cart update before clearing the cart', async () => {
  const calls: string[] = [];
  const db = createDeferred(false);
  const api = submitHarness(calls, () => {
    calls.push('db-start');
    return db.promise.then(() => {
      calls.push('db-done');
    });
  });

  const pending = api.submit('1@c.us', 'order note');
  await expect.poll(() => calls).toEqual(['send', 'db-start']);

  db.resolve();
  await pending;
  expect(calls).toEqual(['send', 'db-start', 'db-done', 'clear']);
});

test('submit reports the sent order id when cart persistence fails after sending', async () => {
  const calls: string[] = [];
  const sentOrderIds: string[] = [];
  const db = createDeferred(true);
  const api = submitHarness(
    calls,
    () => {
      calls.push('db-start');
      return db.promise;
    },
    {
      send: async (message) => {
        sentOrderIds.push(message.orderId);
      },
    }
  );

  const outcome = api.submit('1@c.us', 'order note').then(
    () => null,
    (error: any) => error
  );
  await expect.poll(() => calls).toEqual(['send', 'db-start']);
  expect(sentOrderIds).toEqual(['ORDER']);

  const failure = new Error('update failed');
  db.reject(failure);
  const error = await outcome;
  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe('cart_update_failed_after_send');
  expect(error.message).toBe(
    'Order request was sent, but the cart update failed'
  );
  expect(error.sent).toBe(true);
  expect(error.orderId).toBe('ORDER');
  expect(error.messageId).toBe('MSG');
  expect(error.cause).toBe(failure);
  expect(calls).toEqual(['send', 'db-start', 'clear']);

  const retry = await api.submit('1@c.us', 'order note').then(
    () => null,
    (error: any) => error
  );
  expect(retry.code).toBe('cart_not_have_products');
  expect(sentOrderIds).toEqual(['ORDER']);
});

test('submit reports the sent order id when clearing fails after the cart update', async () => {
  const calls: string[] = [];
  const sentOrderIds: string[] = [];
  const clearFailure = new Error('clear failed');
  const api = submitHarness(
    calls,
    async () => {
      calls.push('db-done');
    },
    {
      send: async (message) => {
        calls.push('sent');
        sentOrderIds.push(message.orderId);
      },
      clear: async () => {
        throw clearFailure;
      },
    }
  );

  const error = await api.submit('1@c.us', 'order note').then(
    () => null,
    (error: any) => error
  );
  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe('cart_update_failed_after_send');
  expect(error.sent).toBe(true);
  expect(error.orderId).toBe('ORDER');
  expect(error.messageId).toBe('MSG');
  expect(error.cause).toBe(clearFailure);
  expect(sentOrderIds).toEqual(['ORDER']);
  expect(calls).toEqual(['send', 'sent', 'db-done', 'clear']);
});

test('submit keeps an order send failure distinct and leaves the cart untouched', async () => {
  const calls: string[] = [];
  const sendFailure = new Error('send failed');
  const api = submitHarness(
    calls,
    async () => {
      calls.push('db-start');
    },
    {
      send: async () => {
        calls.push('send-failed');
        throw sendFailure;
      },
    }
  );

  const error = await api.submit('1@c.us', 'order note').then(
    () => null,
    (error: any) => error
  );
  expect(error).toBe(sendFailure);
  expect(error.code).toBeUndefined();
  expect(calls).toEqual(['send', 'send-failed']);
});

test('submit waits for native send confirmation and preserves the cart on failure', async () => {
  const calls: string[] = [];
  const nativeSend = createDeferred(false);
  const api = submitHarness(
    calls,
    async () => {
      calls.push('db-start');
    },
    {
      send: async () =>
        calls.filter((call) => call === 'send').length === 1
          ? nativeSend.promise.then(() => 'ERROR_NETWORK')
          : 'OK',
    }
  );

  const outcome = api.submit('1@c.us').then(
    () => null,
    (error: any) => error
  );
  await microtasks();
  expect(calls).toEqual(['send']);
  const duplicate = await api.submit('1@c.us').then(
    () => null,
    (error: any) => error
  );
  expect(duplicate.code).toBe('cart_submit_in_progress');
  expect(calls).toEqual(['send']);
  nativeSend.resolve();

  const error = await outcome;
  expect(error.code).toBe('error_send_order_request');
  expect(error.sendResult.messageSendResult).toBe('ERROR_NETWORK');
  expect(error.sent).toBeUndefined();
  expect(calls).toEqual(['send']);

  expect(await api.submit('1@c.us')).toEqual({ id: 'MSG' });
  expect(calls).toEqual(['send', 'send', 'db-start', 'clear']);
});
