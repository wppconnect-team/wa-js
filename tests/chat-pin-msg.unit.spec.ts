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
import { compare } from 'compare-versions';
import { readFileSync } from 'fs';
import * as path from 'path';
import { ModuleKind, transpileModule } from 'typescript';
import { createContext, runInContext } from 'vm';

const PIN_STATE = { INVALID: 0, PIN: 1, UNPIN: 2 };
const PinExpiryDurationOption = {
  FiveSeconds: 'FiveSeconds',
  FifteenSeconds: 'FifteenSeconds',
  OneMinute: 'OneMinute',
  OneDay: 'OneDay',
  SevenDays: 'SevenDays',
  ThirtyDays: 'ThirtyDays',
};

class WPPError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message);
  }
}

function pinApi(
  version: string,
  native: (...args: unknown[]) => Promise<unknown>
) {
  const msg = {
    id: {
      remote: '123@c.us',
      toString: () => 'true_123@c.us_ABCDEF',
    },
    ack: 1,
    type: 'chat',
    isNotification: false,
    isViewOnce: false,
  };
  const chat = {
    id: { isNewsletter: () => false, isGroup: () => false },
  };
  const exports: {
    pinMsg?: (
      msgId: string,
      pin?: boolean,
      duration?: string
    ) => Promise<{ message: unknown; pinned: boolean; result: unknown }>;
  } = {};
  const context = createContext({
    exports,
    console,
    require(id: string) {
      if (id === 'compare-versions') return { compare };
      if (id === '../../assert') return { assertGetChat: () => chat };
      if (id === '../../util') return { WPPError };
      if (id === '../../whatsapp') {
        return { PinInChatStore: { getByParentMsgKey: () => undefined } };
      }
      if (id === '../../whatsapp/enums') {
        return {
          ACK: { SENT: 1 },
          MSG_TYPE: { REVOKED: 'revoked' },
          PIN_STATE,
          PinExpiryDurationOption,
          SendMsgResult: { OK: 'OK' },
        };
      }
      if (id === '../../whatsapp/contants') {
        return { SANITIZED_VERSION_STR: version };
      }
      if (id === '../../whatsapp/functions') {
        return { sendPinInChatMsg: native };
      }
      if (id === './getMessageById') {
        return { getMessageById: async () => msg };
      }
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });
  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/chat/functions/pinMsg.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    context
  );
  return { msg, pinMsg: exports.pinMsg! };
}

for (const version of ['2.3000.1048844063', '2.3000.1052198210']) {
  test(`pins with the positional API on ${version}`, async () => {
    const calls: unknown[][] = [];
    const api = pinApi(version, async (...args) => {
      calls.push(args);
      return { messageSendResult: 'OK' };
    });

    const pinned = await api.pinMsg('true_123@c.us_ABCDEF', true, 'OneDay');
    const unpinned = await api.pinMsg('true_123@c.us_ABCDEF', false);

    expect(calls).toEqual([
      [api.msg, PIN_STATE.PIN, 'OneDay'],
      [api.msg, PIN_STATE.UNPIN, undefined],
    ]);
    expect(pinned.pinned).toBe(true);
    expect(unpinned.pinned).toBe(false);
  });
}

for (const version of ['2.3000.1052238679', '2.3000.1056409569', '2.3001.1']) {
  test(`pins with the options object on ${version}`, async () => {
    const calls: unknown[][] = [];
    const api = pinApi(version, async (...args) => {
      calls.push(args);
      // The new native action destructures its only argument; the old
      // positional call made getChat(undefined) throw, which was the bug.
      const options = args[0] as { msg?: { id: unknown } };
      if (args.length !== 1 || !options.msg) {
        throw new TypeError(
          "Cannot read properties of undefined (reading 'id')"
        );
      }
      return { messageSendResult: 'OK' };
    });

    const pinned = await api.pinMsg('true_123@c.us_ABCDEF');
    const unpinned = await api.pinMsg('true_123@c.us_ABCDEF', false);

    expect(calls).toEqual([
      [
        {
          msg: api.msg,
          pinType: PIN_STATE.PIN,
          pinExpiryDurationOption: 'SevenDays',
        },
      ],
      [
        {
          msg: api.msg,
          pinType: PIN_STATE.UNPIN,
          pinExpiryDurationOption: undefined,
        },
      ],
    ]);
    expect(pinned.pinned).toBe(true);
    expect(unpinned.pinned).toBe(false);
  });
}

for (const version of ['2.3000.1052198210', '2.3000.1052238679']) {
  test(`reports a rejected pin on ${version}`, async () => {
    const api = pinApi(version, async () => null);

    // the promise comes from the vm context: adopt it in this realm
    await expect(
      Promise.resolve(api.pinMsg('true_123@c.us_ABCDEF'))
    ).rejects.toMatchObject({ code: 'pin_send_error' });
  });
}
