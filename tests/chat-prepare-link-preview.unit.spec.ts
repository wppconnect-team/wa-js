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
import { createContext, runInContext } from 'vm';

interface Preview {
  url: string;
  data: { isLoading?: boolean; title?: string; description?: string };
}

function previewApi(
  native: (input: { link: string; isLoading: boolean }) => Preview | null,
  fetchPreview: (link: { url: string }) => Promise<Preview | null> = async () =>
    null
) {
  const functions: Record<string, (...args: any[]) => any> = {
    genMinimalLinkPreview: native,
    getABPropConfigValue: (key: string) => `native:${key}`,
    findFirstWebLink: () => ({ url: 'https://example.com/' }),
    fetchLinkPreview: fetchPreview,
  };
  const exports: {
    prepareLinkPreview?: (
      message: Record<string, unknown>,
      options: { linkPreview: boolean | Record<string, unknown> }
    ) => Promise<Record<string, unknown>>;
  } = {};
  const ready: Array<() => void> = [];
  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/chat/functions/prepareLinkPreview.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    createContext({
      exports,
      require(id: string) {
        if (id === '../../loader') {
          return {
            onFullReady: (callback: () => void) => ready.push(callback),
          };
        }
        if (id === '../../whatsapp/functions') return functions;
        if (id === '../../util/linkPreview') {
          return { fetchRemoteLinkPreviewData: async () => null };
        }
        if (id === '../../whatsapp/exportModule') {
          return {
            wrapModuleFunction(
              func: unknown,
              wrapper: (...args: any[]) => any
            ) {
              const key = Object.keys(functions).find(
                (key) => functions[key] === func
              );
              if (!key) throw new Error('Unknown wrapped function');
              const original = functions[key];
              functions[key] = (...args: unknown[]) =>
                wrapper(original, ...args);
            },
          };
        }
        throw new Error(`Unexpected dependency: ${id}`);
      },
    })
  );
  ready.forEach((callback) => callback());
  return { functions, prepareLinkPreview: exports.prepareLinkPreview! };
}

for (const isLoading of [true, false]) {
  test(`native composer reads a synchronous preview with isLoading=${isLoading}`, () => {
    const input = { link: 'https://example.com/', isLoading };
    const preview = { url: input.link, data: { isLoading } };
    const api = previewApi((received) => {
      expect(received).toBe(input);
      return preview;
    });

    const result = api.functions.genMinimalLinkPreview(input);

    // The native composer reads data immediately, without awaiting a Promise.
    const readyUrl =
      result != null && result.data.isLoading !== true ? result.url : null;
    expect(readyUrl).toBe(isLoading ? null : input.link);
    expect(result).toBe(preview);
  });
}

test('preserves a synchronous null when native previews are unavailable', () => {
  const native = () => null;
  const api = previewApi(native);

  expect(
    api.functions.genMinimalLinkPreview({
      link: 'https://example.com/',
      isLoading: true,
    })
  ).toBeNull();
  expect(api.functions.genMinimalLinkPreview).toBe(native);
});

test('keeps the preview wait configuration scoped to its existing key', () => {
  const api = previewApi(() => null);

  expect(api.functions.getABPropConfigValue('link_preview_wait_time')).toBe(7);
  expect(api.functions.getABPropConfigValue('other')).toBe('native:other');
});

test('explicit message previews still await metadata and preserve overrides', async () => {
  let resolve!: (preview: Preview) => void;
  const fetched = new Promise<Preview>((done) => {
    resolve = done;
  });
  const calls: Array<{ url: string }> = [];
  const api = previewApi(
    () => null,
    (link) => {
      calls.push(link);
      return fetched;
    }
  );
  let completed = false;
  const pending = api
    .prepareLinkPreview(
      { type: 'chat', body: 'See https://example.com/' },
      { linkPreview: { title: 'Custom title', doNotPlayInline: true } }
    )
    .then((message) => {
      completed = true;
      return message;
    });

  await Promise.resolve();
  expect(completed).toBe(false);
  resolve({
    url: 'https://example.com/',
    data: { title: 'Fetched title', description: 'Fetched description' },
  });

  expect(await pending).toMatchObject({
    subtype: 'url',
    title: 'Custom title',
    description: 'Fetched description',
    doNotPlayInline: true,
  });
  expect(calls).toEqual([{ url: 'https://example.com/' }]);
});

test('disabled previews do not fetch metadata or change the message', async () => {
  let calls = 0;
  const api = previewApi(
    () => null,
    async () => {
      calls++;
      return null;
    }
  );
  const message = { type: 'chat', body: 'See https://example.com/' };

  expect(await api.prepareLinkPreview(message, { linkPreview: false })).toBe(
    message
  );
  expect(calls).toBe(0);
});
