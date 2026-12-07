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

interface Stubs {
  job?: {
    createCollection?: (...args: any[]) => any;
    deleteCollection?: (...args: any[]) => any;
    editCollection?: (...args: any[]) => any;
  };
  legacy?: {
    createCollection?: (...args: any[]) => any;
    deleteCollection?: (...args: any[]) => any;
    editCollection?: (...args: any[]) => any;
  };
}

/**
 * Loads one catalog collection action with a stubbed WhatsApp runtime, so the
 * test can assert which native implementation the action picked and how it
 * called it.
 */
function loadAction(file: string, stubs: Stubs = {}) {
  const ensured: string[] = [];
  const calls: { job: any[][]; legacy: any[][] } = { job: [], legacy: [] };

  const job = {
    createCollection: (...args: any[]) => {
      calls.job.push(args);
      return Promise.resolve({ id: 'job-collection', reviewStatus: 0 });
    },
    deleteCollection: (...args: any[]) => {
      calls.job.push(args);
      return Promise.resolve();
    },
    editCollection: (...args: any[]) => {
      calls.job.push(args);
      return Promise.resolve({ id: 'job-collection', reviewStatus: 0 });
    },
    ...stubs.job,
  };

  const legacy = {
    createCollection: (...args: any[]) => {
      calls.legacy.push(args);
      return Promise.resolve({ type: 'success' });
    },
    deleteCollection: (...args: any[]) => {
      calls.legacy.push(args);
      return Promise.resolve();
    },
    editCollection: (...args: any[]) => {
      calls.legacy.push(args);
      return Promise.resolve({ type: 'success' });
    },
    ...stubs.legacy,
  };

  class ProductCatalogSession {
    sessionId = 'session-1';

    constructor(_accidental?: boolean) {}
  }

  const sandbox: any = {
    exports: {},
    console,
    require(name: string) {
      if (name === '../../loader') {
        return {
          ensureLazyModule: (moduleId: string) => {
            ensured.push(moduleId);
            return Promise.resolve(true);
          },
        };
      }
      if (name === '../../whatsapp') {
        return { ProductCatalogSession };
      }
      if (name === '../../whatsapp/functions') {
        // Keys absent from the stub resolve to undefined, like the lazy
        // getters do when WhatsApp never registered the module.
        return {
          createProductCollection: stubs.job ? job.createCollection : undefined,
          deleteProductCollection: stubs.job ? job.deleteCollection : undefined,
          editProductCollection: stubs.job ? job.editCollection : undefined,
          createCollection: legacy.createCollection,
          deleteCollection: legacy.deleteCollection,
          editCollection: legacy.editCollection,
        };
      }
      throw new Error(`Unexpected dependency: ${name}`);
    },
  };

  runInNewContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, `../src/catalog/functions/${file}.ts`),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    sandbox
  );

  return { action: sandbox.exports, ensured, calls };
}

const jobStub = {};

test('createCollection loads the lazy bundle and passes the job input', async () => {
  const { action, ensured, calls } = loadAction('createCollection', {
    job: jobStub,
  });

  const result = await action.createCollection('My collection', ['p1', 'p2']);

  expect(ensured).toEqual(['WAWebProductCollectionsJob']);
  expect(calls.job).toEqual([
    [
      {
        catalogSessionId: 'session-1',
        name: 'My collection',
        productIds: ['p1', 'p2'],
      },
    ],
  ]);
  expect(calls.legacy).toHaveLength(0);
  expect(result.id).toBe('job-collection');
});

test('createCollection falls back to the legacy mutation on older builds', async () => {
  const { action, ensured, calls } = loadAction('createCollection');

  await action.createCollection('My collection', ['p1']);

  expect(ensured).toEqual(['WAWebProductCollectionsJob']);
  expect(calls.job).toHaveLength(0);
  expect(calls.legacy).toEqual([['My collection', ['p1'], 'session-1']]);
});

test('surfaces the catalog error thrown by the job', async () => {
  const { action } = loadAction('createCollection', {
    job: {
      createCollection: () => Promise.reject(new Error('not-enabled')),
    },
  });

  let error: any;

  try {
    await action.createCollection('My collection', []);
  } catch (caught) {
    error = caught;
  }

  expect(error).toBeInstanceOf(Error);
  expect(error.message).toBe('not-enabled');
});

test('deleteCollection uses the job signature', async () => {
  const { action, ensured, calls } = loadAction('deleteCollection', {
    job: jobStub,
  });

  const result = await action.deleteCollection('collection-1');

  expect(ensured).toEqual(['WAWebProductCollectionsJob']);
  expect(calls.job).toEqual([['collection-1', 'session-1']]);
  expect(result).toBe('Collection deleted sucessful');
});

test('editCollection uses the job argument order', async () => {
  const { action, calls } = loadAction('editCollection', { job: jobStub });

  await action.editCollection('collection-1', {
    name: 'Renamed',
    productsToAdd: ['a'],
    productsToRemove: ['b'],
  });

  expect(calls.job).toEqual([
    ['collection-1', 'Renamed', ['a'], ['b'], 'session-1'],
  ]);
});

test('editCollection keeps the legacy argument order on older builds', async () => {
  const { action, calls } = loadAction('editCollection');

  await action.editCollection('collection-1', { productsToAdd: ['a'] });

  expect(calls.job).toHaveLength(0);
  expect(calls.legacy).toEqual([
    ['collection-1', undefined, false, ['a'], [], 'session-1'],
  ]);
});
