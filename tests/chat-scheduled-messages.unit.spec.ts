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
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

class WPPError extends Error {
  constructor(
    public code: string,
    message: string,
    public extra: Record<string, any> = {}
  ) {
    super(message);
    Object.assign(this, extra);
  }
}

type Mocks = Record<string, any>;

function loadModule(file: string, mocks: Mocks, globals: Mocks = {}): any {
  const exports: any = {};
  const source = readFileSync(path.join(__dirname, '../src', file), 'utf8');

  runInNewContext(
    transpileModule(source, {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2017,
      },
    }).outputText,
    {
      exports,
      module: { exports },
      require(id: string) {
        if (id in mocks) {
          return mocks[id];
        }
        throw new Error(`Unexpected dependency ${id} from ${file}`);
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      ...globals,
    }
  );

  return exports;
}

function syncError(fn: () => any): any {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected function to throw');
}

async function rejectError(fn: () => Promise<any>): Promise<any> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected promise to reject');
}

function makeWid(
  id: string,
  flags: {
    newsletter?: boolean;
    bot?: boolean;
    broadcast?: boolean;
    status?: boolean;
  } = {}
): any {
  return {
    toString: () => id,
    isUser: () => /@(c\.us|lid)$/.test(id),
    isGroup: () => /@g\.us$/.test(id),
    isNewsletter: () => flags.newsletter ?? id.endsWith('@newsletter'),
    isBot: () => flags.bot ?? id.endsWith('@bot'),
    isBroadcast: () => flags.broadcast ?? id.endsWith('@broadcast'),
    isStatus: () => flags.status ?? id === 'status@broadcast',
    isStatusV3: () => flags.status ?? id === 'status@broadcast',
  };
}

function makeChat(id: string, flags: Parameters<typeof makeWid>[1] = {}): any {
  return { id: makeWid(id, flags) };
}

function loadScheduledAssert(
  availability: {
    text?: boolean | 'missing';
    media?: boolean | 'missing';
  } = {}
): any {
  const calls: Array<{ media: boolean; chat: any }> = [];
  const checker = (kind: 'text' | 'media') => {
    const value = availability[kind];
    if (value === 'missing') {
      return undefined;
    }
    return (chat: any) => {
      calls.push({ media: kind === 'media', chat });
      return value ?? true;
    };
  };

  const exports = loadModule('assert/assertScheduledMessage.ts', {
    '../util': { WPPError },
    '../whatsapp': {},
    '../whatsapp/functions': {
      isScheduledMessagesAvailableForChat: checker('text'),
      isScheduledMediaAvailableForChat: checker('media'),
    },
  });

  return { ...exports, calls };
}

function loadScheduledUtil(): any {
  return loadModule('util/scheduledMessage.ts', {
    './errors': { WPPError },
  });
}

test('normalizes and validates scheduled timestamps', () => {
  const {
    getScheduledMessageFields,
    resolveScheduledTimestamp,
    toScheduledTimestampSeconds,
  } = loadScheduledUtil();

  expect(toScheduledTimestampSeconds(new Date(1_900_000_000_500))).toBe(
    1_900_000_000
  );
  expect(toScheduledTimestampSeconds(1_900_000_000.9)).toBe(1_900_000_000);
  expect(toScheduledTimestampSeconds(Number.NaN)).toBe(0);
  expect(toScheduledTimestampSeconds(Number.POSITIVE_INFINITY)).toBe(0);
  expect(toScheduledTimestampSeconds(0)).toBe(0);
  expect(toScheduledTimestampSeconds(-1)).toBe(0);

  const now = 1_900_000_000;

  expect(resolveScheduledTimestamp(now + 60, now)).toBe(now + 60);
  expect(resolveScheduledTimestamp(new Date((now + 120) * 1000), now)).toBe(
    now + 120
  );

  const invalid = syncError(() => resolveScheduledTimestamp(Number.NaN, now));
  expect(invalid).toBeInstanceOf(WPPError);
  expect(invalid.code).toBe('invalid_scheduled_timestamp');

  const past = syncError(() => resolveScheduledTimestamp(now, now));
  expect(past).toBeInstanceOf(WPPError);
  expect(past.code).toBe('scheduled_timestamp_not_in_future');

  const fields = getScheduledMessageFields(
    new Date(Date.now() + 60 * 60 * 1000)
  );
  expect(fields).toMatchObject({
    isScheduledMsg: true,
    viewMode: 'SCHEDULED_MESSAGE',
  });
  expect(fields.scheduledTimestampS).toBeGreaterThan(
    Math.floor(Date.now() / 1000)
  );
});

test('allows only individual chats and groups with WhatsApp scheduling enabled', () => {
  const { assertScheduledMessageAvailable, calls } = loadScheduledAssert();

  const userChat = makeChat('123@c.us');
  const groupChat = makeChat('456@g.us');

  assertScheduledMessageAvailable(userChat);
  assertScheduledMessageAvailable(groupChat, true);

  expect(calls).toEqual([
    { media: false, chat: userChat },
    { media: true, chat: groupChat },
  ]);

  for (const chat of [
    makeChat('status@broadcast', { status: true }),
    makeChat('123@broadcast', { broadcast: true }),
    makeChat('123@newsletter', { newsletter: true }),
    makeChat('123@bot', { bot: true }),
  ]) {
    const error = syncError(() => assertScheduledMessageAvailable(chat));
    expect(error).toBeInstanceOf(WPPError);
    expect(error.code).toBe('scheduled_message_chat_not_supported');
  }
});

test('reports unavailable scheduling flags and missing native bindings', () => {
  const disabled = loadScheduledAssert({ text: false, media: false });

  const chat = makeChat('123@c.us');

  const textError = syncError(() =>
    disabled.assertScheduledMessageAvailable(chat)
  );
  expect(textError.code).toBe('scheduled_messages_not_available_for_chat');

  const mediaError = syncError(() =>
    disabled.assertScheduledMessageAvailable(chat, true)
  );
  expect(mediaError.code).toBe('scheduled_messages_not_available_for_chat');

  const missing = loadScheduledAssert({ text: 'missing', media: 'missing' });
  const missingError = syncError(() =>
    missing.assertScheduledMessageAvailable(chat)
  );
  expect(missingError.code).toBe('scheduled_messages_not_available');
});

test('validates schedulable text and media content', () => {
  const { assertSchedulableText, assertSchedulableMedia } =
    loadScheduledAssert();

  expect(() =>
    assertSchedulableText({ type: 'chat', body: 'hello' })
  ).not.toThrow();
  expect(() => assertSchedulableMedia('image', {})).not.toThrow();
  expect(() => assertSchedulableMedia('video', { buttons: [] })).not.toThrow();

  const empty = syncError(() =>
    assertSchedulableText({ type: 'chat', body: '   ' })
  );
  expect(empty.code).toBe('scheduled_message_empty_text');

  const interactive = syncError(() =>
    assertSchedulableText({ type: 'interactive', body: 'hello' })
  );
  expect(interactive.code).toBe('scheduled_message_type_not_supported');

  for (const type of ['audio', 'document', 'sticker', 'product']) {
    const unsupported = syncError(() => assertSchedulableMedia(type, {}));
    expect(unsupported.code).toBe('scheduled_message_type_not_supported');
  }

  const viewOnce = syncError(() =>
    assertSchedulableMedia('image', { isViewOnce: true })
  );
  expect(viewOnce.code).toBe('scheduled_message_view_once_not_supported');

  const buttons = syncError(() =>
    assertSchedulableMedia('video', { buttons: [{ id: '1' }] })
  );
  expect(buttons.code).toBe('scheduled_message_type_not_supported');
});

function loadSendRawMessage(
  options: {
    chat?: any;
    scheduledAvailability?: Parameters<typeof loadScheduledAssert>[0];
  } = {}
) {
  const state: any = {
    addCalls: [] as any[],
    prepareCalls: [] as any[],
  };
  const chat = options.chat ?? makeChat('123@c.us');
  const scheduledAssert = loadScheduledAssert(options.scheduledAvailability);
  const util = loadScheduledUtil();
  const debugFactory: any = () => () => undefined;
  debugFactory.default = debugFactory;

  const message = {
    id: { toString: () => 'true_123@c.us_ABC' },
    ack: 1,
    from: chat.id,
  };

  const exports = loadModule('chat/functions/sendRawMessage.ts', {
    debug: debugFactory,
    '../../assert': {
      assertFindChat: async () => chat,
      assertSchedulableText: scheduledAssert.assertSchedulableText,
      assertScheduledMessageAvailable:
        scheduledAssert.assertScheduledMessageAvailable,
    },
    '../../community': { getAnnouncementGroup: () => undefined },
    '../../util': {
      WPPError,
      ScheduledMessageFields: undefined,
      getScheduledMessageFields: util.getScheduledMessageFields,
    },
    '../../whatsapp': {
      GroupMetadataStore: { get: () => undefined },
      MsgModel: class {},
    },
    '../../whatsapp/enums': {
      ACK: { CLOCK: 0 },
      SendMsgResult: { OK: 'OK', ERROR_NETWORK: 'ERROR_NETWORK' },
    },
    '../../whatsapp/functions': {
      addAndSendMessageEdit: async () => undefined,
      addAndSendMsgToChat: async (_chat: any, rawMessage: any) => {
        state.addCalls.push({ chat: _chat, rawMessage });
        return [Promise.resolve(message), Promise.resolve(null)];
      },
      addNewsletterMsgsRecords: async () => undefined,
      msgDataFromMsgModel: async () => ({}),
      newsletterMessageSender: {},
      updateNewsletterMsgRecord: async () => undefined,
    },
    '..': {
      defaultSendMessageOptions: {
        delay: 0,
        markIsRead: false,
        waitForAck: false,
      },
    },
    '.': {
      getMessageById: async () => message,
      markIsRead: async () => undefined,
      prepareRawMessage: async (_chat: any, rawMessage: any, opts: any) => {
        state.prepareCalls.push(opts);
        return rawMessage;
      },
    },
  });

  return { ...exports, state, chat, scheduledAssert };
}

test('sendRawMessage schedules text messages with native scheduled fields', async () => {
  const { sendRawMessage, state, chat } = loadSendRawMessage();
  const scheduledTimestamp = Math.floor(Date.now() / 1000) + 3600;

  const result = await sendRawMessage(
    '123@c.us',
    { type: 'chat', body: 'scheduled hello' },
    { scheduledTimestamp }
  );

  expect(result).toMatchObject({ id: 'true_123@c.us_ABC', ack: 1 });
  expect(state.addCalls).toHaveLength(1);
  expect(state.addCalls[0].chat).toBe(chat);
  expect(state.addCalls[0].rawMessage).toMatchObject({
    type: 'chat',
    body: 'scheduled hello',
    isScheduledMsg: true,
    scheduledTimestampS: scheduledTimestamp,
    viewMode: 'SCHEDULED_MESSAGE',
  });
  expect(state.prepareCalls).toHaveLength(1);
});

test('sendRawMessage rejects invalid scheduled text sends before sending', async () => {
  const scheduledTimestamp = Math.floor(Date.now() / 1000) + 3600;

  const { sendRawMessage, state } = loadSendRawMessage();

  const invalid = await rejectError(() =>
    sendRawMessage(
      '123@c.us',
      { type: 'chat', body: 'late' },
      { scheduledTimestamp: Math.floor(Date.now() / 1000) - 60 }
    )
  );
  expect(invalid).toBeInstanceOf(WPPError);
  expect(invalid.code).toBe('scheduled_timestamp_not_in_future');

  const nan = await rejectError(() =>
    sendRawMessage(
      '123@c.us',
      { type: 'chat', body: 'late' },
      { scheduledTimestamp: Number.NaN }
    )
  );
  expect(nan.code).toBe('invalid_scheduled_timestamp');

  const interactive = await rejectError(() =>
    sendRawMessage(
      '123@c.us',
      { type: 'interactive', body: 'with buttons' },
      { scheduledTimestamp }
    )
  );
  expect(interactive.code).toBe('scheduled_message_type_not_supported');

  const empty = await rejectError(() =>
    sendRawMessage(
      '123@c.us',
      { type: 'chat', body: '  ' },
      { scheduledTimestamp }
    )
  );
  expect(empty.code).toBe('scheduled_message_empty_text');

  expect(state.addCalls).toEqual([]);
  expect(state.prepareCalls).toEqual([]);
});

test('sendRawMessage rejects scheduling in newsletter chats and when disabled', async () => {
  const scheduledTimestamp = Math.floor(Date.now() / 1000) + 3600;

  const newsletter = loadSendRawMessage({
    chat: makeChat('123@newsletter', { newsletter: true }),
  });
  const newsletterError = await rejectError(() =>
    newsletter.sendRawMessage(
      '123@newsletter',
      { type: 'chat', body: 'hello' },
      { scheduledTimestamp }
    )
  );
  expect(newsletterError.code).toBe('scheduled_message_chat_not_supported');
  expect(newsletter.state.addCalls).toEqual([]);

  const disabled = loadSendRawMessage({
    scheduledAvailability: { text: false },
  });
  const disabledError = await rejectError(() =>
    disabled.sendRawMessage(
      '123@c.us',
      { type: 'chat', body: 'hello' },
      { scheduledTimestamp }
    )
  );
  expect(disabledError.code).toBe('scheduled_messages_not_available_for_chat');
  expect(disabled.state.addCalls).toEqual([]);
});

function loadSendFileMessage(
  overrides: {
    chatId?: string;
    chat?: any;
    options?: Mocks;
    fileType?: string;
    scheduledAvailability?: Parameters<typeof loadScheduledAssert>[0];
  } = {}
) {
  const scheduledAssert = loadScheduledAssert(
    overrides.scheduledAvailability ?? {}
  );
  const util = loadScheduledUtil();
  const chat = overrides.chat ?? makeChat('123@c.us');
  const state: any = {
    listeners: [] as any[],
    sendCalls: [] as any[],
  };
  chat.msgs = {
    on: (_event: string, fn: any) => state.listeners.push(fn),
    off: (_event: string, fn: any) => {
      state.listeners = state.listeners.filter((item: any) => item !== fn);
    },
  };

  const message = {
    id: 'MSG',
    ack: 1,
    on: () => undefined,
    off: () => undefined,
  };

  const mediaPrep = {
    waitForPrep: async () => ({}),
    sendToChat: function sendToChat(params: any) {
      state.sendCalls.push(params);
      return Promise.resolve().then(() => {
        state.listeners.slice().forEach((fn: any) => fn(message));
        return { messageSendResult: 'OK' };
      });
    },
  };

  class ChatModel {
    constructor(properties: any) {
      Object.assign(this, properties);
    }
  }

  const debugFactory: any = () => () => undefined;
  debugFactory.default = debugFactory;

  const exports = loadModule('chat/functions/sendFileMessage.ts', {
    debug: debugFactory,
    '../../assert': {
      assertFindChat: async () => chat,
      assertSchedulableMedia: scheduledAssert.assertSchedulableMedia,
      assertScheduledMessageAvailable:
        scheduledAssert.assertScheduledMessageAvailable,
    },
    '../../loader': { onFullReady: () => undefined },
    '../../util': {
      blobToArrayBuffer: async () => new ArrayBuffer(0),
      convertToFile: async () => ({
        name: 'file',
        type: overrides.fileType ?? 'image/jpeg',
        size: 10,
      }),
      createWid: (value: string) => makeWid(value),
      getScheduledMessageFields: util.getScheduledMessageFields,
      getVideoInfoFromBuffer: () => ({}),
      ScheduledMessageFields: undefined,
      WPPError,
    },
    '../../util/fileHelpers': {
      formatFileSize: (size: number) => `${size}B`,
      getMediaTypeForValidation: (type: string, mimeType: string) => {
        if (type && type !== 'auto-detect') return type;
        if (mimeType.startsWith('image/')) return 'image';
        if (mimeType.startsWith('video/')) return 'video';
        if (mimeType.startsWith('audio/')) return 'audio';
        return 'document';
      },
    },
    '../../whatsapp': {
      ChatModel,
      MsgKey: {},
      MsgModel: {},
      OpaqueData: { createFromData: async () => ({}) },
      StatusV3Store: { on: () => undefined, off: () => undefined },
      Wid: {},
      lidPnCache: {},
      MediaGatingUtils: { getUploadLimit: () => 1_000_000 },
    },
    '../../whatsapp/enums': {
      SendMsgResult: { OK: 'OK', ERROR_NETWORK: 'ERROR_NETWORK' },
    },
    '../../whatsapp/exportModule': { wrapModuleFunction: () => undefined },
    '../../whatsapp/functions': {
      generateVideoThumbsAndDuration: () => undefined,
      isAnimatedWebp: () => false,
      prepRawMedia: () => mediaPrep,
      processRawSticker: () => undefined,
      STATUS_JID: 'status@broadcast',
      uploadMedia: () => undefined,
    },
    '..': {
      defaultSendMessageOptions: {
        markIsRead: false,
        waitForAck: false,
      },
    },
    '.': {
      getMessageById: async () => message,
      markIsRead: async () => undefined,
      prepareMessageButtons: (rawMessage: any) => rawMessage,
      prepareRawMessage: async (_chat: any, rawMessage: any) => ({
        id: 'MSG',
        ...rawMessage,
      }),
    },
    './prepareAudioWaveform': {
      prepareAudioWaveform: async () => ({}),
    },
  });

  return { ...exports, state, chat, scheduledAssert };
}

async function sendFile(
  harness: ReturnType<typeof loadSendFileMessage>,
  options: Mocks
) {
  const chat = harness.chat;
  const chatId = options.chatId ?? chat.id.toString();
  const { chatId: _ignored, ...sendOptions } = options;
  return harness.sendFileMessage(chatId, 'data:image/jpeg;base64,AA', {
    scheduledTimestamp: Math.floor(Date.now() / 1000) + 3600,
    ...sendOptions,
  });
}

test('sendFileMessage schedules image/video messages with native fields', async () => {
  const image = loadSendFileMessage();
  await sendFile(image, { type: 'image' });

  const timestamp = Math.floor(Date.now() / 1000) + 3600;
  expect(image.state.sendCalls).toHaveLength(1);
  const options = image.state.sendCalls[0].options;
  expect(options).toMatchObject({
    type: undefined,
    isScheduledMsg: true,
    scheduledTimestampS: timestamp,
    viewMode: 'SCHEDULED_MESSAGE',
  });
  expect(options.productMsgOptions).toMatchObject({
    id: 'MSG',
    isScheduledMsg: true,
    scheduledTimestampS: timestamp,
    viewMode: 'SCHEDULED_MESSAGE',
  });

  const video = loadSendFileMessage({ fileType: 'video/mp4' });
  await sendFile(video, { type: 'auto-detect' });
  expect(video.state.sendCalls[0].options).toMatchObject({
    isScheduledMsg: true,
    viewMode: 'SCHEDULED_MESSAGE',
  });
});

test('sendFileMessage rejects unsupported scheduled media before sending', async () => {
  const audio = loadSendFileMessage();
  const audioError = await rejectError(() =>
    sendFile(audio, { type: 'audio', isPtt: true })
  );
  expect(audioError.code).toBe('scheduled_message_type_not_supported');
  expect(audio.state.sendCalls).toEqual([]);

  const viewOnce = loadSendFileMessage();
  const viewOnceError = await rejectError(() =>
    sendFile(viewOnce, { type: 'video', isViewOnce: true })
  );
  expect(viewOnceError.code).toBe('scheduled_message_view_once_not_supported');
  expect(viewOnce.state.sendCalls).toEqual([]);

  const buttons = loadSendFileMessage();
  const buttonsError = await rejectError(() =>
    sendFile(buttons, {
      type: 'image',
      buttons: [{ id: '1', text: 'One' }],
    })
  );
  expect(buttonsError.code).toBe('scheduled_message_type_not_supported');
  expect(buttons.state.sendCalls).toEqual([]);

  const status = loadSendFileMessage();
  const statusError = await rejectError(() =>
    sendFile(status, { type: 'image', chatId: 'status@broadcast' })
  );
  expect(statusError.code).toBe('scheduled_message_chat_not_supported');
  expect(status.state.sendCalls).toEqual([]);

  const disabled = loadSendFileMessage({
    scheduledAvailability: { media: false },
  });
  const disabledError = await rejectError(() =>
    sendFile(disabled, { type: 'image' })
  );
  expect(disabledError.code).toBe('scheduled_messages_not_available_for_chat');
  expect(disabled.state.sendCalls).toEqual([]);
});

const scheduledMsgKey = {
  fromString(serialized: string) {
    const parts = /^(true|false)_([^_]+)_(.+)$/.exec(serialized);
    if (!parts) throw new Error('Invalid message key');
    const [, fromMe, remote, id] = parts;
    return {
      id,
      fromMe: fromMe === 'true',
      remote: {
        equals: (chat: { toString(): string }) => remote === chat.toString(),
      },
    };
  },
};

test('unscheduleMessage forwards normalized ids to WhatsApp', async () => {
  const calls: any[] = [];
  const exports = loadModule('chat/functions/unscheduleMessage.ts', {
    '../../assert': {
      assertGetChat: (id: string) => makeChat(id),
    },
    '../../util': { WPPError },
    '../../whatsapp': { MsgKey: scheduledMsgKey },
    '../../whatsapp/functions': {
      unscheduleMsgAction: (chatId: any, msgId: string, options: any) => {
        calls.push({ chatId, msgId, options });
        return Promise.resolve();
      },
    },
  });

  const chat = makeChat('123@c.us');
  expect(loadChatId(chat)).toBe('123@c.us');

  await exports.unscheduleMessage('123@c.us', 'true_123@c.us_MSG1');
  await exports.unscheduleMessage(
    '123@c.us',
    { id: 'MSG2', toString: () => 'true_123@c.us_MSG2' },
    { shouldLogTap: false }
  );
  await exports.unscheduleMessage('123@c.us', {
    id: { toString: () => 'true_123@c.us_MSG3' },
  });

  expect(calls).toHaveLength(3);
  expect(calls[0]).toMatchObject({
    msgId: 'true_123@c.us_MSG1',
    options: { shouldLogTap: true },
  });
  expect(calls[1].msgId).toBe('true_123@c.us_MSG2');
  expect(calls[1].options).toEqual({ shouldLogTap: false });
  expect(calls[2].msgId).toBe('true_123@c.us_MSG3');
  expect(calls[0].chatId.toString()).toBe('123@c.us');

  const invalid = await rejectError(() =>
    exports.unscheduleMessage('123@c.us', 'MSG-WITHOUT-KEY')
  );
  expect(invalid).toBeInstanceOf(WPPError);
  expect(invalid.code).toBe('invalid_scheduled_message_id');
  expect(calls).toHaveLength(3);
});

function loadChatId(chat: any): string {
  return chat.id.toString();
}

test('unscheduleMessage rejects keys for another chat or an incoming message', async () => {
  const calls: string[] = [];
  const exports = loadModule('chat/functions/unscheduleMessage.ts', {
    '../../assert': { assertGetChat: (id: string) => makeChat(id) },
    '../../util': { WPPError },
    '../../whatsapp': { MsgKey: scheduledMsgKey },
    '../../whatsapp/functions': {
      unscheduleMsgAction: (_chatId: any, messageId: string) => {
        calls.push(messageId);
        return Promise.resolve();
      },
    },
  });

  for (const key of [
    'true_456@c.us_MSG1',
    'false_123@c.us_MSG1',
    'invalid_key',
  ]) {
    const error = await rejectError(() =>
      exports.unscheduleMessage('123@c.us', key)
    );
    expect(error.code).toBe('invalid_scheduled_message_id');
  }
  expect(calls).toEqual([]);
});

test('unscheduleMessage reports missing native action', async () => {
  const exports = loadModule('chat/functions/unscheduleMessage.ts', {
    '../../assert': { assertGetChat: (id: string) => makeChat(id) },
    '../../util': { WPPError },
    '../../whatsapp': {},
    '../../whatsapp/functions': { unscheduleMsgAction: undefined },
  });

  const error = await rejectError(() =>
    exports.unscheduleMessage('123@c.us', 'true_123@c.us_MSG1')
  );
  expect(error.code).toBe('scheduled_messages_not_available');
});

test('sendProductMessage rejects scheduledTimestamp', async () => {
  const exports = loadModule('chat/functions/sendProductMessage.ts', {
    '../../assert': {
      assertFindChat: async () => {
        throw new Error('should not resolve chat');
      },
      assertGetProduct: async () => {
        throw new Error('should not resolve product');
      },
    },
    '../../conn': { getMyUserWid: () => undefined },
    '../../util': {
      convertToFile: async () => ({}),
      downloadImage: async () => ({}),
      WPPError,
    },
    '../../whatsapp': {},
    '../../whatsapp/functions': { prepRawMedia: () => undefined },
    '..': {
      defaultSendMessageOptions: {},
      markIsRead: async () => undefined,
      prepareRawMessage: async () => ({}),
    },
  });

  const error = await rejectError(() =>
    exports.sendProductMessage('123@c.us', 'product-1', {
      scheduledTimestamp: Math.floor(Date.now() / 1000) + 3600,
    })
  );
  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe('scheduled_message_type_not_supported');
});

test('cart submit rejects scheduledTimestamp', async () => {
  const exports = loadModule('cart/functions/submit.ts', {
    '../../assert': {
      assertFindChat: async () => {
        throw new Error('should not resolve chat');
      },
    },
    '../../chat': {
      getMessageById: async () => undefined,
      prepareRawMessage: async () => ({}),
    },
    '../../conn': { getMyUserId: () => 'me@c.us' },
    '../../util': {
      createWid: (value: string) => value,
      WPPError,
    },
    '../../whatsapp': {
      CartStore: { findCart: () => undefined },
    },
    '../../whatsapp/cartActions': {
      ensureCartActions: async () => undefined,
    },
    '../../whatsapp/enums': {
      SendMsgResult: { OK: 'OK' },
    },
    '../../whatsapp/functions': {
      addAndSendMsgToChat: async () => [],
      createOrder: async () => ({}),
      updateCart: async () => undefined,
    },
    './': {
      clear: async () => undefined,
      getThumbFromCart: async () => undefined,
    },
  });

  const error = await rejectError(() =>
    exports.submit('123@c.us', 'order', {
      scheduledTimestamp: Math.floor(Date.now() / 1000) + 3600,
    })
  );
  expect(error).toBeInstanceOf(WPPError);
  expect(error.code).toBe('scheduled_message_type_not_supported');
});
