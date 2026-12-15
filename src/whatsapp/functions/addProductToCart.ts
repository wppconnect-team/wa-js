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

import { exportCartAction } from '../cartActions';
import { ProductModel } from '../models';

/**
 * Always a function: loads WhatsApp's cart bundle on first call and rejects
 * with `cart_actions_unavailable` if the action is not available.
 */
export declare function addProductToCart(product: ProductModel): Promise<{
  newCount: number;
  status: 'SUCCESS' | 'QUANTITY_LIMIT_REACHED';
  totalCartCount: number;
}>;

/** Always a function, see {@link addProductToCart}. */
export declare function updateProductQuantityCart(
  product: ProductModel,
  quantity: number
): Promise<any>;

/** Always a function, see {@link addProductToCart}. */
export declare function deleteProductFromCart(
  chatId: string,
  productId: string
): Promise<any>;

exportCartAction(exports, 'addProductToCart');
exportCartAction(exports, 'updateProductQuantityCart');
exportCartAction(exports, 'deleteProductFromCart');
