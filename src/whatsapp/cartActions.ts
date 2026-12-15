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

import { ensureLazyModule, loadModule } from '../loader';
import { KNOWN_MODULE_IDS } from '../loader/knownModuleIds';
import { WPPError } from '../util';
import { exportModule } from './exportModule';

export type CartAction =
  | 'addProductToCart'
  | 'updateProductQuantityCart'
  | 'deleteProductFromCart'
  | 'updateCart';

const CART_ACTIONS: CartAction[] = [
  'addProductToCart',
  'updateProductQuantityCart',
  'deleteProductFromCart',
  'updateCart',
];

/** WhatsApp's own cart actions, found like any other export. */
const native: { [name in CartAction]?: (...args: any[]) => any } = {};

exportModule(
  native,
  { addProductToCart: 'addProductToCart' },
  (m) => m.addProductToCart
);
exportModule(native, { updateProductQuantityCart: 'default' }, (m) =>
  m.default?.displayName?.includes('BizUpdateProductQuantityCartAction')
);
exportModule(native, { deleteProductFromCart: 'default' }, (m) =>
  m.default?.displayName?.includes('BizDeleteProductFromCartAction')
);
exportModule(native, { updateCart: 'updateCart' }, (m) => m.updateCart);

/**
 * Load the cart actions a caller needs, or throw before anything is changed or
 * sent. Each action's own module is requested: the bridge alone can arrive with
 * another bundle, without the actions.
 */
export async function ensureCartActions(
  names: CartAction[] = CART_ACTIONS
): Promise<void> {
  // One after the other: the first fetches the cart bundle, which registers
  // the rest, so they return at once.
  for (const name of names) {
    await ensureLazyModule(KNOWN_MODULE_IDS[name]);
  }
  if (names.some((name) => typeof native[name] !== 'function')) {
    throw new WPPError(
      'cart_actions_unavailable',
      'The native cart actions are not available'
    );
  }
}

/** Whether the module an action is known to live in has loaded. Runs nothing. */
function isLoaded(name: CartAction): boolean {
  try {
    return loadModule(KNOWN_MODULE_IDS[name]) != null;
  } catch (_error) {
    return false;
  }
}

/** Stand-ins that load WhatsApp's cart bundle before their first call. */
const onDemand = {} as { [name in CartAction]: (...args: any[]) => any };
for (const name of CART_ACTIONS) {
  onDemand[name] = async function (this: unknown, ...args: any[]) {
    await ensureCartActions([name]);
    return native[name]!.apply(this, args);
  };
}

/**
 * Export a cart action that WhatsApp only loads when a cart opens. Reading it
 * runs and loads nothing: it is WhatsApp's own function once the cart bundle
 * has loaded, and until then a stand-in that loads the bundle when called.
 * The export is therefore always a function; whether the action is available
 * shows when it is called, as a `cart_actions_unavailable` rejection.
 */
export function exportCartAction(exports: any, name: CartAction): void {
  Object.defineProperty(exports, name, {
    enumerable: true,
    configurable: true,
    get: () => (isLoaded(name) && native[name]) || onDemand[name],
  });
}
