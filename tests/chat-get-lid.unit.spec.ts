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
import { runInNewContext } from 'vm';

const LID = '52008497246377@lid';
const PHONE = '966570975157@c.us';

function makeWid(serialized: string): any {
  const server = serialized.split('@')[1];

  return {
    _serialized: serialized,
    server,
    isUser: () =>
      ['c.us', 's.whatsapp.net', 'lid', 'bot', 'hosted'].includes(server),
    isLid: () => server === 'lid' || server === 'hosted.lid',
  };
}

function load({ withLidCache = true }: { withLidCache?: boolean } = {}) {
  const chats = new Map<string, any>();
  const newsletters = new Map<string, any>();
  const lids = new Map<string, any>();

  const calls = {
    chatStore: [] as string[],
    newsletterStore: [] as string[],
    lidCache: [] as string[],
  };

  const exports: any = {};

  const code = transpileModule(
    readFileSync(path.join(__dirname, '../src/chat/functions/get.ts'), 'utf8'),
    { compilerOptions: { module: ModuleKind.CommonJS } }
  ).outputText;

  runInNewContext(code, {
    exports,
    require: (id: string) => {
      switch (id) {
        case '../../assert':
          return {
            assertWid: (value: any) =>
              typeof value === 'string' ? makeWid(value) : value,
          };
        case '../../whatsapp':
          return {
            ChatStore: {
              get: (wid: any) => {
                calls.chatStore.push(wid._serialized);

                return chats.get(wid._serialized);
              },
            },
            NewsletterStore: {
              get: (wid: any) => {
                calls.newsletterStore.push(wid._serialized);

                return newsletters.get(wid._serialized);
              },
            },
            lidPnCache: withLidCache
              ? {
                  getCurrentLid: (wid: any) => {
                    calls.lidCache.push(wid._serialized);

                    return lids.get(wid._serialized);
                  },
                }
              : undefined,
          };
        default:
          throw new Error(`Unexpected module ${id}`);
      }
    },
  });

  return { get: exports.get, chats, newsletters, lids, calls };
}

test('returns the chat stored under the same id', () => {
  const { get, chats, calls } = load();
  const chat = { id: PHONE };

  chats.set(PHONE, chat);

  expect(get(PHONE)).toBe(chat);
  expect(calls.lidCache).toEqual([]);
});

test('resolves a phone number to the chat stored under its LID', () => {
  const { get, chats, lids, calls } = load();
  const chat = { id: LID };

  chats.set(LID, chat);
  lids.set(PHONE, makeWid(LID));

  expect(get(PHONE)).toBe(chat);
  expect(calls.chatStore).toEqual([PHONE, LID]);
  expect(calls.lidCache).toEqual([PHONE]);
});

test('returns undefined when the number has no LID mapped', () => {
  const { get, calls } = load();

  expect(get(PHONE)).toBeUndefined();
  expect(calls.lidCache).toEqual([PHONE]);
});

test('does not look up a LID for a group', () => {
  const { get, calls } = load();

  expect(get('120363413128698651@g.us')).toBeUndefined();
  expect(calls.chatStore).toEqual(['120363413128698651@g.us']);
  expect(calls.lidCache).toEqual([]);
});

test('does not look up a LID for a LID id', () => {
  const { get, calls } = load();

  expect(get(LID)).toBeUndefined();
  expect(calls.lidCache).toEqual([]);
});

test('returns undefined on a WhatsApp build without a LID cache', () => {
  const { get, calls } = load({ withLidCache: false });

  expect(get(PHONE)).toBeUndefined();
  expect(calls.chatStore).toEqual([PHONE]);
});

test('reads newsletters from the newsletter store', () => {
  const { get, newsletters, calls } = load();
  const chat = { id: '120363000000000000@newsletter' };

  newsletters.set(chat.id, chat);

  expect(get(chat.id)).toBe(chat);
  expect(calls.chatStore).toEqual([]);
  expect(calls.lidCache).toEqual([]);
});
