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

import { assertWid } from '../../assert';
import {
  ChatModel,
  ChatStore,
  lidPnCache,
  NewsletterStore,
  Wid,
} from '../../whatsapp';

/**
 * Find a chat by id
 *
 * Chats of accounts migrated to a LID are stored under the `@lid` id, so a
 * phone number lookup also checks the LID WhatsApp knows for that number.
 *
 * @category Chat
 */
export function get(chatId: string | Wid): ChatModel | undefined {
  const wid = assertWid(chatId);

  if (wid.server === 'newsletter') {
    return NewsletterStore.get(wid);
  }

  const chat = ChatStore.get(wid);

  if (chat) {
    return chat;
  }

  if (!wid.isUser() || wid.isLid()) {
    return undefined;
  }

  try {
    const lidWid = lidPnCache.getCurrentLid(wid);

    return lidWid ? ChatStore.get(lidWid) : undefined;
  } catch {
    // WhatsApp Web builds without a LID cache can not resolve the number
    return undefined;
  }
}
