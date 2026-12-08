/*!
 * Copyright 2021 WPPConnect Team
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

import { internalEv } from '../../eventEmitter';
import * as loader from '../../loader';
import { ChatStore, MsgModel, MsgStore } from '../../whatsapp';
import { getQuotedMsgObj } from '../../whatsapp/functions';
import { getQuotedMsgKey } from '../functions/';

loader.onLoggedIn(() => register());

type FutureproofPlaceholder = MsgModel & {
  parentMsgKey?: unknown;
  futureproofParams?: unknown;
};

/**
 * A message type the current client cannot decode yet is stored by WhatsApp as
 * an empty `unknown` futureproof envelope attached to its parent message. It is
 * re-parsed in place once the payload is understood, so the real message arrives
 * separately or replaces this row.
 *
 * Emitting the envelope exposes a second, empty `chat.new_message` for a message
 * the user already received (wppconnect#2805). Standalone unknown messages are
 * kept, because they are not attached to another message.
 *
 * @internal
 */
function isFutureproofPlaceholder(msg: MsgModel): boolean {
  const placeholder = msg as FutureproofPlaceholder;

  return (
    msg.type === 'unknown' &&
    !!placeholder.parentMsgKey &&
    !!placeholder.futureproofParams
  );
}

/**
 * Shared new-message handling: attach the quoted message data and re-emit the
 * message once its payload is readable, waiting for decryption when WhatsApp
 * still delivered ciphertext.
 *
 * @internal
 */
function emitNewMessage(msg: MsgModel) {
  queueMicrotask(async () => {
    msg = await addAttributesMsg(msg);

    if (msg.type === 'ciphertext') {
      msg.once('change:type', () => {
        queueMicrotask(() => {
          internalEv.emit('chat.new_message', msg);
        });
      });
    }

    internalEv.emit('chat.new_message', msg);
  });
}

function register() {
  MsgStore.on('add', (msg: MsgModel) => {
    if (msg.isNewMsg) {
      if (isFutureproofPlaceholder(msg)) {
        /**
         * Hold the envelope until WhatsApp resolves it, then run the same
         * handling as any other new message: the resolved payload may itself
         * still be ciphertext, so quoted data and decryption must stay covered.
         */
        const emitWhenResolved = () => {
          if (msg.type === 'unknown') {
            return;
          }

          msg.off('change:type', emitWhenResolved);
          emitNewMessage(msg);
        };

        msg.on('change:type', emitWhenResolved);

        return;
      }

      emitNewMessage(msg);
    }
  });

  if (typeof MsgModel.prototype.chat === 'undefined') {
    Object.defineProperty(MsgModel.prototype, 'chat', {
      get: function () {
        return ChatStore.get(this.id?.fromMe ? this.to : this.from);
      },
      configurable: true,
    });
  }

  if (typeof MsgModel.prototype.isGroupMsg === 'undefined') {
    Object.defineProperty(MsgModel.prototype, 'isGroupMsg', {
      get: function () {
        return this?.chat?.id?.isGroup();
      },
      configurable: true,
    });
  }

  if (typeof MsgModel.prototype.quotedMsgId === 'undefined') {
    Object.defineProperty(MsgModel.prototype, 'quotedMsgId', {
      get: function () {
        const quotedMsgId = getQuotedMsgKey(this);

        return quotedMsgId;
      },
      configurable: true,
    });
  }
}

async function addAttributesMsg(msg: any): Promise<MsgModel> {
  /**
   * @todo, remove this
   */
  if (!(typeof msg.quotedStanzaID === 'undefined')) {
    const quotedMsg = getQuotedMsgObj(msg);
    if (!quotedMsg) return msg;
    Object.defineProperties(msg, {
      _quotedMsgObj: {
        value: quotedMsg,
        writable: false,
      },
      // Fixed quotedMsgId when receive messages from @lid
      quotedMsgId: {
        value: quotedMsg.id,
        writable: false,
      },
    });
  }
  return msg;
}
