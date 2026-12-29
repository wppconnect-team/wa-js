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

import { assertFindChat, assertGetProduct } from '../../assert';
import { getMyUserWid } from '../../conn';
import { convertToFile, downloadImage, WPPError } from '../../util';
import {
  ChatModel,
  MsgKey,
  MsgModel,
  OpaqueData,
  ProductModel,
  Wid,
} from '../../whatsapp';
import { prepRawMedia } from '../../whatsapp/functions';
import {
  defaultSendMessageOptions,
  markIsRead,
  prepareRawMessage,
  RawMessage,
  SendMessageOptions,
  SendMessageReturn,
} from '..';

export interface ProductMessageOptions extends SendMessageOptions {
  /**
   * Optional text shown in the message bubble, below the product card
   */
  caption?: string;
  /**
   * Optional text shown in the message footer
   */
  footer?: string;
}

/**
 * Send a product of your own catalog as a product message.
 *
 * The product image is uploaded through the WhatsApp media pipeline, so the
 * message is a regular `productMessage`, the same one sent by the WhatsApp
 * Business app, and not a product inquiry.
 *
 * @example
 * ```javascript
 * // Send a product from your catalog
 * WPP.chat.sendProductMessage(
 *   '[number]@c.us',
 *   '686859858689',
 *   {
 *     caption: 'Check out this product',
 *     footer: 'My store',
 *   }
 * );
 * ```
 *
 * @param chatId Chat to send the product to
 * @param productId Product id of the current account catalog
 * @param options Message options, including the optional `caption` and `footer`
 *
 * @category Message
 */
export async function sendProductMessage(
  chatId: string | Wid,
  productId: string,
  options: ProductMessageOptions = {}
): Promise<SendMessageReturn> {
  options = {
    ...defaultSendMessageOptions,
    ...options,
  };

  if (options.scheduledTimestamp !== undefined) {
    throw new WPPError(
      'scheduled_message_type_not_supported',
      'Only text, image and video messages can be scheduled',
      { type: 'product' }
    );
  }

  const chat = await assertFindChat(chatId);
  const product = await assertGetProduct(productId);

  const file = await getProductImageFile(product);

  const opaqueData = await OpaqueData.createFromData(file, file.type);
  const mediaPrep = prepRawMedia(opaqueData, {
    maxDimension: 1600,
  });

  const rawMessage = await prepareRawMessage<RawMessage>(
    chat,
    {
      type: 'product',
      caption: options.caption,
      footer: options.footer,
      productId: String(product.id),
      title: product.name,
      description: product.description,
      currencyCode: product.currency,
      priceAmount1000: product.priceAmount1000,
      salePriceAmount1000: product.salePriceAmount1000,
      retailerId: product.retailerId,
      url: product.url,
      productImageCount: product.imageCount || 1,
      businessOwnerJid: getBusinessOwnerJid(product),
    },
    options
  );

  if (options.markIsRead) {
    // Try to mark chat as read and ignore errors
    await markIsRead(chat.id).catch(() => null);
  }

  await mediaPrep.waitForPrep();

  const processedOptions: any = {
    caption: options.caption,
    footer: options.footer,
    // WhatsApp merges these options into the generated message props, which is
    // where the product fields and the `product` type come from
    productMsgOptions: rawMessage,
    addEvenWhilePreparing: false,
    type: rawMessage.type,
    // Without this WhatsApp replaces the message type with the media type
    // (image), so the product protobuf would never be generated
    useBasePropsType: true,
  };

  const ownMessage = waitForOwnMessage(chat, rawMessage.id!);

  let sendMsgResult: Promise<any>;

  try {
    sendMsgResult =
      mediaPrep.sendToChat.length === 1
        ? mediaPrep.sendToChat({ chat, options: processedOptions })
        : mediaPrep.sendToChat(chat, processedOptions);
  } catch (error) {
    // A synchronous throw never reaches the store, so stop waiting and report
    // the send error instead of keeping a listener that cannot resolve.
    ownMessage.reject(error);
    sendMsgResult = Promise.reject(error);
  }

  // A rejected send also means the message was never added to the store.
  sendMsgResult.catch((error) => ownMessage.reject(error));

  const message = await ownMessage.promise;

  let sendResult: any = null;

  if (options.waitForAck) {
    sendResult = await sendMsgResult;
  }

  return {
    id: message.id.toString(),
    ack: message.ack!,
    sendMsgResult: sendResult,
  };
}

/**
 * Returns a File with the product image.
 *
 * The catalog keeps the image in memory once it was rendered, so the cached
 * file is used when available and the CDN URL is only a fallback.
 */
async function getProductImageFile(product: ProductModel): Promise<File> {
  try {
    const cachedFile = product.getHeadImageFile();

    if (cachedFile) {
      return cachedFile;
    }
  } catch {
    // Image not cached yet, download it below
  }

  const url = product.imageCdnUrl || product.getPreviewImage()?.mediaUrl;

  if (!url) {
    throw new WPPError(
      'product_image_not_found',
      `Product ${product.id} has no image to send`,
      { productId: String(product.id) }
    );
  }

  try {
    return await convertToFile(url);
  } catch {
    // WhatsApp media servers do not always allow a plain fetch from another
    // origin, an <img> element is not subject to that restriction
    const { data } = await downloadImage(url);

    return convertToFile(data);
  }
}

function getBusinessOwnerJid(product: ProductModel): string {
  const wid: Wid | undefined = product.catalogWid || getMyUserWid();

  if (!wid) {
    throw new WPPError(
      'product_business_owner_not_found',
      'Could not resolve the business owner of the product'
    );
  }

  return wid.toJid();
}

interface OwnMessageWait {
  promise: Promise<MsgModel>;
  /**
   * Stops waiting and rejects with `error`, so a failed send is reported
   * instead of leaving the `add` listener behind.
   */
  reject: (error: unknown) => void;
}

function waitForOwnMessage(chat: ChatModel, id: MsgKey): OwnMessageWait {
  let detach = () => {};

  let rejectWait: (error: unknown) => void = () => {};

  const promise = new Promise<MsgModel>((resolve, reject) => {
    rejectWait = reject;

    function fn(msg: MsgModel) {
      if (msg.id === id) {
        detach();
        resolve(msg);
      }
    }

    detach = () => chat.msgs.off('add', fn);

    chat.msgs.on('add', fn);
  });

  return {
    promise,
    reject(error: unknown) {
      detach();
      rejectWait(error);
    },
  };
}
