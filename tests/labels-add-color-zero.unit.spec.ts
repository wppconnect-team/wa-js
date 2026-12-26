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

const palette = ['#ff9485', '#64c4ff', '#ffd429'];

class WPPError extends Error {
  constructor(
    readonly code: string,
    message?: string
  ) {
    super(message);
  }
}

function loadModule(relativePath: string, mocks: Record<string, unknown>) {
  const exports: any = {};
  runInNewContext(
    transpileModule(readFileSync(path.join(__dirname, relativePath), 'utf8'), {
      compilerOptions: { module: ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      require(id: string) {
        if (id in mocks) return mocks[id];
        throw new Error(`Unexpected dependency: ${id}`);
      },
    }
  );
  return exports;
}

function addNewLabelApi({
  generatedColor = 1 as number | undefined,
}: { generatedColor?: number } = {}) {
  const calls: any[] = [];
  const generated = { calls: 0 };
  const label = { id: '42', name: 'Family', colorIndex: 0 };
  const functions = {
    getAllLabelColors: () => palette,
    getNextLabelId: async () => 41,
    labelAddAction: async (...args: any[]) => {
      calls.push(args);
    },
  };
  const exports = loadModule('../src/labels/functions/addNewLabel.ts', {
    '../../assert': {
      assertIsBusiness: () => {},
      assertColor: (color: number) =>
        color > 0 ? color : 0xffffffff + Number(color) + 1,
    },
    '../../util': { WPPError },
    '../../whatsapp/functions': functions,
    '.': {
      colorIsInLabelPalette: async (color: string | number) =>
        palette.includes(color.toString()) ||
        palette[parseInt(color.toString(), 10)] !== undefined,
      getLabelById: async () => label,
      getNewLabelColor: async () => {
        generated.calls += 1;
        if (generatedColor === undefined) {
          throw new WPPError('cannot_get_color', `Can't get new label color`);
        }
        return generatedColor;
      },
    },
  });

  return { addNewLabel: exports.addNewLabel, calls, generated };
}

function getNewLabelColorApi(nextColor: number | undefined) {
  const exports = loadModule('../src/labels/functions/getNewLabelColor.ts', {
    '../../assert': {
      assertIsBusiness: () => {},
      assertColor: (color: number) =>
        typeof color === 'number'
          ? color > 0
            ? color
            : 0xffffffff + Number(color) + 1
          : NaN,
    },
    '../../util': { WPPError },
    '../../whatsapp': {
      LabelStore: {
        getNextAvailableColor: async () => nextColor,
      },
    },
  });

  return { getNewLabelColor: exports.getNewLabelColor };
}

test('addNewLabel applies palette index 0 instead of generating a color', async () => {
  const api = addNewLabelApi();

  await api.addNewLabel('Family', { labelColor: 0 });

  expect(api.calls).toEqual([['Family', 0]]);
  expect(api.generated.calls).toBe(0);
});

test('addNewLabel generates a color when labelColor is omitted', async () => {
  const api = addNewLabelApi({ generatedColor: 2 });

  await api.addNewLabel('Family');

  expect(api.calls).toEqual([['Family', 2]]);
  expect(api.generated.calls).toBe(1);
});

test('addNewLabel treats an empty color string as omitted', async () => {
  const api = addNewLabelApi({ generatedColor: 2 });
  await api.addNewLabel('Family', { labelColor: '' });
  expect(api.calls).toEqual([['Family', 2]]);
  expect(api.generated.calls).toBe(1);
});

test('getNewLabelColor returns palette index 0 from the native color picker', async () => {
  const api = getNewLabelColorApi(0);

  let color: number | undefined;
  let error: any;
  try {
    color = await api.getNewLabelColor();
  } catch (e) {
    error = e;
  }

  expect(error).toBeUndefined();
  expect(color).toBe(0);
});

test('getNewLabelColor keeps a positive palette index and rejects absent color', async () => {
  const positive = getNewLabelColorApi(3);
  expect(await positive.getNewLabelColor()).toBe(3);
  const missing = getNewLabelColorApi(undefined);
  let error: any;
  try {
    await missing.getNewLabelColor();
  } catch (e) {
    error = e;
  }
  expect(error).toMatchObject({ code: 'cannot_get_color' });
});
