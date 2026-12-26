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

const KNOWN_MODULE_IDS = {
  addProductToCart: 'WAWebBizAddProductToCartAction',
  updateProductQuantityCart: 'WAWebBizUpdateProductQuantityCartAction',
  deleteProductFromCart: 'WAWebBizDeleteProductFromCartAction',
  updateCart: 'WAWebBizCartBridge',
};

/**
 * src/whatsapp/cartActions.ts over fictional WhatsApp modules that only exist
 * once the cart bundle has loaded, plus the public exports built on it.
 */
function cartActions({
  bundleLoads,
  alreadyLoaded = [],
  missing = [],
  evaluated = alreadyLoaded,
}: {
  /** Whether fetching the cart bundle works. */
  bundleLoads: boolean;
  /** Modules that are loaded before any cart call. */
  alreadyLoaded?: string[];
  /** Modules the cart bundle does not have. */
  missing?: string[];
  /** Registered modules that WhatsApp has already evaluated. */
  evaluated?: string[];
}) {
  const requests: string[] = [];
  const calls: Array<[string, unknown[]]> = [];
  const loaded = new Set(alreadyLoaded);
  const finished = new Set(evaluated);
  const evaluations: string[] = [];
  const action = (name: string, displayName?: string) =>
    Object.assign(
      async (...args: unknown[]) => {
        calls.push([name, args]);
        return `${name} done`;
      },
      displayName ? { displayName } : {}
    );
  const modules: Record<string, any> = {
    WAWebBizAddProductToCartAction: {
      addProductToCart: action('addProductToCart'),
    },
    WAWebBizUpdateProductQuantityCartAction: {
      default: action(
        'updateProductQuantityCart',
        'BizUpdateProductQuantityCartAction'
      ),
    },
    WAWebBizDeleteProductFromCartAction: {
      default: action(
        'deleteProductFromCart',
        'BizDeleteProductFromCartAction'
      ),
    },
    WAWebBizCartBridge: { updateCart: action('updateCart') },
  };
  for (const id of missing) delete modules[id];
  const actions = load('src/whatsapp/cartActions.ts', {
    '../loader': {
      isInjected: true,
      loaderType: 'meta',
      __debug: () => ({
        modulesMap: Object.fromEntries(
          [...loaded].map((id) => [id, { factoryFinished: finished.has(id) }])
        ),
      }),
      ensureLazyModule: async (id: string) => {
        if (!loaded.has(id)) {
          requests.push(id);
          // The cart bundle registers every cart module at once.
          if (bundleLoads) Object.keys(modules).forEach((m) => loaded.add(m));
        }
        if (loaded.has(id)) finished.add(id);
        return loaded.has(id);
      },
      loadModule: (id: string) => {
        if (!loaded.has(id)) return null;
        if (!finished.has(id)) evaluations.push(id);
        finished.add(id);
        return modules[id] ?? null;
      },
    },
    '../loader/knownModuleIds': { KNOWN_MODULE_IDS },
    '../util': { WPPError },
    './exportModule': {
      // The real search, reduced to what these modules need.
      exportModule(target: any, properties: any, condition: any) {
        for (const name of Object.keys(properties)) {
          Object.defineProperty(target, name, {
            configurable: true,
            get() {
              const id = [...loaded].find(
                (id) => modules[id] && condition(modules[id], id)
              );
              return id ? modules[id][properties[name]] : undefined;
            },
          });
        }
      },
    },
  });
  // Copy the getters, not their current values.
  const functions = Object.defineProperties(
    {},
    {
      ...Object.getOwnPropertyDescriptors(
        load('src/whatsapp/functions/addProductToCart.ts', {
          '../cartActions': actions,
        })
      ),
      ...Object.getOwnPropertyDescriptors(
        load('src/whatsapp/functions/updateCart.ts', {
          '../cartActions': actions,
        })
      ),
    }
  ) as any;
  return { actions, functions, modules, requests, calls, evaluations };
}

const NAMES = [
  'addProductToCart',
  'updateProductQuantityCart',
  'deleteProductFromCart',
  'updateCart',
];

test('reading the cart exports loads nothing', () => {
  const f = cartActions({ bundleLoads: true });

  for (const name of NAMES) {
    expect(typeof f.functions[name]).toBe('function');
  }
  expect(f.requests).toEqual([]);
});

test('reading a registered cart export does not evaluate its factory', async () => {
  const id = 'WAWebBizAddProductToCartAction';
  const f = cartActions({
    bundleLoads: true,
    alreadyLoaded: [id],
    evaluated: [],
  });

  const action = f.functions.addProductToCart;
  expect(f.requests).toEqual([]);
  expect(f.evaluations).toEqual([]);
  expect(await action('product')).toBe('addProductToCart done');
  expect(f.functions.addProductToCart).toBe(f.modules[id].addProductToCart);
});

test("the first call loads the cart bundle, then runs WhatsApp's function", async () => {
  const f = cartActions({ bundleLoads: true });

  expect(await f.functions.addProductToCart('product')).toBe(
    'addProductToCart done'
  );
  expect(f.requests).toEqual(['WAWebBizAddProductToCartAction']);
  expect(f.calls).toEqual([['addProductToCart', ['product']]]);
});

test("once the cart bundle is loaded, the exports are WhatsApp's own functions", async () => {
  const f = cartActions({ bundleLoads: true });
  await f.actions.ensureCartActions();

  expect(f.functions.addProductToCart).toBe(
    f.modules.WAWebBizAddProductToCartAction.addProductToCart
  );
  expect(f.functions.updateProductQuantityCart).toBe(
    f.modules.WAWebBizUpdateProductQuantityCartAction.default
  );
  expect(f.functions.deleteProductFromCart).toBe(
    f.modules.WAWebBizDeleteProductFromCartAction.default
  );
  expect(f.functions.updateCart).toBe(f.modules.WAWebBizCartBridge.updateCart);
});

test('a call rejects without reaching WhatsApp when the cart bundle fails to load', async () => {
  const f = cartActions({ bundleLoads: false });

  for (const name of NAMES) {
    expect(await errorCode(f.functions[name]('x'))).toBe(
      'cart_actions_unavailable'
    );
  }
  expect(f.calls).toEqual([]);
});

test('a call needs only the action it uses', async () => {
  const f = cartActions({
    bundleLoads: true,
    missing: ['WAWebBizUpdateProductQuantityCartAction'],
  });

  expect(await f.functions.updateCart('cart')).toBe('updateCart done');
  expect(await errorCode(f.functions.updateProductQuantityCart('x'))).toBe(
    'cart_actions_unavailable'
  );
});

test("an action's own module is fetched even when the bridge is already loaded", async () => {
  const f = cartActions({
    bundleLoads: true,
    alreadyLoaded: ['WAWebBizCartBridge'],
  });

  expect(await f.functions.addProductToCart('product')).toBe(
    'addProductToCart done'
  );
  expect(f.requests).toEqual(['WAWebBizAddProductToCartAction']);
});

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
  const shared = {
    '../../util': { WPPError, createWid: (id: string) => id },
    '../../whatsapp': { CartStore: { findCart: () => cart } },
    '../../whatsapp/cartActions': cartActions({ bundleLoads: false }).actions,
    '../../whatsapp/functions': functions,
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
    '../../whatsapp/enums': { SendMsgResult: { OK: 'OK' } },
    './': {},
  });

  expect(await errorCode(submit('1@c.us'))).toBe('cart_actions_unavailable');
  expect(changes).toEqual([]);
});
