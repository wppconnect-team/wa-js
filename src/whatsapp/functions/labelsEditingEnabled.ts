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

import { loadModule } from '../../loader';

/**
 * Gone from every published version since WA 2.3000.1050308434.
 *
 * @whatsapp WAWebListsLabelGatingUtils
 */
export declare function labelsEditingEnabled(): boolean;

// Read it from the module that keeps its sibling gates instead of searching
// for it: looking for a missing function loads every WhatsApp module.
// TODO: remove when 2.3000.1049214511 is no longer available in wa-version/html
Object.defineProperty(exports, 'labelsEditingEnabled', {
  enumerable: true,
  configurable: true,
  get: () => {
    try {
      return loadModule('WAWebListsLabelGatingUtils')?.labelsEditingEnabled;
    } catch (_error) {
      // The webpack loader throws for a module id it does not know.
      return undefined;
    }
  },
});
