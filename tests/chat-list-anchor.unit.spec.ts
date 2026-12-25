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

function wid(id: string, isUser: boolean, isGroup = false) {
  return {
    _serialized: id,
    toString: () => id,
    isUser: () => isUser,
    isGroup: () => isGroup,
  };
}

function userChat(id: string) {
  return {
    isUser: true,
    id: wid(id, true, false),
    hasUnread: false,
    archive: false,
  };
}

function groupChat(id: string) {
  return {
    isUser: false,
    id: wid(id, false, true),
    hasUnread: false,
    archive: false,
    groupMetadata: {},
  };
}

function listApi(models: any[]) {
  const exports: any = {};
  const context = createContext({
    exports,
    require(id: string) {
      if (id === '../../whatsapp') {
        return {
          ChatStore: { getModelsArray: () => models.slice() },
          GroupMetadataStore: { find: async () => ({}) },
          LabelStore: { findFirst: () => null },
          NewsletterStore: { getModelsArray: () => [] },
        };
      }
      if (id === './get') {
        // Resolves against the full store, like WPP.chat.get; a filtered
        // listing may not include the returned model.
        return {
          get: (value: any) => {
            const wanted =
              typeof value === 'string' ? value : value?._serialized;
            return models.find((c) => c.id.toString() === wanted);
          },
        };
      }
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });
  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/chat/functions/list.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    context
  );
  const ids = (chats: any[]) => chats.map((c) => c.id.toString());
  return {
    list: (options?: any) => Promise.resolve(exports.list(options)).then(ids),
  };
}

test('returns no chats for an unknown anchor in the default direction', async () => {
  const api = listApi([
    userChat('111@c.us'),
    userChat('222@c.us'),
    groupChat('333@g.us'),
  ]);

  await expect(api.list({ id: '999@c.us', count: 5 })).resolves.toEqual([]);
});

test('returns no chats before an unknown anchor', async () => {
  const api = listApi([
    userChat('111@c.us'),
    userChat('222@c.us'),
    groupChat('333@g.us'),
  ]);

  await expect(
    api.list({ id: '999@c.us', direction: 'before', count: 5 })
  ).resolves.toEqual([]);
});

test('returns no chats when the anchor is excluded by a filter', async () => {
  const api = listApi([
    userChat('111@c.us'),
    userChat('222@c.us'),
    groupChat('333@g.us'),
  ]);

  await expect(
    api.list({ onlyGroups: true, id: '111@c.us', count: 5 })
  ).resolves.toEqual([]);
});

test('returns no chats before an anchor excluded by a filter', async () => {
  const api = listApi([
    userChat('111@c.us'),
    userChat('222@c.us'),
    groupChat('333@g.us'),
  ]);

  await expect(
    api.list({
      onlyGroups: true,
      id: '111@c.us',
      direction: 'before',
      count: 5,
    })
  ).resolves.toEqual([]);
});
test('keeps slicing relative to a known anchor before it', async () => {
  const api = listApi([
    userChat('111@c.us'),
    userChat('222@c.us'),
    userChat('333@c.us'),
  ]);

  await expect(
    api.list({ id: '222@c.us', direction: 'before', count: 1 })
  ).resolves.toEqual(['111@c.us']);
});
