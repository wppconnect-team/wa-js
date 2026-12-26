/*!
 * Copyright 2023 WPPConnect Team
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

import {
  blobToBase64,
  convertToFile,
  downloadImage,
  resizeImage,
} from '../../util';
import {
  editNewsletterMetadataAction,
  queryNewsletterMetadataByJid,
} from '../../whatsapp/functions';
import { ensureNewsletter } from './ensureNewsletter';

export interface ResultCreateNewsletter {
  idJid: string;
  inviteCode: string;
  inviteLink: string;
  name: string;
  state: string;
  subscribersCount: number;
  description: string | null;
  timestamp: number;
}

/**
 * Edit the newsletter data
 *
 * @example
 * ```javascript
 * // To edit name
 * const code = WPP.newsletter.edit('[newsletter-id]@newsletter', {
 * name: 'New Name'
 * });
 *
 * // To edit description
 * const code = WPP.newsletter.edit('[newsletter-id]@newsletter', {
 * description: 'New description'
 * });
 *
 * // To change picture
 * const code = WPP.newsletter.edit('[newsletter-id]@newsletter', {
 * picture: '<base64_image>'
 * });
 *
 * // To remove picture
 * const code = WPP.newsletter.edit('[newsletter-id]@newsletter', {
 * picture: null
 * });
 * ```
 *
 * @category Newsletter
 */
export async function edit(
  newsletterId: string,
  opts: {
    name?: string;
    description?: string;
    picture?: string | null;
  }
): Promise<ResultCreateNewsletter> {
  let pic: string | undefined = undefined;

  if (opts?.picture) {
    let base64 = opts.picture;
    if (opts.picture.includes('http'))
      ({ data: base64 } = await downloadImage(opts?.picture, 'image/jpeg'));

    const file = await convertToFile(base64 as string);
    const pictureFile = await resizeImage(file, {
      width: 640,
      height: 640,
      mimeType: 'image/jpeg',
      resize: 'cover',
    });
    pic = await blobToBase64(pictureFile);
  }

  const editDescription = typeof opts.description === 'string';
  const editName = typeof opts.name === 'string' && opts.name.length > 0;
  const editPicture = opts.picture === null || !!pic;

  await editNewsletterMetadataAction(
    await ensureNewsletter(newsletterId),
    {
      editDescription,
      editName,
      editPicture,
    },
    {
      name: opts.name,
      description: opts.description,
      picture: opts.picture === null ? null : editPicture ? pic : undefined,
    }
  );

  const result = await queryNewsletterMetadataByJid(newsletterId, {
    picture: true,
    description: true,
    name: true,
    state: true,
    creationTime: true,
  });
  return {
    idJid: result?.idJid,
    inviteCode: result?.newsletterInviteLinkMetadataMixin.inviteCode,
    inviteLink: `https://whatsapp.com/channel/${result?.newsletterInviteLinkMetadataMixin.inviteCode}`,
    name: result?.newsletterNameMetadataMixin?.nameElementValue,
    state: result?.newsletterStateMetadataMixin?.stateType,
    subscribersCount:
      result?.newsletterSubscribersMetadataMixin.subscribersCount,
    description:
      result?.newsletterDescriptionMetadataMixin
        ?.descriptionQueryDescriptionResponseMixin?.elementValue,
    timestamp: result?.newsletterCreationTimeMetadataMixin?.creationTimeValue,
  };
}
