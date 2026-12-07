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

const source = transpileModule(
  readFileSync(path.join(__dirname, '../src/loader/index.ts'), 'utf8'),
  { compilerOptions: { module: ModuleKind.CommonJS } }
).outputText;

for (const useFallback of [false, true]) {
  test(`Meta startup keeps its timers after page replacement (fallback: ${useFallback})`, async () => {
    let now = 0;
    let tickInterval: (() => void) | undefined;
    let readyCalled = false;
    const originalClears: number[] = [];
    const replacedCalls: string[] = [];
    const listeners = new Map<string, () => void>();
    const modulesMap = { WAWebUserPrefsMeUser: {} };
    const sandbox = {
      exports: {
        injectLoader: () => {},
        onReady: (_listener: () => void) => {},
        isInjected: false,
        isReady: false,
        isFullReady: false,
      },
      Date: { now: () => now },
      setTimeout(callback: () => void, delay: number) {
        if (delay !== 60_000) {
          queueMicrotask(() => {
            now += delay;
            callback();
          });
        }
        return 1;
      },
      setInterval(callback: () => void) {
        tickInterval = callback;
        return 2;
      },
      clearInterval(timer: number) {
        originalClears.push(timer);
      },
      importNamespace: () => ({}),
      ErrorGuard: { skipGuardGlobal() {} },
      require(id: string): any {
        if (id === 'debug') return () => () => {};
        if (id === '../eventEmitter') {
          return {
            internalEv: {
              waitFor: () => Promise.resolve(),
              on: (event: string, listener: () => void) => {
                listeners.set(event, listener);
              },
              emitAsync: async (event: string) => listeners.get(event)?.(),
            },
          };
        }
        if (id === './blacklist' || id === './lazyModules') return {};
        throw Error(`Unexpected dependency ${id}`);
      },
    };
    const page = Object.assign(sandbox, { self: sandbox, window: sandbox });
    if (useFallback) {
      Object.defineProperty(page, '__d', {
        configurable: false,
        writable: true,
      });
    }

    runInNewContext(source, page);
    page.exports.onReady(() => {
      readyCalled = true;
    });

    page.setTimeout = () => {
      replacedCalls.push('setTimeout');
      return 3;
    };
    page.setInterval = () => {
      replacedCalls.push('setInterval');
      return 4;
    };
    page.clearInterval = () => {
      replacedCalls.push('clearInterval');
    };
    page.exports.injectLoader();
    page.require = () => ({ modulesMap });
    Reflect.set(page, '__d', () => {});

    if (useFallback) tickInterval?.();
    await expect
      .poll(() => page.exports.isFullReady, { timeout: 1000 })
      .toBe(true);
    tickInterval?.();

    expect(page.exports.isInjected).toBe(true);
    expect(page.exports.isReady).toBe(true);
    expect(readyCalled).toBe(true);
    expect(originalClears).toEqual([2]);
    expect(replacedCalls).toEqual([]);
  });
}
