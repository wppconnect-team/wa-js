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

function commonGroups(options: {
  contact?: any;
  native?: any;
  nativeThrows?: string;
}) {
  const exports: any = {};
  const calls: string[] = [];

  runInNewContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/contact/functions/getCommonGroups.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    {
      exports,
      require(id: string) {
        if (id === '../../whatsapp') {
          return {
            ContactStore: {
              get: (wid: any) => {
                calls.push(String(wid));
                return options.contact;
              },
            },
            functions: {
              findCommonGroups: async () => {
                if (options.nativeThrows) throw new Error(options.nativeThrows);
                return options.native;
              },
            },
          };
        }
        throw new Error(`Unexpected dependency: ${id}`);
      },
    }
  );

  return { ...exports, calls };
}

test('returns the ids of the groups the native lookup returns', async () => {
  let lookedUp = 0;
  const api = commonGroups({
    contact: { id: { isUser: () => true } },
    native: {
      getModelsArray() {
        lookedUp++;
        return [{ id: 'first' }, { id: 'second' }];
      },
    },
  });

  expect(await api.getCommonGroups('123@c.us')).toEqual(['first', 'second']);
  expect(lookedUp).toBe(1);
});

test('returns an empty list when the contact is unknown', async () => {
  const api = commonGroups({ contact: undefined });

  expect(await api.getCommonGroups('123@c.us')).toEqual([]);
});

test('returns an empty list for an id that is not a user', async () => {
  const api = commonGroups({
    contact: { id: { isUser: () => false } },
    native: {
      getModelsArray: () => {
        throw new Error('must not be called');
      },
    },
  });

  expect(await api.getCommonGroups('123@g.us')).toEqual([]);
});

test('returns an empty list for your own contact, where WhatsApp answers null', async () => {
  const api = commonGroups({
    contact: { id: { isUser: () => true } },
    native: null,
  });

  expect(await api.getCommonGroups('me@lid')).toEqual([]);
});

test('still propagates a native failure', async () => {
  const api = commonGroups({
    contact: { id: { isUser: () => true } },
    nativeThrows: 'native failure',
  });

  let error: any;

  try {
    await api.getCommonGroups('123@c.us');
  } catch (e) {
    error = e;
  }

  expect(error).toBeTruthy();
  expect(String(error.message)).toBe('native failure');
});
