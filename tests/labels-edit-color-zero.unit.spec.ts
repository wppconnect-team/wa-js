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

function labelsApi() {
  const calls: any[] = [];
  const palette = ['#ff9485', '#64c4ff', '#ffd429'];
  const label = {
    id: '42',
    name: 'Family',
    colorIndex: 1,
  };
  const functions = {
    getAllLabelColors: () => palette,
    labelEditAction: async (...args: any[]) => {
      calls.push(args);
    },
  };
  const exports: any = {};

  runInNewContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/labels/functions/editLabel.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    {
      exports,
      require(id: string) {
        if (id === '../../assert') return { assertIsBusiness: () => {} };
        if (id === '../../util') return { WPPError: Error };
        if (id === '../../whatsapp')
          return { LabelStore: { get: () => label } };
        if (id === '../../whatsapp/functions') return functions;
        if (id === '.') {
          return {
            colorIsInLabelPalette: async (color: string | number) =>
              palette.includes(color.toString()) ||
              palette[parseInt(color.toString(), 10)] !== undefined,
            getLabelById: async () => label,
          };
        }
        throw new Error(`Unexpected dependency: ${id}`);
      },
    }
  );

  return { editLabel: exports.editLabel, calls };
}

test('editLabel applies palette index 0 instead of keeping the old color', async () => {
  const api = labelsApi();

  await api.editLabel('42', { labelColor: 0 });

  expect(api.calls).toHaveLength(1);
  expect(api.calls[0]).toEqual(['42', 'Family', 0, 0]);
});

test('editLabel keeps the existing color when labelColor is omitted', async () => {
  const api = labelsApi();

  await api.editLabel('42', {});

  expect(api.calls).toHaveLength(1);
  expect(api.calls[0]).toEqual(['42', 'Family', 0, 1]);
});

test('editLabel treats an empty color string as omitted', async () => {
  const api = labelsApi();
  await api.editLabel('42', { labelColor: '' });
  expect(api.calls).toEqual([['42', 'Family', 0, 1]]);
});
