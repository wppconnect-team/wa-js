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

import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import * as path from 'path';
import { ModuleKind, transpileModule } from 'typescript';
import { createContext, runInContext } from 'vm';

function wid(id: string) {
  return { _serialized: id, toString: () => id };
}

function reactionEntry(senderId: string, reactionText = '👍') {
  return {
    msgKey: `entry-${senderId}`,
    parentMsgKey: 'parent-key',
    reactionText,
    read: false,
    senderUserJid: senderId,
    orphan: 0,
    timestamp: 1,
  };
}

function reactionsApi(native: Record<string, unknown>) {
  const exports: any = {};
  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/chat/functions/getReactions.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    createContext({
      exports,
      require(id: string) {
        if (id === '../../util')
          return {
            createWid: (value: any) =>
              value == null ? undefined : wid(String(value)),
          };
        if (id === '../../whatsapp/functions') {
          return { getReactions: async () => native };
        }
        if (id === '../../whatsapp') return {};
        throw new Error(`Unexpected dependency: ${id}`);
      },
    })
  );
  return exports.getReactions as (msgId: string) => Promise<any>;
}

test('every sender entry carries the documented senderUserJid', async () => {
  const getReactions = reactionsApi({
    reactionByMe: null,
    reactions: [
      {
        aggregateEmoji: '👍',
        hasReactionByMe: false,
        senders: [reactionEntry('111@c.us'), reactionEntry('222@c.us')],
      },
    ],
  });

  const result = await getReactions('true_111@c.us_KEY');

  const senders = result.reactions[0].senders;
  expect(senders).toHaveLength(2);
  expect(senders.map((s: any) => s.senderUserJid?._serialized)).toEqual([
    '111@c.us',
    '222@c.us',
  ]);
  for (const sender of senders) {
    expect(sender.senderUserJid).toBe(sender.sender);
  }
});

test('reactionByMe exposes the same field names as a sender entry', async () => {
  const getReactions = reactionsApi({
    reactionByMe: reactionEntry('333@c.us'),
    reactions: [],
  });

  const { reactionByMe } = await getReactions('true_111@c.us_KEY');

  expect(reactionByMe.senderUserJid._serialized).toBe('333@c.us');
  expect(reactionByMe.sender).toBe(reactionByMe.senderUserJid);
  expect(reactionByMe.reactionText).toBe('👍');
});

test('reactionByMe stays undefined when the account did not react', async () => {
  const getReactions = reactionsApi({ reactionByMe: null, reactions: [] });

  const result = await getReactions('true_111@c.us_KEY');

  expect(result.reactionByMe).toBeUndefined();
  expect(result.reactions).toEqual([]);
});
