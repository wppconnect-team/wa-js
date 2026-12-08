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
  editCollection as EditCollection,
  editProductCollection as EditProductCollection,
} from '../../whatsapp/functions';

/**
 * Edit a collection
 *
 * Current WhatsApp Web builds expose the collection mutations in a lazy
 * bundle, so this also loads the catalog management module on first use.
 *
 * @example
 * ```javascript
 * const myCatalog = await WPP.catalog.editCollection('565656589898', { name: 'New Name for collection', productsToAdd: ['5656523223'], productsToRemove: ['5656523232']});
 * ```
 *
 * @return Return collection edited
 */
interface paramsEditCollection {
  name?: string;
  productsToAdd?: string[];
  productsToRemove?: string[];
}
export async function editCollection(
  collectionId: string,
  params: paramsEditCollection
): Promise<any> {
  // WA >= 2.3000 ships the collection mutations in a lazy bundle.
  await loader.ensureLazyModule('WAWebProductCollectionsJob');

  const { sessionId } = new ProductCatalogSession(true);

  if (typeof EditProductCollection === 'function') {
    return await EditProductCollection(
      collectionId,
      params.name,
      params.productsToAdd || [],
      params.productsToRemove || [],
      `${sessionId}`
    );
  }

  return await EditCollection(
    collectionId,
    params.name,
    false,
    params.productsToAdd || [],
    params.productsToRemove || [],
    `${sessionId}`
  );
}
