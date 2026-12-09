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

import { createWid } from '../../util';
import { MsgKey, Wid } from '../../whatsapp';
import { getReactions as GetReaction } from '../../whatsapp/functions';

export interface ReactionEntry {
  id: MsgKey;
  msgId: MsgKey;
  orphan: number;
  reactionText: string;
  read: boolean;
  /** The user who reacted. */
  senderUserJid: Wid;
  /**
   * Same value as {@link ReactionEntry.senderUserJid}.
   *
   * Historical name kept so existing callers keep working; prefer
   * `senderUserJid`.
   */
  sender: Wid;
  timestamp: number;
}

export interface ReactionGroup {
  aggregateEmoji: string;
  hasReactionByMe: boolean;
  senders: ReactionEntry[];
}

export interface GetReactionsResult {
  /** Only present when the logged in account reacted to the message. */
  reactionByMe?: ReactionEntry;
  reactions: ReactionGroup[];
}

/**
 * Get all reactions in a message
 * @example
 * ```javascript
 * WPP.chat.getReactions('true_[number]@c.us_ABCDEF');
 * ```
 * @category Chat
 */

export async function getReactions(msgId: string): Promise<GetReactionsResult> {
  const reactions = await GetReaction(msgId);

  const toEntry = (e: any): ReactionEntry => {
    const sender = createWid(e.senderUserJid)!;

    return {
      id: e.msgKey as MsgKey,
      msgId: e.parentMsgKey as MsgKey,
      orphan: e.orphan as number,
      reactionText: e.reactionText as string,
      read: e.read as boolean,
      senderUserJid: sender,
      sender,
      timestamp: e.timestamp as number,
    };
  };

  const returnData: ReactionGroup[] = [];
  for (const d of reactions.reactions) {
    returnData.push({
      aggregateEmoji: d.aggregateEmoji,
      hasReactionByMe: d.hasReactionByMe,
      senders: d.senders.map(toEntry),
    });
  }

  return {
    reactionByMe: reactions.reactionByMe
      ? toEntry(reactions.reactionByMe)
      : undefined,
    reactions: returnData,
  };
}
