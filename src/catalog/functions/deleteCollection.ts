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
  deleteCollection as DeleteCollection,
  deleteProductCollection as DeleteProductCollection,
} from '../../whatsapp/functions';

/**
 * Delete a collection
 *
 * Current WhatsApp Web builds expose the collection mutations in a lazy
 * bundle, so this also loads the catalog management module on first use.
 *
 * @example
 * ```javascript
 * await WPP.catalog.deleteCollection("377095767832354");
 * ```
 *
 * @return Return sucess or error
 */
export async function deleteCollection(collectionId: string): Promise<any> {
  // WA >= 2.3000 ships the collection mutations in a lazy bundle.
  await loader.ensureLazyModule('WAWebProductCollectionsJob');

  const { sessionId } = new ProductCatalogSession(true);

  if (typeof DeleteProductCollection === 'function') {
    await DeleteProductCollection(collectionId, `${sessionId}`);
  } else {
    await DeleteCollection(collectionId, `${sessionId}`);
  }

  return 'Collection deleted sucessful';
}
