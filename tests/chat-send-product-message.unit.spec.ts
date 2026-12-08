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
import { strict as assert } from 'assert';
import { readFileSync } from 'fs';
import * as path from 'path';
import { ModuleKind, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

class WPPError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const product = {
  id: '686859858689',
  name: 'Product name',
  description: 'Product description',
  currency: 'USD',
  priceAmount1000: 125000,
  salePriceAmount1000: undefined,
  retailerId: 'SKU-1',
  url: 'https://example.com/product',
  imageCount: 2,
  imageCdnUrl: 'https://cdn.example.com/product.jpg',
  catalogWid: {
    toJid: () => '5511999999999@s.whatsapp.net',
  },
  getHeadImageFile: () => ({ name: 'product.jpg', type: 'image/jpeg' }),
  getPreviewImage: () => null,
};

function load(
  overrides: { product?: any; sendToChat?: (params: any) => Promise<any> } = {}
) {
  const state: any = {
    prepared: null,
    preparedOptions: null,
    sendParams: null,
    converted: [] as any[],
    opaqueSource: null,
    listeners: [] as any[],
  };

  const chat = {
    id: 'chat-id',
    msgs: {
      on: (_event: string, fn: any) => state.listeners.push(fn),
      off: (_event: string, fn: any) => {
        state.listeners = state.listeners.filter((item: any) => item !== fn);
      },
    },
  };

  const mediaPrep = {
    waitForPrep: async () => ({}),
    // WhatsApp may expose sendToChat(params) or sendToChat(chat, params)
    sendToChat: overrides.sendToChat
      ? function sendToChat(params: any) {
          state.sendParams = params;

          return overrides.sendToChat!(params);
        }
      : function sendToChat(params: any) {
          state.sendParams = params;

          state.listeners.forEach((fn: any) =>
            fn({ id: state.prepared.id, ack: 1 })
          );

          return Promise.resolve({ messageSendResult: 'OK' });
        },
  };

  const exports: any = {};
  const code = transpileModule(
    readFileSync(
      path.join(__dirname, '../src/chat/functions/sendProductMessage.ts'),
      'utf8'
    ),
    { compilerOptions: { module: ModuleKind.CommonJS } }
  ).outputText;

  runInNewContext(code, {
    exports,
    Promise,
    Blob,
    require: (id: string) => {
      switch (id) {
        case '../../assert':
          return {
            assertFindChat: async () => chat,
            assertGetProduct: async () => overrides.product || product,
          };
        case '../../conn':
          return { getMyUserWid: () => undefined };
        case '../../util':
          return {
            convertToFile: async (value: any) => {
              state.converted.push(value);

              return {
                name: 'converted.jpg',
                type: 'image/jpeg',
                value,
              };
            },
            downloadImage: async () => ({
              data: 'data:image/jpeg;base64,AAAA',
            }),
            WPPError,
          };
        case '../../whatsapp':
          return {
            OpaqueData: {
              createFromData: async (source: any) => {
                state.opaqueSource = source;

                return 'opaque';
              },
            },
          };
        case '../../whatsapp/functions':
          return { prepRawMedia: () => mediaPrep };
        case '..':
          return {
            defaultSendMessageOptions: {
              markIsRead: false,
              waitForAck: true,
            },
            markIsRead: async () => true,
            prepareRawMessage: async (
              _chat: any,
              message: any,
              options: any
            ) => {
              state.prepared = { ...message, id: 'MESSAGE-ID' };
              state.preparedOptions = options;

              return state.prepared;
            },
          };
      }
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });

  return { sendProductMessage: exports.sendProductMessage, state };
}

test('builds and sends a real product message', async () => {
  const { sendProductMessage, state } = load();

  const result = await sendProductMessage('5511999999999@c.us', product.id);

  expect(state.prepared).toMatchObject({
    id: 'MESSAGE-ID',
    type: 'product',
    productId: '686859858689',
    title: 'Product name',
    description: 'Product description',
    currencyCode: 'USD',
    priceAmount1000: 125000,
    retailerId: 'SKU-1',
    url: 'https://example.com/product',
    productImageCount: 2,
    businessOwnerJid: '5511999999999@s.whatsapp.net',
  });
  expect(state.prepared.caption).toBeUndefined();
  expect(state.sendParams).toMatchObject({
    chat: { id: 'chat-id' },
    options: {
      productMsgOptions: state.prepared,
      type: 'product',
      useBasePropsType: true,
      addEvenWhilePreparing: false,
    },
  });
  expect(result).toMatchObject({ id: 'MESSAGE-ID', ack: 1 });
});

test('forwards caption and footer to the message and to WhatsApp', async () => {
  const { sendProductMessage, state } = load();

  await sendProductMessage('5511999999999@c.us', product.id, {
    caption: 'Buy this',
    footer: 'My store',
    waitForAck: false,
  });

  expect(state.prepared).toMatchObject({
    caption: 'Buy this',
    footer: 'My store',
  });
  expect(state.preparedOptions).toMatchObject({
    caption: 'Buy this',
    footer: 'My store',
  });
  expect(state.sendParams.options).toMatchObject({
    caption: 'Buy this',
    footer: 'My store',
  });
});

test('sends the cached catalog image without downloading it again', async () => {
  const { sendProductMessage, state } = load({
    product: {
      ...product,
      getHeadImageFile: () => ({ name: 'cached.jpg', type: 'image/jpeg' }),
    },
  });

  await sendProductMessage('5511999999999@c.us', product.id);

  expect(state.converted).toEqual([]);
  expect(state.opaqueSource).toEqual({
    name: 'cached.jpg',
    type: 'image/jpeg',
  });
});

test('uses the product CDN URL when no image is cached', async () => {
  const { sendProductMessage, state } = load({
    product: {
      ...product,
      getHeadImageFile: () => undefined,
      getPreviewImage: () => null,
    },
  });

  await sendProductMessage('5511999999999@c.us', product.id);

  expect(state.converted).toEqual([product.imageCdnUrl]);
  expect(state.opaqueSource).toMatchObject({
    name: 'converted.jpg',
    value: product.imageCdnUrl,
  });
  expect(state.prepared).toMatchObject({
    type: 'product',
    productId: product.id,
  });
});

test('rejects when the product has no image', async () => {
  const { sendProductMessage } = load({
    product: {
      ...product,
      imageCdnUrl: undefined,
      getHeadImageFile: () => undefined,
      getPreviewImage: () => null,
    },
  });

  await assert.rejects(
    () => sendProductMessage('5511999999999@c.us', product.id),
    (error: any) =>
      error instanceof WPPError && error.code === 'product_image_not_found'
  );
});

test('reports a rejected send and stops waiting for the message', async () => {
  const failure = new Error('send failed');
  const { sendProductMessage, state } = load({
    sendToChat: () => Promise.reject(failure),
  });

  await assert.rejects(
    () => sendProductMessage('5511999999999@c.us', product.id),
    (error: any) => error === failure
  );

  expect(state.listeners).toEqual([]);
});

test('reports a synchronous send failure and stops waiting for the message', async () => {
  const failure = new Error('send threw');
  const { sendProductMessage, state } = load({
    sendToChat: () => {
      throw failure;
    },
  });

  await assert.rejects(
    () => sendProductMessage('5511999999999@c.us', product.id),
    (error: any) => error === failure
  );

  expect(state.listeners).toEqual([]);
});
