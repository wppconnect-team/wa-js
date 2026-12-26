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

function mediaApi(legacy: boolean) {
  const rawMedia = { id: 'img-1', type: 'image', t: 10 };
  const rawAnchor = { id: 'anchor', type: 'chat', t: 11 };
  const stored = new Map<string, any>();
  const calls: any[] = [];
  const exports: any = {};

  class MsgModel {
    attributes: any;
    id: any;
    t: number;
    constructor(attributes: any) {
      this.attributes = { ...attributes };
      this.id = attributes.id;
      this.t = attributes.t;
    }
  }

  stored.set('anchor', new MsgModel(rawAnchor));

  const chat = {
    id: 'chat',
    lastReceivedKey: 'anchor',
    hasUnread: false,
    unreadCount: 0,
  };

  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/chat/functions/getMessages.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    createContext({
      exports,
      console,
      require(id: string) {
        if (id === '../../assert') return { assertGetChat: () => chat };
        if (id === '../../conn') return { isMultiDevice: () => true };
        if (id === '../../whatsapp') {
          return {
            MsgModel,
            MsgKey: { fromString: (key: string) => ({ key }) },
            MsgStore: { get: (id: string) => stored.get(id) },
          };
        }
        if (id === '../../whatsapp/enums') {
          return { MSG_TYPE: { CALL_LOG: 'call_log' } };
        }
        if (id === '../../whatsapp/functions') {
          return {
            msgFindQuery: legacy
              ? async (kind: string, params: any) => {
                  calls.push({ kind, params });
                  return kind === 'media'
                    ? { messages: [rawMedia] }
                    : [rawMedia];
                }
              : undefined,
            msgFindByDirection: async (params: any) => {
              calls.push({ kind: 'direction', params });
              return [rawMedia];
            },
            msgFindMedia: async (params: any) => {
              calls.push({ kind: 'media', params });
              return [rawMedia];
            },
            msgFindCallLog: async () => [],
          };
        }
        throw new Error(`Unexpected dependency: ${id}`);
      },
    })
  );

  return { getMessages: exports.getMessages, calls };
}

for (const legacy of [false, true]) {
  const apiName = legacy ? 'legacy query' : 'direction query';

  test(`${apiName}: image query skips the non-image lastReceivedKey message and keeps the full count`, async () => {
    const api = mediaApi(legacy);

    const messages = await api.getMessages('chat', {
      media: 'image',
      count: 5,
    });

    expect(messages.map((m: any) => m.id)).toEqual(['img-1']);
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0].kind).toBe('media');
    expect(api.calls[0].params.count).toBe(5);
  });
}

test('plain history still includes the lastReceivedKey message and decrements the query count', async () => {
  const api = mediaApi(false);

  const messages = await api.getMessages('chat', { count: 5 });

  expect(messages.map((m: any) => m.id)).toEqual(['img-1', 'anchor']);
  expect(api.calls[0].kind).toBe('direction');
  expect(api.calls[0].params.count).toBe(4);
});
