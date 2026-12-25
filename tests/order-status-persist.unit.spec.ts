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

const OrderMessageStatus = { INQUIRY: 1, ACCEPTED: 2, DECLINED: 3 };
const OrderStatus = { Canceled: 'canceled' };
const PaymentStatus = { Pending: 'pending' };
const MSG_TYPE = { ORDER: 'order' };

class WPPError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message);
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

function orderMessage() {
  const msg: any = {
    id: { toString: () => 'true_1@c.us_ORDER' },
    type: MSG_TYPE.ORDER,
    orderId: 'ORDER-1',
    token: 'TOKEN',
    chat: { id: '1@c.us' },
    sellerJid: '2@c.us',
    status: OrderMessageStatus.INQUIRY,
    thumbnail: undefined,
    set(patch: Record<string, unknown>) {
      Object.assign(msg, patch);
    },
    msgContextInfo() {
      return {};
    },
  };
  return msg;
}

const order = {
  products: [{ id: 'p1', name: 'Item', price: 100, quantity: 1 }],
  total: 100,
  subtotal: 100,
  currency: 'USD',
};

async function microtasks(count = 20) {
  for (let i = 0; i < count; i++) await Promise.resolve();
}

function acceptHarness(
  msg: ReturnType<typeof orderMessage>,
  calls: string[],
  updateMessageTable: () => Promise<void>
) {
  return loadFunction('src/order/functions/accept.ts', {
    '../../chat/functions': {
      sendRawMessage: async () => {
        calls.push('send');
      },
    },
    '../../util': { WPPError },
    '../../whatsapp': { MsgStore: { get: () => msg } },
    '../../whatsapp/enums': { MSG_TYPE },
    '../../whatsapp/functions': {
      queryOrder: async () => order,
      updateMessageTable,
    },
    '../types': { OrderMessageStatus },
  });
}

function declineHarness(
  msg: ReturnType<typeof orderMessage>,
  calls: string[],
  updateMessageTable: () => Promise<void>
) {
  return loadFunction('src/order/functions/decline.ts', {
    '../../chat/functions': {
      sendRawMessage: async () => {
        calls.push('send');
      },
    },
    '../../util': { WPPError },
    '../../whatsapp': { MsgStore: { get: () => msg } },
    '../../whatsapp/enums': { MSG_TYPE },
    '../../whatsapp/functions': {
      queryOrder: async () => order,
      sendOrderStatusMessageAsMerchant: async () => {
        calls.push('status');
      },
      updateMessageTable,
    },
    '../types': { OrderMessageStatus, OrderStatus, PaymentStatus },
  });
}

test('accept waits for the persisted status before messaging the customer', async () => {
  const calls: string[] = [];
  const msg = orderMessage();
  const db = createDeferred(false);
  const api = acceptHarness(msg, calls, () => {
    calls.push('db-start');
    return db.promise.then(() => {
      calls.push('db-done');
    });
  });

  const pending = api.accept({ msgId: 'true_1@c.us_ORDER' });
  await microtasks();
  expect(calls).toEqual(['db-start']);

  db.resolve();
  await pending;
  expect(calls).toEqual(['db-start', 'db-done', 'send']);
  expect(msg.status).toBe(OrderMessageStatus.ACCEPTED);
});

test('accept rejects and does not message the customer when persistence fails', async () => {
  const calls: string[] = [];
  const msg = orderMessage();
  const db = createDeferred(true);
  const api = acceptHarness(msg, calls, () => {
    calls.push('db-start');
    return db.promise;
  });

  const pending = api.accept({ msgId: 'true_1@c.us_ORDER' }).then(
    () => null,
    (error) => error
  );
  await microtasks();
  expect(calls).toEqual(['db-start']);

  db.reject(new Error('storage failure'));
  const error = await pending;
  expect(error?.message).toBe('storage failure');
  expect(calls).toEqual(['db-start']);
  expect(msg.status).toBe(OrderMessageStatus.INQUIRY);
});

test('decline waits for the persisted status before messaging the customer', async () => {
  const calls: string[] = [];
  const msg = orderMessage();
  const db = createDeferred(false);
  const api = declineHarness(msg, calls, () => {
    calls.push('db-start');
    return db.promise.then(() => {
      calls.push('db-done');
    });
  });

  const pending = api.decline({ msgId: 'true_1@c.us_ORDER' });
  await microtasks();
  expect(calls).toEqual(['db-start']);

  db.resolve();
  await pending;
  expect(calls).toEqual(['db-start', 'db-done', 'status', 'send']);
  expect(msg.status).toBe(OrderMessageStatus.DECLINED);
});

test('decline rejects and does not message the customer when persistence fails', async () => {
  const calls: string[] = [];
  const msg = orderMessage();
  const db = createDeferred(true);
  const api = declineHarness(msg, calls, () => {
    calls.push('db-start');
    return db.promise;
  });

  const pending = api.decline({ msgId: 'true_1@c.us_ORDER' }).then(
    () => null,
    (error) => error
  );
  await microtasks();
  expect(calls).toEqual(['db-start']);

  db.reject(new Error('storage failure'));
  const error = await pending;
  expect(error?.message).toBe('storage failure');
  expect(calls).toEqual(['db-start']);
  expect(msg.status).toBe(OrderMessageStatus.INQUIRY);
});
