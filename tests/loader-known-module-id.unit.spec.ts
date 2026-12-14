/*!
 * Copyright 2021 WPPConnect Team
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

/** A loader over fictional WhatsApp modules that records which ones it loads. */
function fixture(modules: Record<string, any>) {
  const loaded: string[] = [];
  let listed = 0;
  const exports: any = {};
  runInNewContext(
    transpileModule(
      readFileSync(path.join(__dirname, '../src/loader/index.ts'), 'utf8'),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    {
      exports,
      self: { require: () => null },
      window: {},
      Date: { now: () => 0 },
      setTimeout: () => 1,
      clearTimeout: () => undefined,
      require(id: string) {
        if (id === 'debug') return () => () => {};
        if (id === '../eventEmitter')
          return { internalEv: { waitFor: () => new Promise(() => {}) } };
        if (id === './blacklist')
          return { isMetaModuleBlacklisted: () => false };
        if (id === './lazyModules')
          return { LAZY_MODULES: {}, MAX_DISCOVERED_COMPONENTS: 10 };
        throw new Error(`Unexpected dependency ${id}`);
      },
    }
  );
  exports.loaderType = 'meta';
  exports.moduleRequire = Object.defineProperty(
    (id: string) => {
      loaded.push(id);
      return modules[id] ?? null;
    },
    'm',
    { get: () => (listed++, modules) }
  );
  return { loader: exports, loaded, listed: () => listed };
}

const hasTarget = (m: any) => typeof m.target === 'function';
const target = () => undefined;

test('a known module is found without listing or loading the others', () => {
  const f = fixture({ WAWebA: {}, WAWebB: {}, WAWebTarget: { target } });

  const id = f.loader.searchId(hasTarget, false, undefined, 'WAWebTarget');

  expect(id).toBe('WAWebTarget');
  expect(f.loaded).toEqual(['WAWebTarget']);
  expect(f.listed()).toBe(0);
});

test('a renamed module is still found by the full search', () => {
  const f = fixture({ WAWebA: {}, WAWebRenamed: { target } });

  expect(f.loader.searchId(hasTarget, false, undefined, 'WAWebTarget')).toBe(
    'WAWebRenamed'
  );
});

test('a known module that no longer matches is not trusted', () => {
  const f = fixture({ WAWebTarget: { other: target }, WAWebMoved: { target } });

  expect(f.loader.searchId(hasTarget, false, undefined, 'WAWebTarget')).toBe(
    'WAWebMoved'
  );
});

test('a declared module is found as soon as its exports are ready after a miss', () => {
  // Same module count and same time: only the known id can end the miss.
  const modules: Record<string, any> = { WAWebA: {}, WAWebTarget: null };
  const f = fixture(modules);
  const search = () =>
    f.loader.searchId(hasTarget, false, undefined, 'WAWebTarget');

  expect(search()).toBeNull();
  modules.WAWebTarget = { target };
  expect(search()).toBe('WAWebTarget');
});

test('a known replacement is used without looking for the original', () => {
  const f = fixture({ WAWebA: {}, WAWebB: {} });
  f.loader.injectFallbackModule('target', { target });

  expect(
    f.loader.searchId(hasTarget, false, undefined, 'fallback_target')
  ).toBe('fallback_target');
  expect(f.loaded).toEqual([]);
  expect(f.listed()).toBe(0);
});
