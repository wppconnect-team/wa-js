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
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

function load(file: string, dependencies: Record<string, any>) {
  const exports: any = {};
  runInNewContext(
    transpileModule(readFileSync(path.join(__dirname, '..', file), 'utf8'), {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2017,
      },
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

class WPPError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The promise comes from another realm, where `expect().rejects` can't read it. */
const errorCode = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error) => error.code
  );

/** The cart functions when WhatsApp's cart bundle failed to load. */
function withoutCartBundle() {
  const changes: string[] = [];
  const cart = {
    cartItemCollection: { length: 1, reset: () => changes.push('reset') },
    set: () => changes.push('set'),
    trigger: () => changes.push('trigger'),
  };
  const functions = {
    createOrder: async () => changes.push('order'),
    addAndSendMsgToChat: async () => changes.push('sent'),
  };
  const ensure = load('src/cart/ensureCartActions.ts', {
    '../loader': { ensureLazyModule: async () => false },
    '../util': { WPPError },
    '../whatsapp/functions': functions,
  });
  const shared = {
    '../../util': { WPPError, createWid: (id: string) => id },
    '../../whatsapp': { CartStore: { findCart: () => cart } },
    '../../whatsapp/functions': functions,
    '../ensureCartActions': ensure,
  };
  return { changes, shared };
}

test('clear rejects without touching the cart when its bundle fails to load', async () => {
  const { changes, shared } = withoutCartBundle();
  const { clear } = load('src/cart/functions/clear.ts', shared);

  expect(await errorCode(clear('1@c.us'))).toBe('cart_actions_unavailable');
  expect(changes).toEqual([]);
});

test('submit rejects without sending the order when the cart bundle fails to load', async () => {
  const { changes, shared } = withoutCartBundle();
  const { submit } = load('src/cart/functions/submit.ts', {
    ...shared,
    '../../assert': { assertFindChat: async () => ({ id: '1@c.us' }) },
    '../../chat': {},
    '../../conn': { getMyUserId: () => undefined },
    './': {},
  });

  expect(await errorCode(submit('1@c.us'))).toBe('cart_actions_unavailable');
  expect(changes).toEqual([]);
});
