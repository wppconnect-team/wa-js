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

const NEWSLETTER_ID = '120363000000000000@newsletter';

function createApi() {
  const calls: any[][] = [];
  const chat = { id: NEWSLETTER_ID, isNewsletter: true };
  const result = {
    idJid: NEWSLETTER_ID,
    newsletterInviteLinkMetadataMixin: { inviteCode: 'invite-code' },
    newsletterNameMetadataMixin: { nameElementValue: 'Newsletter' },
    newsletterStateMetadataMixin: { stateType: 'ACTIVE' },
    newsletterSubscribersMetadataMixin: { subscribersCount: 10 },
    newsletterDescriptionMetadataMixin: {
      descriptionQueryDescriptionResponseMixin: { elementValue: 'About' },
    },
    newsletterCreationTimeMetadataMixin: { creationTimeValue: 123 },
  };
  const exports: any = {};
  runInNewContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/newsletter/functions/edit.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    {
      exports,
      require(id: string) {
        if (id === '../../util') {
          return {
            blobToBase64: async (file: any) => file.data,
            convertToFile: async (base64: string) => ({ data: base64 }),
            downloadImage: async (url: string) => ({
              data: `downloaded:${url}`,
            }),
            resizeImage: async (file: any) => ({
              data: `resized:${file.data}`,
            }),
          };
        }
        if (id === '../../whatsapp/functions') {
          return {
            editNewsletterMetadataAction: async (...args: any[]) => {
              calls.push(args);
            },
            queryNewsletterMetadataByJid: async () => result,
          };
        }
        if (id === './ensureNewsletter') {
          return { ensureNewsletter: async () => chat };
        }
        throw new Error(`Unexpected dependency: ${id}`);
      },
    }
  );
  return {
    calls,
    chat,
    edit: (opts: any) => exports.edit(NEWSLETTER_ID, opts),
  };
}

test('editing the name keeps the current newsletter picture', async () => {
  const api = createApi();

  await api.edit({ name: 'Renamed' });

  expect(api.calls).toHaveLength(1);
  expect(api.calls[0][0]).toBe(api.chat);
  expect(api.calls[0][1]).toEqual({
    editName: true,
    editDescription: false,
    editPicture: false,
  });
  expect(api.calls[0][2]).toEqual({
    name: 'Renamed',
    description: undefined,
    picture: undefined,
  });
});

test('editing the description keeps the current newsletter picture', async () => {
  const api = createApi();

  await api.edit({ description: 'New description' });

  expect(api.calls[0][1]).toEqual({
    editName: false,
    editDescription: true,
    editPicture: false,
  });
  expect(api.calls[0][2].picture).toBeUndefined();
});

test('an empty description clears it without touching the picture', async () => {
  const api = createApi();

  await api.edit({ description: '' });

  expect(api.calls[0][1]).toEqual({
    editName: false,
    editDescription: true,
    editPicture: false,
  });
  expect(api.calls[0][2]).toEqual({
    name: undefined,
    description: '',
    picture: undefined,
  });
});

test('a new picture is resized and sent with editPicture enabled', async () => {
  const api = createApi();

  await api.edit({ picture: 'https://example.com/picture.jpg' });

  expect(api.calls[0][1]).toEqual({
    editName: false,
    editDescription: false,
    editPicture: true,
  });
  expect(api.calls[0][2]).toEqual({
    name: undefined,
    description: undefined,
    picture: 'resized:downloaded:https://example.com/picture.jpg',
  });
});

test('an explicit null picture removes it', async () => {
  const api = createApi();

  await api.edit({ picture: null });

  expect(api.calls[0][1]).toEqual({
    editName: false,
    editDescription: false,
    editPicture: true,
  });
  expect(api.calls[0][2]).toEqual({
    name: undefined,
    description: undefined,
    picture: null,
  });
});
