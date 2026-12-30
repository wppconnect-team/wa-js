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
import { ChatModel } from '../models';

/**
 * Whether the current account can schedule text messages in this chat.
 *
 * @whatsapp WAWebIsScheduledMessagesAvailableForChat
 */
export declare function isScheduledMessagesAvailableForChat(
  chat: ChatModel
): boolean;

/**
 * Whether the current account can schedule image/video messages in this chat.
 *
 * @whatsapp WAWebIsScheduledMessagesAvailableForChat
 */
export declare function isScheduledMediaAvailableForChat(
  chat: ChatModel
): boolean;

exportModule(
  exports,
  {
    isScheduledMessagesAvailableForChat: 'isScheduledMessagesAvailableForChat',
  },
  (m) => typeof m.isScheduledMessagesAvailableForChat === 'function'
);

exportModule(
  exports,
  {
    isScheduledMediaAvailableForChat: 'isScheduledMediaAvailableForChat',
  },
  (m) => typeof m.isScheduledMediaAvailableForChat === 'function'
);
