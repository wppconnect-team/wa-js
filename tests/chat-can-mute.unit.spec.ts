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
import { runInNewContext } from 'vm';

const CHAT_ID = '5511999999999@c.us';

function load({
  muteUtils,
  muteUtilsModule = true,
  legacyCanMute,
}: {
  muteUtils?: (chat: any) => boolean;
  muteUtilsModule?: boolean;
  legacyCanMute?: (this: any, ...args: any[]) => boolean;
}) {
  const exports: any = {};
  const calls = {
    muteUtils: [] as any[],
    legacy: 0,
    legacyThis: [] as any[],
  };

  const chat = {
    id: { _serialized: CHAT_ID },
    mute: legacyCanMute
      ? {
          canMute: function (this: any) {
            calls.legacy += 1;
            calls.legacyThis.push(this);

            return legacyCanMute.call(this);
          },
        }
      : {},
  };

  const code = transpileModule(
    readFileSync(
      path.join(__dirname, '../src/chat/functions/canMute.ts'),
      'utf8'
    ),
    { compilerOptions: { module: ModuleKind.CommonJS } }
  ).outputText;

  runInNewContext(code, {
    exports,
    require: (id: string) => {
      switch (id) {
        case '../../assert':
          return {
            assertWid: () => ({
              _serialized: CHAT_ID,
              server: 'c.us',
              isUser: () => true,
              isLid: () => false,
            }),
            assertGetChat: () => chat,
          };
        case '../../whatsapp':
          return {
            MuteUtils: muteUtilsModule
              ? {
                  canMute: muteUtils
                    ? (target: any) => {
                        calls.muteUtils.push(target);

                        return muteUtils(target);
                      }
                    : undefined,
                }
              : undefined,
          };
        default:
          throw new Error(`Unexpected module ${id}`);
      }
    },
  });

  return { canMute: exports.canMute, chat, calls };
}

test('uses the native mute utils on current WhatsApp Web builds', () => {
  const { canMute, chat, calls } = load({ muteUtils: () => true });

  expect(canMute(CHAT_ID)).toBe(true);
  expect(calls.muteUtils).toEqual([chat]);
  expect(calls.legacy).toBe(0);
});

test('returns false when the native mute utils refuses the chat', () => {
  const { canMute } = load({ muteUtils: () => false });

  expect(canMute(CHAT_ID)).toBe(false);
});

test('keeps reading the mute model on older WhatsApp Web builds', () => {
  const { canMute, calls } = load({ legacyCanMute: () => true });

  expect(canMute(CHAT_ID)).toBe(true);
  expect(calls.legacy).toBe(1);
  expect(calls.legacyThis[0]).toBeDefined();
  expect(calls.muteUtils).toEqual([]);
});

test('returns false when the WhatsApp Web build provides no mute check', () => {
  const { canMute, calls } = load({});

  expect(canMute(CHAT_ID)).toBe(false);
  expect(calls.legacy).toBe(0);
  expect(calls.muteUtils).toEqual([]);
});

test('returns false when the mute utils module is not available', () => {
  const { canMute } = load({ muteUtilsModule: false });

  expect(canMute(CHAT_ID)).toBe(false);
});
