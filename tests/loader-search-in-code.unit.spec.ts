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

interface Entry {
  factory?: () => unknown;
  factoryFinished?: boolean;
  exports?: any;
}

/**
 * A Meta loader over fictional modules. Requiring a module that has not run
 * runs its factory, like WhatsApp; the fixture records which ones ran.
 */
function fixture(table: Record<string, Entry>, loaderType = 'meta') {
  const ran: string[] = [];
  const required: string[] = [];
  const clock = { now: 0 };
  const exports: any = {};
  runInNewContext(
    transpileModule(
      readFileSync(path.join(__dirname, '../src/loader/index.ts'), 'utf8'),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    {
      exports,
      self: {
        require: (id: string) =>
          id === '__debug' ? { modulesMap: table } : null,
      },
      window: {},
      Date: { now: () => clock.now },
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
  exports.loaderType = loaderType;
  exports.moduleRequire = Object.defineProperty(
    (id: string) => {
      required.push(id);
      const entry = table[id];
      if (!entry) return null;
      if (entry.factory) {
        ran.push(id);
        entry.factory = undefined;
        entry.factoryFinished = true;
      }
      return entry.factoryFinished ? entry.exports : null;
    },
    'm',
    {
      get: () =>
        Object.fromEntries(Object.keys(table).map((id) => [id, table[id]])),
    }
  );
  return { loader: exports, ran, required, clock };
}

const getter = () => true;
const hasLegacyGetter = (m: any) =>
  typeof m.Lid1X1MigrationUtils?.isLidMigrated === 'function';
const TOKENS = ['Lid1X1MigrationUtils', 'isLidMigrated'];

/** A module that has not run yet, with `code` as its source. */
const unrun = (code: string, exported: any = {}): Entry => ({
  factory: new Function(`return ${JSON.stringify(code)};`) as () => unknown,
  factoryFinished: false,
  exports: exported,
});

test('runs only the modules whose code names every token', () => {
  const f = fixture({
    WAWebOther: unrun('unrelated'),
    WAWebModernOnly: unrun('Lid1X1MigrationUtils isPureLidSyncDSession', {
      Lid1X1MigrationUtils: { isPureLidSyncDSession: getter },
    }),
    WAWebLegacy: unrun('Lid1X1MigrationUtils isLidMigrated', {
      Lid1X1MigrationUtils: { isLidMigrated: getter },
    }),
  });

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBe('WAWebLegacy');
  expect(f.ran).toEqual(['WAWebLegacy']);
});

test('checks modules WhatsApp already ran, running nothing', () => {
  const f = fixture({
    WAWebOther: unrun('unrelated'),
    WAWebRan: {
      factoryFinished: true,
      exports: { Lid1X1MigrationUtils: { isLidMigrated: getter } },
    },
  });

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBe('WAWebRan');
  expect(f.ran).toEqual([]);
});

test('skips modules whose code has not been fetched', () => {
  const f = fixture({ WAWebNotFetched: { factoryFinished: false } });

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBeNull();
  expect(f.required).toEqual([]);
});

test('keeps the registration order among the modules that match', () => {
  const legacy = () =>
    unrun('Lid1X1MigrationUtils isLidMigrated', {
      Lid1X1MigrationUtils: { isLidMigrated: getter },
    });
  const f = fixture({ WAWebFirst: legacy(), WAWebSecond: legacy() });

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBe('WAWebFirst');
});

test('a miss runs nothing and is remembered', () => {
  const f = fixture({
    WAWebOther: unrun('unrelated'),
    WAWebModernOnly: unrun('Lid1X1MigrationUtils isPureLidSyncDSession'),
  });

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBeNull();
  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBeNull();
  expect(f.ran).toEqual([]);
  expect(f.required).toEqual([]);
});

test('the known module is tried first', () => {
  const f = fixture({
    WAWebFirst: unrun('Lid1X1MigrationUtils isLidMigrated', {
      Lid1X1MigrationUtils: { isLidMigrated: getter },
    }),
    WAWebLid1X1MigrationGating: {
      factoryFinished: true,
      exports: { Lid1X1MigrationUtils: { isLidMigrated: getter } },
    },
  });

  expect(
    f.loader.searchIdInCode(
      hasLegacyGetter,
      TOKENS,
      'WAWebLid1X1MigrationGating'
    )
  ).toBe('WAWebLid1X1MigrationGating');
  expect(f.required).toEqual(['WAWebLid1X1MigrationGating']);
});

test('the legacy webpack loader keeps the plain search', () => {
  const f = fixture(
    {
      WAWebLegacy: {
        factoryFinished: true,
        exports: { Lid1X1MigrationUtils: { isLidMigrated: getter } },
      },
    },
    'webpack'
  );

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBe('WAWebLegacy');
});

test('a later search only checks modules that are new or got their code since', () => {
  const table: Record<string, Entry> = {
    WAWebRan: { factoryFinished: true, exports: { other: getter } },
    WAWebOther: unrun('unrelated'),
    WAWebPending: { factoryFinished: false },
  };
  const f = fixture(table);

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBeNull();
  expect(f.required).toEqual(['WAWebRan']);

  // After the miss expires, WhatsApp has fetched one module's code.
  f.clock.now += 60_000;
  table.WAWebPending = unrun('Lid1X1MigrationUtils isLidMigrated', {
    Lid1X1MigrationUtils: { isLidMigrated: getter },
  });
  f.required.length = 0;

  expect(f.loader.searchIdInCode(hasLegacyGetter, TOKENS)).toBe('WAWebPending');
  expect(f.required).toEqual(['WAWebPending']);
});
