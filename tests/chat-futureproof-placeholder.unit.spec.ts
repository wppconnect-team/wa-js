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
import { EventEmitter2 } from 'eventemitter2';
import { readFileSync } from 'fs';
import * as path from 'path';
import { ModuleKind, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

class FakeMsgModel extends EventEmitter2 {}

function newMessage(overrides: Record<string, any> = {}) {
  return Object.assign(new FakeMsgModel(), {
    isNewMsg: true,
    type: 'image',
    id: { _serialized: 'false_123@c.us_ABC', fromMe: false },
    from: { _serialized: '123@c.us' },
    to: { _serialized: '456@c.us' },
    ...overrides,
  });
}

/**
 * Loads `registerNewMessageEvent` with a stubbed WhatsApp runtime, so the test
 * can drive `MsgStore` directly and observe the re-emitted `chat.new_message`.
 */
function loadRegistration(options: { quotedMsgObj?: () => any } = {}) {
  const microtasks: Array<() => unknown> = [];
  const emitted: any[] = [];
  const registered: Array<() => void> = [];

  const internalEv = new EventEmitter2();
  internalEv.on('chat.new_message', (msg: any) => emitted.push(msg));

  const msgStore = new EventEmitter2();

  runInNewContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/chat/events/registerNewMessageEvent.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    {
      exports: {},
      console,
      queueMicrotask: (callback: () => unknown) => microtasks.push(callback),
      require(name: string) {
        if (name === '../../eventEmitter') return { internalEv };
        if (name === '../../loader') {
          return {
            onLoggedIn: (callback: () => void) => registered.push(callback),
          };
        }
        if (name === '../../whatsapp') {
          return {
            ChatStore: { get: () => undefined },
            MsgModel: FakeMsgModel,
            MsgStore: msgStore,
          };
        }
        if (name === '../../whatsapp/functions') {
          return { getQuotedMsgObj: options.quotedMsgObj ?? (() => undefined) };
        }
        if (name === '../functions/') {
          return { getQuotedMsgKey: () => undefined };
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
    }
  );

  registered[0]();

  return {
    add(msg: any) {
      msgStore.emit('add', msg);
    },
    async flush() {
      while (microtasks.length) {
        await microtasks.shift()!();
      }
    },
    emitted,
  };
}

test('emits the real message once', async () => {
  const registration = loadRegistration();

  registration.add(newMessage());
  await registration.flush();

  expect(registration.emitted).toHaveLength(1);
  expect(registration.emitted[0].type).toBe('image');
});

test('does not emit the futureproof placeholder attached to a parent message', async () => {
  const registration = loadRegistration();

  registration.add(
    newMessage({
      type: 'unknown',
      parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
      futureproofParams: { info: { type: 'chat' }, msgMeta: { type: 'media' } },
    })
  );
  await registration.flush();

  expect(registration.emitted).toHaveLength(0);
});

test('emits the placeholder only when WhatsApp resolves it into the real message', async () => {
  const registration = loadRegistration();

  const placeholder = newMessage({
    type: 'unknown',
    parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
    futureproofParams: { info: { type: 'chat' }, msgMeta: { type: 'media' } },
  });

  registration.add(placeholder);
  await registration.flush();
  expect(registration.emitted).toHaveLength(0);

  // Unchanged type on the change event must stay silent.
  placeholder.emit('change:type');
  await registration.flush();
  expect(registration.emitted).toHaveLength(0);

  placeholder.type = 'image';
  placeholder.emit('change:type');
  await registration.flush();

  expect(registration.emitted).toHaveLength(1);
  expect(registration.emitted[0].type).toBe('image');
});

test('keeps a standalone unknown message', async () => {
  const registration = loadRegistration();

  registration.add(newMessage({ type: 'unknown' }));
  await registration.flush();

  expect(registration.emitted).toHaveLength(1);
  expect(registration.emitted[0].type).toBe('unknown');
});

test('attaches the quoted message to a resolved envelope reply', async () => {
  const quoted = { id: { _serialized: 'false_999@c.us_QUOTED' } };
  const registration = loadRegistration({ quotedMsgObj: () => quoted });

  const placeholder = newMessage({
    type: 'unknown',
    quotedStanzaID: 'false_999@c.us_QUOTED',
    parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
    futureproofParams: { info: { type: 'chat' }, msgMeta: { type: 'media' } },
  });

  registration.add(placeholder);
  await registration.flush();
  expect(registration.emitted).toHaveLength(0);

  placeholder.type = 'image';
  placeholder.emit('change:type');
  await registration.flush();

  expect(registration.emitted).toHaveLength(1);
  expect(registration.emitted[0]._quotedMsgObj).toEqual(quoted);
  expect(registration.emitted[0].quotedMsgId).toEqual(quoted.id);
});

test('waits for decryption when a resolved envelope is still ciphertext', async () => {
  const registration = loadRegistration();

  const placeholder = newMessage({
    type: 'unknown',
    parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
    futureproofParams: { info: { type: 'chat' }, msgMeta: { type: 'media' } },
  });

  registration.add(placeholder);
  await registration.flush();
  expect(registration.emitted).toHaveLength(0);

  // WhatsApp resolves the envelope into an encrypted payload.
  placeholder.type = 'ciphertext';
  placeholder.emit('change:type');
  await registration.flush();

  expect(registration.emitted).toHaveLength(1);
  expect(registration.emitted[0].type).toBe('ciphertext');

  // The listener must survive the resolution to report the decrypted message.
  placeholder.type = 'image';
  placeholder.emit('change:type');
  await registration.flush();

  expect(registration.emitted).toHaveLength(2);
  expect(registration.emitted[1].type).toBe('image');
});
