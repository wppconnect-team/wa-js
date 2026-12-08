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

function compile(relative: string, exports: any, modules: Record<string, any>) {
  const filename = path.join(__dirname, '../src', relative);

  runInNewContext(
    transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      require: (id: string) => {
        if (id in modules) return modules[id];

        throw new Error(`Unexpected module ${id}`);
      },
    }
  );

  return exports;
}

function loadCreateWid(factory?: any) {
  return compile(
    'util/createWid.ts',
    {},
    {
      '../whatsapp': { Wid: {}, WidFactory: factory },
    }
  ).createWid;
}

test('returns the WID created by the native factory', () => {
  const calls: any[] = [];
  const createWid = loadCreateWid({
    createUserWidOrThrow: (user: string, server: string) => {
      calls.push([user, server]);

      return { _serialized: `${user}@${server}` };
    },
  });

  expect(createWid('5511999999999')._serialized).toBe('5511999999999@c.us');
  expect(calls).toEqual([['5511999999999', 'c.us']]);
});

test('returns undefined when the native factory rejects the number', () => {
  const createWid = loadCreateWid({
    createUserWidOrThrow: () => {
      throw new Error('wid error: invalid wid');
    },
  });

  expect(createWid('5511999999999')).toBeUndefined();
});

test('returns undefined when the native factory rejects the whole id', () => {
  const createWid = loadCreateWid({
    createWid: () => {
      throw new Error('wid error: invalid wid');
    },
  });

  expect(createWid('not-a-wid')).toBeUndefined();
  expect(createWid('123@badserver')).toBeUndefined();
});

test('falls back to createUserWid when createUserWidOrThrow is missing', () => {
  const createWid = loadCreateWid({
    createUserWid: (user: string, server: string) => ({
      _serialized: `${user}@${server}`,
    }),
  });

  expect(createWid('5511999999999')._serialized).toBe('5511999999999@c.us');
});

test('falls back to createWid with the serialized id', () => {
  const createWid = loadCreateWid({
    createWid: (id: string) => ({ _serialized: id }),
  });

  expect(createWid('5511999999999')._serialized).toBe('5511999999999@c.us');
});

test('returns undefined without a native factory', () => {
  const createWid = loadCreateWid(undefined);

  expect(createWid('5511999999999')).toBeUndefined();
});

test('reports an invalid id as an invalid_wid WPPError', () => {
  class WPPError extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  }

  const assertWid = compile(
    'assert/assertWid.ts',
    {},
    {
      '../util': { createWid: () => undefined, WPPError },
      '../whatsapp': { Wid: {} },
    }
  ).assertWid;

  let error: any;

  try {
    assertWid('not-a-wid');
  } catch (e) {
    error = e;
  }

  expect(error?.code).toBe('invalid_wid');
});
