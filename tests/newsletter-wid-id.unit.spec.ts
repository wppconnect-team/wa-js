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
import { ModuleKind, transpileModule } from 'typescript';
import { createContext, runInContext } from 'vm';

import { WPPError } from '../src/util/errors';

const NEWSLETTER_ID = '120363000000000000@newsletter';

function wid(id: string) {
  return {
    isNewsletter: () => id.endsWith('@newsletter'),
    toJid: () => id,
    toString: () => id,
  };
}

function load(file: string, deps: Record<string, any> = {}) {
  const exports: any = {};
  const context = createContext({
    exports,
    console: { error: () => {} },
    require(id: string) {
      if (id === '../../util') return { WPPError };
      if (id === '../../whatsapp') return {};
      if (id === './toNewsletterId') return load('toNewsletterId');
      if (deps[id]) return deps[id];
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });
  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, `../src/newsletter/functions/${file}.ts`),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    context
  );
  return exports;
}

async function expectRejectionCode(call: () => Promise<unknown>, code: string) {
  let error: any;

  try {
    await call();
  } catch (e) {
    error = e;
  }

  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe(code);
}

test('destroy serializes a newsletter Wid before calling the native job', async () => {
  const calls: any[] = [];
  const { destroy } = load('destroy', {
    '../../whatsapp/functions': {
      deleteNewsletter: async (id: string) => {
        calls.push(id);
        return true;
      },
    },
  });

  expect(await destroy(wid(NEWSLETTER_ID))).toBe(true);
  expect(calls).toEqual([NEWSLETTER_ID]);
});

test('destroy keeps the malformed id error for a plain string', async () => {
  const { destroy } = load('destroy', {
    '../../whatsapp/functions': {
      deleteNewsletter: async () => true,
    },
  });

  await expectRejectionCode(
    () => destroy('invalid-id'),
    'send_correctly_newsletter_id'
  );
});

test('follow serializes a newsletter Wid before calling the native job', async () => {
  const calls: any[] = [];
  const { follow } = load('follow', {
    '../../whatsapp/functions': {
      mexJoinNewsletter: async (id: string) => {
        calls.push(id);
      },
    },
  });

  expect(await follow(wid(NEWSLETTER_ID))).toBe(true);
  expect(calls).toEqual([NEWSLETTER_ID]);
});

test('follow keeps the malformed id error for a plain string', async () => {
  const { follow } = load('follow', {
    '../../whatsapp/functions': {
      mexJoinNewsletter: async () => undefined,
    },
  });

  await expectRejectionCode(
    () => follow('invalid-id'),
    'invalid_newsletter_id'
  );
});

test('unfollow serializes a newsletter Wid before calling the native job', async () => {
  const calls: any[] = [];
  const { unfollow } = load('unfollow', {
    '../../whatsapp/functions': {
      mexLeaveNewsletter: async (id: string) => {
        calls.push(id);
      },
    },
  });

  expect(await unfollow(wid(NEWSLETTER_ID))).toBe(true);
  expect(calls).toEqual([NEWSLETTER_ID]);
});

test('unfollow keeps the malformed id error for a plain string', async () => {
  const { unfollow } = load('unfollow', {
    '../../whatsapp/functions': {
      mexLeaveNewsletter: async () => undefined,
    },
  });

  await expectRejectionCode(
    () => unfollow('invalid-id'),
    'invalid_newsletter_id'
  );
});

test('getSubscribers serializes a newsletter Wid for the store and the native job', async () => {
  const storeLookups: any[] = [];
  const nativeCalls: any[] = [];
  const { getSubscribers } = load('getSubscribers', {
    '../../whatsapp/functions': {
      getNewsletterSubscribers: async (
        id: string,
        count: number,
        mode: string
      ) => {
        nativeCalls.push({ id, count, mode });
        return { followers: [{ id: '111@c.us' }] };
      },
    },
    '../../whatsapp/misc': {
      NewsletterGatingUtils: { getMaxSubscriberNumber: () => 42 },
    },
    '../../whatsapp/stores': {
      NewsletterStore: {
        get: (id: string) => {
          storeLookups.push(id);
          return { newsletterMetadata: { iAmAdminOrOwner: () => true } };
        },
      },
    },
  });

  const result = await getSubscribers(wid(NEWSLETTER_ID), 5);

  expect(storeLookups).toEqual([NEWSLETTER_ID]);
  expect(nativeCalls).toEqual([
    { id: NEWSLETTER_ID, count: 5, mode: 'LIMITED' },
  ]);
  expect(result).toEqual([{ id: '111@c.us' }]);
});

test('getSubscribers defaults the count to the gated maximum', async () => {
  const nativeCalls: any[] = [];
  const { getSubscribers } = load('getSubscribers', {
    '../../whatsapp/functions': {
      getNewsletterSubscribers: async (
        id: string,
        count: number,
        mode: string
      ) => {
        nativeCalls.push({ id, count, mode });
        return { followers: [] };
      },
    },
    '../../whatsapp/misc': {
      NewsletterGatingUtils: { getMaxSubscriberNumber: () => 42 },
    },
    '../../whatsapp/stores': {
      NewsletterStore: { get: () => undefined },
    },
  });

  expect(await getSubscribers(wid(NEWSLETTER_ID))).toEqual([]);
  expect(nativeCalls).toEqual([
    { id: NEWSLETTER_ID, count: 42, mode: 'LIMITED' },
  ]);
});

test('getSubscribers keeps the malformed id error for a plain string', async () => {
  const { getSubscribers } = load('getSubscribers', {
    '../../whatsapp/functions': {
      getNewsletterSubscribers: async () => ({ followers: [] }),
    },
    '../../whatsapp/misc': { NewsletterGatingUtils: {} },
    '../../whatsapp/stores': { NewsletterStore: { get: () => undefined } },
  });

  await expectRejectionCode(
    () => getSubscribers('invalid-id'),
    'send_correctly_newsletter_id'
  );
});
