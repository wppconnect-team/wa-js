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
    message: string
  ) {
    super(message);
  }
}

interface LoadOptions {
  status?: boolean;
  sendToChat?: (params: any, state: any) => Promise<any>;
  getMessageById?: () => Promise<any>;
}

function load(overrides: LoadOptions = {}) {
  const rawMessage = {
    id: 'MSG',
    type: 'image',
    to: overrides.status ? 'status@broadcast' : 'chat@c.us',
    from: overrides.status
      ? {
          toString: () => 'me@c.us',
          isLid: () => false,
        }
      : undefined,
  };
  const chat = {
    id: 'chat@c.us',
    msgs: {
      on: (_event: string, fn: any) => state.listeners.push(fn),
      off: (_event: string, fn: any) => {
        state.listeners = state.listeners.filter((item: any) => item !== fn);
      },
    },
  };
  const state: any = {
    listeners: [] as any[],
    statusListeners: [] as any[],
    messageListeners: [] as any[],
    timeouts: [] as any[],
    intervals: [] as any[],
    nextTimer: 1,
  };
  const message = {
    id: rawMessage.id,
    ack: 1,
    on: (_event: string, fn: any) => state.messageListeners.push(fn),
    off: (_event: string, fn: any) => {
      state.messageListeners = state.messageListeners.filter(
        (item: any) => item !== fn
      );
    },
  };
  const mediaPrep = {
    waitForPrep: async () => ({}),
    sendToChat: overrides.sendToChat
      ? function sendToChat(params: any) {
          return overrides.sendToChat!(params, state);
        }
      : function sendToChat() {
          return Promise.resolve().then(() => {
            state.listeners.slice().forEach((fn: any) => fn(message));
            return { messageSendResult: 'OK' };
          });
        },
  };
  const statusStore = {
    on: (_event: string, fn: any) => state.statusListeners.push(fn),
    off: (_event: string, fn: any) => {
      state.statusListeners = state.statusListeners.filter(
        (item: any) => item !== fn
      );
    },
  };
  const logger: any = () => undefined;
  const debugFactory: any = () => logger;
  debugFactory.default = debugFactory;
  class ChatModel {
    constructor(properties: any) {
      Object.assign(this, properties);
    }
  }
  const exports: any = {};
  const source = readFileSync(
    path.join(__dirname, '../src/chat/functions/sendFileMessage.ts'),
    'utf8'
  );
  runInNewContext(
    transpileModule(source, {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2017,
      },
    }).outputText,
    {
      exports,
      Promise,
      require(id: string) {
        if (id === 'debug') return debugFactory;
        if (id === '../../assert') {
          return { assertFindChat: async () => chat };
        }
        if (id === '../../loader') return { onFullReady: () => undefined };
        if (id === '../../util') {
          return {
            blobToArrayBuffer: async () => new ArrayBuffer(0),
            convertToFile: async () => ({
              name: 'image.jpg',
              type: 'image/jpeg',
              size: 10,
            }),
            createWid: (value: string) => value,
            getVideoInfoFromBuffer: () => ({}),
            WPPError,
          };
        }
        if (id === '../../util/fileHelpers') {
          return {
            formatFileSize: (size: number) => `${size}B`,
            getMediaTypeForValidation: () => 'image',
          };
        }
        if (id === '../../whatsapp') {
          return {
            ChatModel,
            MsgKey: {},
            MsgModel: {},
            OpaqueData: { createFromData: async () => ({}) },
            StatusV3Store: statusStore,
            Wid: {},
            lidPnCache: {},
            MediaGatingUtils: { getUploadLimit: () => 1000000 },
          };
        }
        if (id === '../../whatsapp/enums') {
          return { SendMsgResult: { OK: 'OK' } };
        }
        if (id === '../../whatsapp/exportModule') {
          return { wrapModuleFunction: () => undefined };
        }
        if (id === '../../whatsapp/functions') {
          return {
            generateVideoThumbsAndDuration: () => undefined,
            isAnimatedWebp: () => false,
            prepRawMedia: () => mediaPrep,
            processRawSticker: () => undefined,
            STATUS_JID: 'status@broadcast',
            uploadMedia: () => undefined,
          };
        }
        if (id === '..') {
          return {
            defaultSendMessageOptions: {
              waitForAck: true,
              markIsRead: false,
            },
          };
        }
        if (id === '.') {
          return {
            getMessageById: overrides.getMessageById ?? (async () => message),
            markIsRead: async () => undefined,
            prepareMessageButtons: (message: any) => message,
            prepareRawMessage: async () => rawMessage,
          };
        }
        if (id === './prepareAudioWaveform') {
          return { prepareAudioWaveform: async () => ({}) };
        }
        throw new Error(`Unexpected dependency ${id}`);
      },
      setTimeout: (fn: () => void, ms: number) => {
        const entry = { id: state.nextTimer++, fn, ms, cleared: false };
        state.timeouts.push(entry);
        return entry.id;
      },
      clearTimeout: (id: number) => {
        const entry = state.timeouts.find((item: any) => item.id === id);
        if (entry) entry.cleared = true;
      },
      setInterval: (fn: () => void) => {
        const entry = { id: state.nextTimer++, fn, cleared: false };
        state.intervals.push(entry);
        return entry.id;
      },
      clearInterval: (id: number) => {
        const entry = state.intervals.find((item: any) => item.id === id);
        if (entry) entry.cleared = true;
      },
    }
  );

  return { state, sendFileMessage: exports.sendFileMessage };
}

async function settleWithin(promise: Promise<any>, ms = 80) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise.then(
        (value) => ({ state: 'resolved' as const, value }),
        (error) => ({ state: 'rejected' as const, error })
      ),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ state: 'pending' as const }), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

test('rejects with the send failure and removes the message listener', async () => {
  const failure = new Error('send failed');
  const { state, sendFileMessage } = load({
    sendToChat: () => Promise.reject(failure),
  });

  const outcome = await settleWithin(
    sendFileMessage('chat@c.us', 'data:image/jpeg;base64,AA', {
      type: 'image',
    })
  );

  expect(outcome.state).toBe('rejected');
  expect((outcome as any).error).toBe(failure);
  expect(state.listeners).toEqual([]);
});

test('rejects a failed status send promptly and clears the status wait', async () => {
  const failure = new Error('status send failed');
  const { state, sendFileMessage } = load({
    status: true,
    sendToChat: () => Promise.reject(failure),
  });

  const outcome = await settleWithin(
    sendFileMessage('status@broadcast', 'data:image/jpeg;base64,AA', {
      type: 'image',
    })
  );

  expect(outcome.state).toBe('rejected');
  expect((outcome as any).error).toBe(failure);
  expect(state.statusListeners).toEqual([]);
  expect(state.timeouts).toHaveLength(1);
  expect(state.timeouts[0].cleared).toBe(true);
});

test('cancels status polling if the native send rejects after registration', async () => {
  const failure = new Error('status send failed after registration');
  let rejectSend: (error: Error) => void = () => undefined;
  const send = new Promise((_resolve, reject) => {
    rejectSend = reject;
  });
  const { state, sendFileMessage } = load({
    status: true,
    sendToChat: (_params, state) => {
      state.statusListeners[0]({ id: 'me@c.us' }, 'MSG');
      return send;
    },
  });
  const pending = sendFileMessage(
    'status@broadcast',
    'data:image/jpeg;base64,AA',
    {
      type: 'image',
    }
  );
  const outcome = pending.catch((error: Error) => error);
  await expect.poll(() => state.intervals.length).toBe(1);
  rejectSend(failure);

  expect(await outcome).toBe(failure);
  expect(state.messageListeners).toEqual([]);
  expect(state.intervals[0].cleared).toBe(true);
  expect(state.timeouts.every((timer: any) => timer.cleared)).toBe(true);
});

test('propagates a failed lookup when the status store registers the message', async () => {
  const failure = new Error('status lookup failed');
  const { state, sendFileMessage } = load({
    status: true,
    getMessageById: async () => {
      throw failure;
    },
    sendToChat: (_params, state) => {
      state.statusListeners[0]({ id: 'me@c.us' }, 'MSG');
      return Promise.resolve();
    },
  });

  const outcome = await settleWithin(
    sendFileMessage('status@broadcast', 'data:image/jpeg;base64,AA', {
      type: 'image',
    })
  );
  expect(outcome.state).toBe('rejected');
  expect((outcome as any).error).toBe(failure);
  expect(state.statusListeners).toEqual([]);
  expect(state.intervals).toHaveLength(0);
  expect(state.timeouts[0].cleared).toBe(true);
});

test('returns the queued message and cleans up the upload listener', async () => {
  const { state, sendFileMessage } = load();

  const result = await sendFileMessage(
    'chat@c.us',
    'data:image/jpeg;base64,AA',
    { type: 'image' }
  );

  expect(result).toEqual({
    id: 'MSG',
    ack: 1,
    sendMsgResult: { messageSendResult: 'OK' },
  });
  expect(state.listeners).toEqual([]);
  expect(state.messageListeners).toEqual([]);
});
