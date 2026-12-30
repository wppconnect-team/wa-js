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

import { assertGetChat } from '../../assert';
import { WPPError } from '../../util';
import { MsgKey, MsgModel, Wid } from '../../whatsapp';
import { unscheduleMsgAction } from '../../whatsapp/functions';

export interface UnscheduleMessageOptions {
  /**
   * Log the unschedule as a user tap in WhatsApp's scheduled-message metrics.
   *
   * @default true
   */
  shouldLogTap?: boolean;
}

function normalizeScheduledMessageId(
  messageId: string | MsgKey | MsgModel,
  chatId: Wid
): string {
  let id = '';

  if (typeof messageId === 'string') {
    id = messageId;
  } else if (
    messageId &&
    typeof (messageId as any).id === 'object' &&
    (messageId as any).id !== null &&
    typeof (messageId as any).id.toString === 'function'
  ) {
    // MsgModel: use the full serialized key
    id = (messageId as any).id.toString();
  } else if (messageId && typeof (messageId as any).toString === 'function') {
    // MsgKey: the serialized key expected by WhatsApp
    id = (messageId as any).toString();
  }

  id = id.trim();

  let key: MsgKey | undefined;
  try {
    key = MsgKey.fromString(id);
  } catch {
    // Report invalid identifiers consistently whether parsing throws or fails.
  }

  if (!key?.id || !key.fromMe || !key.remote?.equals(chatId)) {
    throw new WPPError(
      'invalid_scheduled_message_id',
      'messageId must identify a message you scheduled in this chat',
      { messageId }
    );
  }

  return id;
}

/**
 * Cancel a scheduled message before WhatsApp posts it.
 *
 * @example
 * ```javascript
 * // Cancel using the id returned when the message was scheduled
 * const { id } = await WPP.chat.sendTextMessage('[number]@c.us', 'Hello', {
 *   scheduledTimestamp: new Date(Date.now() + 60 * 60 * 1000),
 * });
 * await WPP.chat.unscheduleMessage('[number]@c.us', id);
 * ```
 * @category Message
 */
export async function unscheduleMessage(
  chatId: string | Wid,
  messageId: string | MsgKey | MsgModel,
  options: UnscheduleMessageOptions = {}
): Promise<void> {
  const chat = assertGetChat(chatId);

  if (typeof unscheduleMsgAction !== 'function') {
    throw new WPPError(
      'scheduled_messages_not_available',
      'Scheduled messages are not available in this WhatsApp Web version'
    );
  }

  const id = normalizeScheduledMessageId(messageId, chat.id);
  await unscheduleMsgAction(chat.id, id, {
    shouldLogTap: options.shouldLogTap ?? true,
  });
}
