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

import { exportModule } from '../exportModule';

export interface CreateCollectionInput {
  catalogSessionId: string;
  name: string;
  productIds: string[];
}

export interface CollectionResult {
  id: string;
  reviewStatus: any;
}

/**
 * Current catalog collection job.
 *
 * The low level `WAWebBizCatalogManagement*Collection` mutations only accept a
 * raw GraphQL input, while this job builds the input, updates the catalog
 * stores and returns the collection model. On WA >= 2.3000 it also ships in a
 * lazy bundle, so callers must run `loader.ensureLazyModule` first.
 *
 * @whatsapp 2.3000.1057683895
 */
export declare function createProductCollection(
  input: CreateCollectionInput
): Promise<CollectionResult | undefined>;

export declare function deleteProductCollection(
  collectionId: string,
  catalogSessionId: string
): Promise<void>;

export declare function editProductCollection(
  collectionId: string,
  name: string | undefined,
  productsToAdd: string[],
  productsToRemove: string[],
  catalogSessionId: string
): Promise<CollectionResult | undefined>;

exportModule(
  exports,
  {
    createProductCollection: 'createCollection',
    deleteProductCollection: 'deleteCollection',
    editProductCollection: 'editCollection',
  },
  (m) => m.createCollection && m.deleteCollection && m.editCollection
);
