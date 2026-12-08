/*!
 * Copyright 2023 WPPConnect Team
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

import { ChatModel, ContactStore, functions, Wid } from '../../whatsapp';

/**
 * Get all commons groups for the contact
 *
 * Your own contact has no common groups to compare, and a group id is not a
 * contact, so both resolve to an empty list instead of throwing.
 *
 * @example
 * ```javascript
 * const groups_ids = await WPP.contact.getCommonGroups('[number]@c.us');
 * ```
 *
 * @category Contact
 */
export async function getCommonGroups(wid: Wid | string): Promise<Wid[]> {
  const contact = ContactStore.get(wid);

  if (!contact || !contact.id.isUser()) {
    return [];
  }

  const groups: {
    getModelsArray(): ChatModel[];
  } | null = await functions.findCommonGroups(contact);

  /**
   * WhatsApp answers with no collection for your own contact: there is no
   * second account to compare the groups with.
   */
  if (!groups) {
    return [];
  }

  return groups.getModelsArray().map((g) => g.id);
}
