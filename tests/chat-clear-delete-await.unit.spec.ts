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

function createDeferred(observeRejection = false) {
  let resolve!: (value?: any) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<any>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  if (observeRejection) promise.catch(() => undefined);
  return { promise, resolve, reject };
}

async function microtasks(count = 20) {
  for (let i = 0; i < count; i++) await Promise.resolve();
}

function clearHarness(chat: any, sendClear: (...args: any[]) => any) {
  return loadFunction('src/chat/functions/clear.ts', {
    '../../assert': {
      assertGetChat: () => chat,
      assertWid: (id: string) => id,
    },
    '../../whatsapp': {},
    '../../whatsapp/functions': { sendClear },
  });
}

function deleteHarness(chat: any, sendDelete: (...args: any[]) => any) {
  return loadFunction('src/chat/functions/delete.ts', {
    '../../assert': {
      assertFindChat: async () => chat,
      assertWid: (id: string) => id,
    },
    '../../whatsapp': {},
    '../../whatsapp/functions': { sendDelete },
  });
}

test('clear waits for the promise returned by sendClear', async () => {
  const chat: any = { promises: {} };
  const action = createDeferred();
  const calls: any[] = [];
  const api = clearHarness(chat, (...args: any[]) => {
    calls.push(args);
    return action.promise;
  });

  let settled = false;
  const pending = api.clear('1@c.us', false).then((result: any) => {
    settled = true;
    return result;
  });
  await microtasks();

  expect(calls).toEqual([[chat, false]]);
  expect(settled).toBe(false);

  action.resolve();
  const result = await pending;
  expect(result).toEqual({
    wid: '1@c.us',
    status: 200,
    keepStarred: false,
  });
});

test('clear reports status 500 when sendClear rejects', async () => {
  const chat: any = { promises: {} };
  const action = createDeferred(true);
  const api = clearHarness(chat, () => action.promise);

  const pending = api.clear('1@c.us');
  await microtasks();
  action.reject(new Error('clear failed'));

  const result = await pending;
  expect(result).toEqual({
    wid: '1@c.us',
    status: 500,
    keepStarred: true,
  });
});

test('clear preserves the status from the legacy promises fallback', async () => {
  const chat: any = { promises: {} };
  const api = clearHarness(chat, () => {
    chat.promises.sendClear = Promise.resolve({ status: 403 });
    return Promise.resolve();
  });

  const result = await api.clear('1@c.us');
  expect(result).toEqual({
    wid: '1@c.us',
    status: 403,
    keepStarred: true,
  });
});

test('delete waits for the promise returned by sendDelete', async () => {
  const chat: any = { promises: {} };
  const action = createDeferred();
  const api = deleteHarness(chat, () => {
    chat.promises.sendDelete = Promise.resolve({ status: 200 });
    return action.promise;
  });

  let settled = false;
  const pending = api.delete('1@c.us').then((result: any) => {
    settled = true;
    return result;
  });
  await microtasks();

  expect(settled).toBe(false);

  action.resolve();
  const result = await pending;
  expect(result).toEqual({ wid: '1@c.us', status: 200 });
});

test('delete reports status 500 when the returned sendDelete promise rejects', async () => {
  const chat: any = { promises: {} };
  const action = createDeferred(true);
  const api = deleteHarness(chat, () => {
    chat.promises.sendDelete = Promise.resolve({ status: 200 });
    return action.promise;
  });

  const pending = api.delete('1@c.us');
  await microtasks();
  action.reject(new Error('delete cleanup failed'));

  const result = await pending;
  expect(result).toEqual({ wid: '1@c.us', status: 500 });
});

test('delete preserves the status from the bridge response', async () => {
  const chat: any = { promises: {} };
  const api = deleteHarness(chat, () => {
    chat.promises.sendDelete = Promise.resolve({ status: 403 });
    return Promise.resolve();
  });

  const result = await api.delete('1@c.us');
  expect(result).toEqual({
    wid: '1@c.us',
    status: 403,
  });
});

test('clear and delete keep a specific bridge failure when cleanup also rejects', async () => {
  const chat: any = { promises: {} };
  const failure = new Error('cleanup rejected');
  const clearing = clearHarness(chat, () => {
    chat.promises.sendClear = Promise.resolve({ status: 403 });
    return Promise.reject(failure);
  });
  const deleting = deleteHarness(chat, () => {
    chat.promises.sendDelete = Promise.resolve({ status: 404 });
    return Promise.reject(failure);
  });

  expect((await clearing.clear('1@c.us')).status).toBe(403);
  expect((await deleting.delete('1@c.us')).status).toBe(404);
});
