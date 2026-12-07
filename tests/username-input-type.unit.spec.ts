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

const SRC = path.join(__dirname, '..', 'src');

function loadModule(
  file: string,
  resolveDependency: (id: string) => unknown = () => {
    throw new Error(`No dependency resolver for ${file}`);
  }
): any {
  const module = { exports: {} as any };
  const context = createContext({
    module,
    exports: module.exports,
    console: { error: () => {}, log: () => {}, warn: () => {} },
    require: (id: string) => resolveDependency(id),
  });

  runInContext(
    transpileModule(readFileSync(path.join(SRC, file), 'utf8'), {
      compilerOptions: { module: ModuleKind.CommonJS },
    }).outputText,
    context
  );

  return module.exports;
}

const errors = loadModule('util/errors.ts');
const username = loadModule('util/username.ts');

const assertModule = loadModule('assert/assertUsername.ts', (id) => {
  if (id === '../util') {
    return { ...username, WPPError: errors.WPPError };
  }
  throw new Error(`Unexpected dependency: ${id}`);
});

function loadQueryUsernameExists(native: (...args: any[]) => any) {
  return loadModule(
    'contact/functions/queryUsernameExists.ts',
    (id: string) => {
      if (id === '../../assert') return assertModule;
      if (id === '../../util') return { WPPError: errors.WPPError };
      if (id === '../../whatsapp') return {};
      if (id === '../../whatsapp/functions/sendQueryUsernameExists') {
        return { queryUsernameExists: native };
      }
      throw new Error(`Unexpected dependency: ${id}`);
    }
  );
}

async function rejection(call: () => Promise<unknown> | unknown) {
  try {
    await call();
  } catch (error) {
    return error as any;
  }
  return undefined;
}

test('validateUsername reports a non-string as INVALID_TYPE instead of throwing', () => {
  expect(username.validateUsername(123)).toEqual({
    isValid: false,
    errorType: 'INVALID_TYPE',
  });
  expect(username.validateUsername(undefined)).toEqual({
    isValid: false,
    errorType: 'INVALID_TYPE',
  });
  expect(username.validateUsername(null)).toEqual({
    isValid: false,
    errorType: 'INVALID_TYPE',
  });
  expect(
    username.validateUsername({ toString: () => 'someone@newsletter' })
  ).toEqual({ isValid: false, errorType: 'INVALID_TYPE' });
});

test('stripUsernamePrefix normalizes a non-string to an empty string', () => {
  expect(username.stripUsernamePrefix(123)).toBe('');
  expect(username.stripUsernamePrefix(null)).toBe('');
  expect(username.stripUsernamePrefix('@someusername')).toBe('someusername');
  expect(username.stripUsernamePrefix('someusername')).toBe('someusername');
});

test('isUsernameKey only accepts a string PIN', () => {
  expect(username.isUsernameKey(1234)).toBe(false);
  expect(username.isUsernameKey('1234')).toBe(true);
  expect(username.isUsernameKey('123')).toBe(false);
});

test('validateUsername keeps the string rules unchanged', () => {
  expect(username.validateUsername('@someusername')).toEqual({ isValid: true });
  expect(username.validateUsername('ab')).toEqual({
    isValid: false,
    errorType: 'INVALID_LENGTH',
  });
  expect(username.validateUsername('not a username')).toEqual({
    isValid: false,
    errorType: 'INVALID_CHARACTER',
  });
});

test('assertUsername throws a typed error for a non-string', async () => {
  const error = await rejection(() => assertModule.assertUsername(123));

  expect(error).toBeInstanceOf(errors.WPPError);
  expect(error.code).toBe('invalid_username');
  expect(error.errorType).toBe('INVALID_TYPE');
});

test('assertUsernameKey rejects a numeric PIN and accepts a string one', () => {
  let error: any;

  try {
    assertModule.assertUsernameKey(1234);
  } catch (e) {
    error = e;
  }

  expect(error?.code).toBe('invalid_username_key');
  expect(assertModule.assertUsernameKey('1234')).toBe('1234');
});

test('queryUsernameExists normalizes a string username before the native call', async () => {
  const calls: any[] = [];
  const { queryUsernameExists } = loadQueryUsernameExists(
    async (user: string, key?: string) => {
      calls.push([user, key]);
      return null;
    }
  );

  expect(await queryUsernameExists('@someusername')).toBeNull();
  expect(calls).toEqual([['someusername', undefined]]);
});

test('queryUsernameExists rejects a non-string before the native call', async () => {
  const calls: any[] = [];
  const { queryUsernameExists } = loadQueryUsernameExists(
    async (user: string, key?: string) => {
      calls.push([user, key]);
      return null;
    }
  );

  const error = await rejection(() => queryUsernameExists(123));

  expect(error.code).toBe('invalid_username');
  expect(error.errorType).toBe('INVALID_TYPE');
  expect(calls).toEqual([]);
});
