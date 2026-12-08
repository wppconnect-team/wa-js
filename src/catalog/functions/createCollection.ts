/*!
 * Copyright 2022 WPPConnect Team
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

import * as loader from '../../loader';
import { ProductCatalogSession } from '../../whatsapp';
import {
  createCollection as CreateCollection,
  createProductCollection as CreateProductCollection,
} from '../../whatsapp/functions';

/**
 * Create new collection
 *
 * Current WhatsApp Web builds expose the collection mutations in a lazy
 * bundle, so this also loads the catalog management module on first use. The
 * returned collection is the one WhatsApp stored (`id` and `reviewStatus`).
 *
 * A rejected promise means WhatsApp refused the request; the catalog errors
 * (`not-enabled`, sanctions, auth) are thrown by WhatsApp itself, so callers no
 * longer have to inspect a result object to notice them.
 *
 * @example
 * ```javascript
 * const myCatalog = await WPP.catalog.createCollection('Collection Name', ['565656589898']);
 * ```
 *
 * @return The collection created by WhatsApp
 */
export async function createCollection(
  collectionName: string,
  productsId: string[]
): Promise<any> {
  // WA >= 2.3000 ships the collection mutations in a lazy bundle.
  await loader.ensureLazyModule('WAWebProductCollectionsJob');

  const { sessionId } = new ProductCatalogSession(true);

  if (typeof CreateProductCollection === 'function') {
    return await CreateProductCollection({
      catalogSessionId: `${sessionId}`,
      name: collectionName,
      productIds: productsId || [],
    });
  }

  return await CreateCollection(collectionName, productsId, `${sessionId}`);
}
