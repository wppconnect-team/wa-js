/*!
 * Copyright 2024 WPPConnect Team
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

/**
 * Remove a product in cart
 *
 * @example
 * ```javascript
 * const cart = WPP.cart.remove('[number]@c.us', '6987301181294productId');
 * ```
 *
 * @category Cart
 */

import { WPPError } from '../../util';
import { CartModel, CartStore } from '../../whatsapp';
import { ensureCartActions } from '../../whatsapp/cartActions';
import { deleteProductFromCart } from '../../whatsapp/functions';

export async function remove(
  chatId: string,
  productId: string
): Promise<CartModel | undefined> {
  if (!chatId || !productId) {
    throw new WPPError(
      'send_required_params',
      `For update item in cart send chatId and productId`
    );
  }
  await ensureCartActions(['deleteProductFromCart']);
  await deleteProductFromCart(chatId, productId);
  return CartStore.findCart(chatId);
}
