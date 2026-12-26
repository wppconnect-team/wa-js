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

const SRC = path.join(__dirname, '..', 'src');

class WPPError extends Error {
  constructor(
    public code: string,
    message: string,
    public detail?: unknown
  ) {
    super(message);
  }
}

function loadModule(file: string, dependencies: Record<string, any>): any {
  const exports: any = {};
  runInNewContext(
    transpileModule(readFileSync(path.join(SRC, file), 'utf8'), {
      compilerOptions: { module: ModuleKind.CommonJS },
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

async function rejection(call: () => Promise<unknown> | unknown) {
  try {
    await call();
  } catch (error) {
    return error as any;
  }
  return undefined;
}

function loadSetter(
  file: string,
  prefs: Record<string, string>,
  nativeValue: string
) {
  const ensured: string[] = [];
  const calls: any[] = [];
  const dependencies = {
    '../../loader': {
      ensureLazyModule: async (id: string) => {
        ensured.push(id);
      },
    },
    '../../util': { WPPError },
    '../../whatsapp/functions': {
      getUserPrivacySettings: () => prefs,
      setPrivacyForOneCategory: async (attrs: any) => {
        calls.push(attrs);
        prefs[nativeValue] = attrs.value;
      },
    },
  };

  return {
    exports: loadModule(file, dependencies),
    ensured,
    calls,
    prefs,
  };
}

test('setCallAdd supports all native values and returns the updated setting', async () => {
  const prefs: Record<string, string> = { callAdd: 'all' };
  const { exports, ensured, calls } = loadSetter(
    'privacy/functions/setCallAdd.ts',
    prefs,
    'callAdd'
  );

  expect(Object.values(exports.setCallAddTypes)).toEqual([
    'all',
    'known',
    'contacts',
    'screen',
  ]);

  for (const value of ['all', 'known', 'contacts', 'screen']) {
    prefs.callAdd = 'all';
    expect(await exports.setCallAdd(value)).toBe(value);
    expect(prefs.callAdd).toBe(value);
  }

  expect(calls).toEqual([
    { name: 'calladd', value: 'all' },
    { name: 'calladd', value: 'known' },
    { name: 'calladd', value: 'contacts' },
    { name: 'calladd', value: 'screen' },
  ]);
  expect(ensured).toEqual(Array(4).fill('WAWebSetPrivacyForOneCategoryAction'));
});

test('setCallAdd rejects unsupported values before calling native', async () => {
  const prefs: Record<string, string> = { callAdd: 'all' };
  const { exports, ensured, calls } = loadSetter(
    'privacy/functions/setCallAdd.ts',
    prefs,
    'callAdd'
  );

  const error = await rejection(() => exports.setCallAdd('none'));

  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe('incorrect_type');
  expect(calls).toEqual([]);
  expect(ensured).toEqual([]);
});

test('setMessages supports all native values and returns the updated setting', async () => {
  const prefs: Record<string, string> = { messages: 'all' };
  const { exports, ensured, calls } = loadSetter(
    'privacy/functions/setMessages.ts',
    prefs,
    'messages'
  );

  expect(Object.values(exports.setMessagesTypes)).toEqual(['all', 'contacts']);

  expect(await exports.setMessages('contacts')).toBe('contacts');
  expect(prefs.messages).toBe('contacts');
  expect(calls).toEqual([{ name: 'messages', value: 'contacts' }]);
  expect(ensured).toEqual(['WAWebSetPrivacyForOneCategoryAction']);
});

test('setMessages rejects unsupported values before calling native', async () => {
  const prefs: Record<string, string> = { messages: 'all' };
  const { exports, ensured, calls } = loadSetter(
    'privacy/functions/setMessages.ts',
    prefs,
    'messages'
  );

  const error = await rejection(() => exports.setMessages('none'));

  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe('incorrect_type');
  expect(calls).toEqual([]);
  expect(ensured).toEqual([]);
});

test('privacy.get includes every native privacy setting in its result', async () => {
  const nativeSettings = {
    about: 'contacts',
    callAdd: 'contacts',
    groupAdd: 'contacts',
    lastSeen: 'contacts',
    online: 'all',
    profilePicture: 'contacts',
    readReceipts: 'all',
    messages: 'all',
    defenseMode: 'off',
  };
  const { get } = loadModule('privacy/functions/get.ts', {
    '../../whatsapp/functions': {
      getStatusPrivacySetting: async () => 'contacts',
      getUserPrivacySettings: () => nativeSettings,
    },
  });

  expect(await get()).toEqual({
    ...nativeSettings,
    status: 'contacts',
  });
});
