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

import { WPPError } from '../util';
import { ChatModel } from '../whatsapp';
import {
  isScheduledMediaAvailableForChat,
  isScheduledMessagesAvailableForChat,
} from '../whatsapp/functions';

function getChatIdString(chat: ChatModel): string {
  const id: any = chat?.id;

  if (typeof id === 'string') {
    return id;
  }
  if (typeof id?.toString === 'function') {
    return id.toString();
  }
  return '';
}

function isUnsupportedScheduledChat(chat: ChatModel): boolean {
  const id: any = chat?.id;
  const idString = getChatIdString(chat);

  if (!idString || chat?.isNewsletter === true) {
    return true;
  }

  for (const method of [
    'isNewsletter',
    'isBot',
    'isBroadcast',
    'isStatus',
    'isStatusV3',
  ] as const) {
    if (typeof id?.[method] === 'function' && id[method]()) {
      return true;
    }
  }

  if (typeof id?.isUser === 'function' || typeof id?.isGroup === 'function') {
    const isUser = typeof id.isUser === 'function' ? id.isUser() : false;
    const isGroup = typeof id.isGroup === 'function' ? id.isGroup() : false;
    return !isUser && !isGroup;
  }

  const at = idString.lastIndexOf('@');
  const server = at >= 0 ? idString.slice(at + 1).toLowerCase() : '';

  return server !== 'c.us' && server !== 'lid' && server !== 'g.us';
}

/**
 * Scheduled messages are only available in individual chats and groups when
 * WhatsApp Web's scheduled-message feature is enabled for the account/chat.
 * Media also requires WhatsApp Web's photo/video scheduling flag.
 */
export function assertScheduledMessageAvailable(
  chat: ChatModel,
  media = false
): void {
  if (isUnsupportedScheduledChat(chat)) {
    throw new WPPError(
      'scheduled_message_chat_not_supported',
      'Messages can only be scheduled in individual chats and groups'
    );
  }

  const isAvailable = media
    ? isScheduledMediaAvailableForChat
    : isScheduledMessagesAvailableForChat;

  if (typeof isAvailable !== 'function') {
    throw new WPPError(
      'scheduled_messages_not_available',
      'Scheduled messages are not available in this WhatsApp Web version'
    );
  }

  if (!isAvailable(chat)) {
    throw new WPPError(
      'scheduled_messages_not_available_for_chat',
      'Scheduled messages are not available for this chat'
    );
  }
}

export function assertSchedulableText(message: {
  type?: string;
  body?: unknown;
}): void {
  if (message.type !== 'chat') {
    throw new WPPError(
      'scheduled_message_type_not_supported',
      'Only text, image and video messages can be scheduled',
      { type: message.type }
    );
  }

  if (typeof message.body !== 'string' || message.body.trim() === '') {
    throw new WPPError(
      'scheduled_message_empty_text',
      'Scheduled text cannot be empty'
    );
  }
}

export function assertSchedulableMedia(
  type: string,
  options: { isViewOnce?: boolean; buttons?: unknown }
): void {
  if (type !== 'image' && type !== 'video') {
    throw new WPPError(
      'scheduled_message_type_not_supported',
      'Only text, image and video messages can be scheduled',
      { type }
    );
  }

  if (options.isViewOnce) {
    throw new WPPError(
      'scheduled_message_view_once_not_supported',
      'View once media cannot be scheduled'
    );
  }

  if (
    options.buttons &&
    (!Array.isArray(options.buttons) || options.buttons.length > 0)
  ) {
    throw new WPPError(
      'scheduled_message_type_not_supported',
      'Only text, image and video messages can be scheduled',
      { type: 'buttons' }
    );
  }
}
