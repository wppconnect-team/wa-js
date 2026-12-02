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

import * as loader from '../../loader';
import {
  fetchRemoteLinkPreviewData,
  generateThumbnailLinkPreviewData,
} from '../../util/linkPreview';
import { wrapModuleFunction } from '../../whatsapp/exportModule';
import {
  fetchLinkPreview,
  findFirstWebLink,
  getABPropConfigValue,
  LinkPreviewResult,
  LinkUrlData,
} from '../../whatsapp/functions';
import { RawMessage } from '..';

export interface LinkPreviewOptions {
  /**
   * Send text message with link preview
   *
   * @default true
   *
   * @example
   * ```javascript
   * // Automatic detection
   * WPP.chat.sendTextMessage('[number]@c.us', 'See https://www.youtube.com/watch?v=v1PBptSDIh8');
   *
   * // Overriding the title and description
   * WPP.chat.sendTextMessage('[number]@c.us', 'See https://www.youtube.com/watch?v=v1PBptSDIh8', {
   *   linkPreview: {
   *     title: 'Another text',
   *     description: 'Another description'
   *   }
   * });
   * ```
   */
  linkPreview?:
    | boolean
    | {
        title?: string;
        description?: string;
        canonicalUrl?: string;
        matchedText?: string;
        richPreviewType?: number;
        thumbnail?: string;
        doNotPlayInline: boolean;
      };
}

/**
 * Prepare a message for link preview
 *
 * @category Message
 * @internal
 */
export async function prepareLinkPreview<T extends RawMessage>(
  message: T,
  options: LinkPreviewOptions
): Promise<T> {
  if (!options.linkPreview) {
    return message as any;
  }

  if (options.linkPreview) {
    const override =
      typeof options.linkPreview === 'object' ? options.linkPreview : {};

    const text = message.type === 'chat' ? message.body : '';

    if (text) {
      try {
        const link = findFirstWebLink(text);
        if (link) {
          const preview = await fetchProgrammaticLinkPreview(link);
          if (preview?.data) {
            options.linkPreview = { ...preview.data, ...override };
          }
        }
      } catch (_error) {}
    }
  }

  if (typeof options.linkPreview === 'object') {
    message.subtype = 'url';
    message = {
      ...message,
      ...options.linkPreview,
    };
  }

  return message;
}

// Keep remote preview enrichment scoped to WPP messages. Replacing WhatsApp's
// native generator also affects the interactive composer and its result contract.
async function fetchProgrammaticLinkPreview(
  link: LinkUrlData
): Promise<LinkPreviewResult | null> {
  const nativePreview = await fetchLinkPreview(link);
  if (nativePreview?.data) {
    return nativePreview;
  }

  try {
    const previewData = await fetchRemoteLinkPreviewData(link.url);
    if (!previewData) {
      return null;
    }

    const { imageUrl, ...data } = previewData;
    const thumbnailData = imageUrl
      ? await generateThumbnailLinkPreviewData(imageUrl).catch(() => null)
      : {};

    return {
      url: link.url,
      data: { ...data, ...thumbnailData },
    };
  } catch (_error) {
    return null;
  }
}

loader.onFullReady(() => {
  wrapModuleFunction(getABPropConfigValue, (func, ...args) => {
    const [key] = args;
    switch (key) {
      case 'link_preview_wait_time':
        return 7;
    }
    return func(...args);
  });
});
