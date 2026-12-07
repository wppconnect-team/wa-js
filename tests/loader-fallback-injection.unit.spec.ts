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

function loaderFixture() {
  const modules: Record<string, any> = { WAWebChatCollection: null };
  const registrations: Record<string, any> = { WAWebChatCollection: () => {} };
  let now = 0;
  const exports: any = {};

  runInNewContext(
    transpileModule(
      readFileSync(path.join(__dirname, '../src/loader/index.ts'), 'utf8'),
      {
        compilerOptions: { module: ModuleKind.CommonJS },
      }
    ).outputText,
    {
      exports,
      self: { require: () => null },
      window: {},
      Date: { now: () => now },
      setTimeout: () => 0,
      clearTimeout: () => {},
      require(id: string) {
        if (id === 'debug') return () => () => {};
        if (id === '../eventEmitter')
          return { internalEv: { waitFor: () => new Promise(() => {}) } };
        if (id === './blacklist')
          return { isMetaModuleBlacklisted: () => false };
        if (id === './lazyModules')
          return { LAZY_MODULES: {}, MAX_DISCOVERED_COMPONENTS: 10 };
        throw Error(`Unexpected dependency ${id}`);
      },
    }
  );

  exports.loaderType = 'meta';
  exports.moduleRequire = Object.assign((id: string) => modules[id] || null, {
    m: registrations,
  });

  return {
    loader: exports,
    modules,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('finds an injected module for a finder that already missed', () => {
  const { loader } = loaderFixture();
  const predicate = (m: any) => !!m?.prepRawMedia;

  expect(loader.searchId(predicate)).toBeNull();

  loader.injectFallbackModule('PrepRawMedia', {
    prepRawMedia: () => null,
  });

  expect(loader.searchId(predicate)).toBe('fallback_PrepRawMedia');
  expect(typeof loader.loadModule('fallback_PrepRawMedia').prepRawMedia).toBe(
    'function'
  );
});

test('finds an injected module after a miss was reused from the cache', () => {
  const { loader, advance } = loaderFixture();
  const predicate = (m: any) => !!m?.UploadUtils;

  expect(loader.searchId(predicate)).toBeNull();
  advance(3000);
  expect(loader.searchId(predicate)).toBeNull();

  loader.injectFallbackModule('UploadUtils', { UploadUtils: {} });

  expect(loader.searchId(predicate)).toBe('fallback_UploadUtils');
});

test('keeps positive results after a fallback is injected', () => {
  const { loader, modules } = loaderFixture();
  modules.WAWebChatCollection = { ChatCollection: {} };
  const predicate = (m: any) => !!m?.ChatCollection;

  expect(loader.searchId(predicate)).toBe('WAWebChatCollection');

  loader.injectFallbackModule('ChatCollection', { ChatCollection: {} });

  expect(loader.searchId(predicate)).toBe('WAWebChatCollection');
});

test('describes what an injected module provides to the next finder', () => {
  const { loader } = loaderFixture();
  const predicate = (m: any) => m?.displayName === 'WAWebMediaPrep';

  expect(loader.searchId(predicate)).toBeNull();

  loader.injectFallbackModule('MediaPrep', { displayName: 'WAWebMediaPrep' });

  const found = loader.search(predicate);

  expect(found?.displayName).toBe('WAWebMediaPrep');
});

test('rejects a fallback id that is already prefixed', () => {
  const { loader } = loaderFixture();

  expect(() => loader.injectFallbackModule('fallback_Test', {})).toThrow(
    'Invalid fallback ID'
  );
});
