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
import { EventEmitter2 } from 'eventemitter2';
import { readFileSync } from 'fs';
import * as path from 'path';
import { ModuleKind, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

function transpile(file: string) {
  return transpileModule(
    readFileSync(path.join(__dirname, '../src', file), 'utf8'),
    { compilerOptions: { module: ModuleKind.CommonJS } }
  ).outputText;
}

function mainLoadedFlag(cmd: any, bus: any) {
  const exports: any = {};

  runInNewContext(transpile('conn/functions/isMainLoaded.ts'), {
    exports,
    require(id: string) {
      if (id === '../../whatsapp') return { Cmd: cmd, BackendEventBus: bus };
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });

  return exports;
}

test('reads the flag from Cmd while the build still has it', () => {
  const loaded = mainLoadedFlag({ isMainLoaded: true }, {});
  const notLoaded = mainLoadedFlag({ isMainLoaded: false }, {});

  expect(loaded.isMainLoaded()).toBe(true);
  expect(notLoaded.isMainLoaded()).toBe(false);
});

test('falls back to the backend event bus when Cmd lost the flag', () => {
  const loaded = mainLoadedFlag({}, { isMainStreamReadyMd: true });
  const notLoaded = mainLoadedFlag({}, { isMainStreamReadyMd: false });

  expect(loaded.isMainLoaded()).toBe(true);
  expect(notLoaded.isMainLoaded()).toBe(false);
});

test('reports false when neither build exposes the flag', () => {
  const missingBus = mainLoadedFlag({}, undefined);
  const emptyBus = mainLoadedFlag({}, {});

  expect(missingBus.isMainLoaded()).toBe(false);
  expect(emptyBus.isMainLoaded()).toBe(false);
});

function mainLoadedEvent(isMainLoaded: () => boolean) {
  const internalEv = new EventEmitter2();
  const cmd = new EventEmitter2();
  const callbacks: Array<() => void> = [];
  const emitted: string[] = [];
  internalEv.onAny((event) => emitted.push(String(event)));

  runInNewContext(transpile('conn/events/registerMainLoadedEvent.ts'), {
    exports: {},
    require(id: string) {
      if (id === '../../eventEmitter') return { internalEv };
      if (id === '../../loader') {
        return {
          onInjected: (callback: () => void) => callbacks.push(callback),
        };
      }
      if (id === '../../whatsapp') return { Cmd: cmd };
      if (id === '../functions/isMainLoaded') return { isMainLoaded };
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });

  return {
    inject: () => callbacks[0](),
    cmd,
    emitted,
  };
}

test('emits immediately when the page was loaded before the injection', () => {
  const f = mainLoadedEvent(() => true);

  f.inject();

  expect(f.emitted).toEqual(['conn.main_loaded']);
});

test('waits for the native main stream readiness on a fresh page', async () => {
  const f = mainLoadedEvent(() => false);

  f.inject();
  expect(f.emitted).toEqual([]);

  f.cmd.emit('main_stream_mode_ready_from_bridge');
  await Promise.resolve();

  expect(f.emitted).toEqual(['conn.main_loaded']);
});

test('still understands the legacy event and never emits twice', async () => {
  const f = mainLoadedEvent(() => false);

  f.inject();
  f.cmd.emit('main_loaded');
  f.cmd.emit('main_stream_mode_ready_from_bridge');
  await Promise.resolve();

  expect(f.emitted).toEqual(['conn.main_loaded']);
});
