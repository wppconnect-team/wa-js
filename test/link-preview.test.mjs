/*!
 * Copyright 2026 WPPConnect Team
 * Licensed under the Apache License, Version 2.0.
 * http://www.apache.org/licenses/LICENSE-2.0
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const filename = fileURLToPath(
  new URL('../src/chat/functions/prepareLinkPreview.ts', import.meta.url)
);
const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2017,
  },
}).outputText;
const url = 'https://example.com/article';
const link = { url, href: url };
const remoteData = {
  title: 'Remote title',
  matchedText: url,
  richPreviewType: 0,
  doNotPlayInline: true,
};

function createHarness({
  remote = async () => remoteData,
  thumbnail = async () => ({ thumbnail: 'image' }),
  native = async () => null,
  find = () => link,
  nativeGenerator = ({ isLoading }) => ({ data: { isLoading } }),
} = {}) {
  const calls = [];
  const ready = [];
  const functions = {
    genMinimalLinkPreview: nativeGenerator,
    getABPropConfigValue: (key) => `configured:${key}`,
    findFirstWebLink: find,
    fetchLinkPreview: (value) => {
      calls.push(['native', value]);
      return native(value);
    },
  };
  const dependencies = {
    '../../loader': { onFullReady: (callback) => ready.push(callback) },
    '../../util/linkPreview': {
      fetchRemoteLinkPreviewData: (value) => {
        calls.push(['remote', value]);
        return remote(value);
      },
      generateThumbnailLinkPreviewData: (value) => {
        calls.push(['thumbnail', value]);
        return thumbnail(value);
      },
    },
    '../../whatsapp/functions': functions,
    '../../whatsapp/exportModule': {
      wrapModuleFunction(target, callback) {
        const key = Object.keys(functions).find(
          (name) => functions[name] === target
        );
        assert.ok(key, 'the hook must target a known native export');
        functions[key] = (...args) => callback(target, ...args);
      },
    },
  };
  const exports = {};
  vm.runInNewContext(
    code,
    {
      exports,
      require(name) {
        assert.ok(
          Object.hasOwn(dependencies, name),
          `unexpected dependency ${name}`
        );
        return dependencies[name];
      },
    },
    { filename }
  );
  ready.forEach((callback) => callback());
  return { ...exports, calls, functions, nativeGenerator };
}

test('initializing WA-JS leaves the native composer preview generator synchronous', () => {
  const harness = createHarness();
  assert.equal(
    harness.functions.genMinimalLinkPreview,
    harness.nativeGenerator
  );
  for (const isLoading of [true, false]) {
    const draft = harness.functions.genMinimalLinkPreview({
      link: url,
      isLoading,
    });
    assert.equal(draft.data.isLoading, isLoading);
  }
  const noPreview = createHarness({ nativeGenerator: () => null });
  assert.equal(noPreview.functions.genMinimalLinkPreview({ link: url }), null);
  assert.deepEqual(harness.calls, []);
  assert.equal(
    harness.functions.getABPropConfigValue('link_preview_wait_time'),
    7
  );
  assert.equal(
    harness.functions.getABPropConfigValue('other'),
    'configured:other'
  );
});

test('disabled previews make no remote requests', async () => {
  const harness = createHarness();
  const message = { type: 'chat', body: url };
  assert.equal(
    await harness.prepareLinkPreview(message, { linkPreview: false }),
    message
  );
  assert.deepEqual(harness.calls, []);
});

test('programmatic previews retain remote data, thumbnails and explicit overrides', async () => {
  const harness = createHarness({
    remote: async () => ({
      ...remoteData,
      imageUrl: 'https://example.com/image.jpg',
    }),
  });
  const result = await harness.prepareLinkPreview(
    { type: 'chat', body: url },
    { linkPreview: { title: 'Custom title', doNotPlayInline: false } }
  );
  assert.equal(result.title, 'Custom title');
  assert.equal(result.thumbnail, 'image');
  assert.equal(result.matchedText, url);
  assert.equal(result.doNotPlayInline, false);
  assert.equal(result.subtype, 'url');
  assert.equal(Object.hasOwn(result, 'imageUrl'), false);
  assert.deepEqual(harness.calls, [
    ['native', link],
    ['remote', url],
    ['thumbnail', 'https://example.com/image.jpg'],
  ]);
});

test('remote previews without images do not generate thumbnails', async () => {
  const harness = createHarness();
  const result = await harness.prepareLinkPreview(
    { type: 'chat', body: url },
    { linkPreview: true }
  );
  assert.equal(result.title, remoteData.title);
  assert.deepEqual(harness.calls, [
    ['native', link],
    ['remote', url],
  ]);
});

test('native product data stays intact without contacting the remote preview service', async () => {
  const nativeData = { title: 'Native product', richPreviewType: 2 };
  const harness = createHarness({
    native: async (value) => {
      assert.equal(value, link);
      return { data: nativeData };
    },
  });
  const result = await harness.prepareLinkPreview(
    { type: 'chat', body: url },
    { linkPreview: true }
  );
  assert.equal(result.title, nativeData.title);
  assert.equal(result.richPreviewType, nativeData.richPreviewType);
  assert.deepEqual(harness.calls, [['native', link]]);
});

for (const failure of ['empty', 'rejected']) {
  test(`a ${failure} remote fallback settles without preview data`, async () => {
    const harness = createHarness({
      remote: async () => {
        if (failure === 'rejected') throw new Error('unavailable');
        return null;
      },
    });
    const message = { type: 'chat', body: url };
    assert.equal(
      await harness.prepareLinkPreview(message, { linkPreview: true }),
      message
    );
    assert.deepEqual(harness.calls, [
      ['native', link],
      ['remote', url],
    ]);
  });
}

test('thumbnail failure retains the text preview', async () => {
  const harness = createHarness({
    remote: async () => ({
      ...remoteData,
      imageUrl: 'https://example.com/image.jpg',
    }),
    thumbnail: async () => {
      throw new Error('thumbnail unavailable');
    },
  });
  const result = await harness.prepareLinkPreview(
    { type: 'chat', body: url },
    { linkPreview: true }
  );
  assert.equal(result.title, remoteData.title);
  assert.equal(Object.hasOwn(result, 'thumbnail'), false);
});

test(
  'native preview rejection settles without sending the URL to the remote provider',
  { timeout: 1000 },
  async () => {
    const harness = createHarness({
      remote: async () => null,
      native: async () => {
        throw new Error('native unavailable');
      },
    });
    const message = { type: 'chat', body: url };
    assert.equal(
      await harness.prepareLinkPreview(message, { linkPreview: true }),
      message
    );
    assert.deepEqual(harness.calls, [['native', link]]);
  }
);

test('explicit preview data survives native preview failure', async () => {
  const harness = createHarness({
    remote: async () => null,
    native: async () => {
      throw new Error('native unavailable');
    },
  });
  const result = await harness.prepareLinkPreview(
    { type: 'chat', body: url },
    { linkPreview: { title: 'Custom title' } }
  );
  assert.equal(result.title, 'Custom title');
  assert.equal(result.subtype, 'url');
});

test('text without a detected link makes no preview requests', async () => {
  const harness = createHarness({ find: () => undefined });
  const message = { type: 'chat', body: 'Hello' };
  assert.equal(
    await harness.prepareLinkPreview(message, { linkPreview: true }),
    message
  );
  assert.deepEqual(harness.calls, []);
});

test('non-chat messages do not trigger remote previews', async () => {
  const harness = createHarness();
  const message = { type: 'image', body: url };
  assert.equal(
    await harness.prepareLinkPreview(message, { linkPreview: true }),
    message
  );
  assert.deepEqual(harness.calls, []);
});
