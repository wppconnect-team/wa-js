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

import { WPPError } from '../src/util/errors';

function wid(id: string) {
  return {
    isGroup: () => id.endsWith('@g.us'),
    toJid: () => id,
    toString: () => id,
  };
}

function loadGetSubgroups(groups: Record<string, any>) {
  const exports: any = {};
  const context = createContext({
    exports,
    require(id: string) {
      if (id === '../../util') return { WPPError };
      if (id === '../../whatsapp') {
        return {
          GroupMetadataStore: {
            get: (id: string) => groups[id],
          },
        };
      }
      throw new Error(`Unexpected dependency: ${id}`);
    },
  });
  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, '../src/community/functions/getSubgroups.ts'),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    context
  );
  return exports.getSubgroups as (id: any) => any[];
}

test('returns the joined subgroups of a community', () => {
  const subgroups = [wid('111@g.us'), wid('222@g.us')];
  const getSubgroups = loadGetSubgroups({
    '999@g.us': { isParentGroup: true, joinedSubgroups: subgroups },
  });

  expect(getSubgroups('999@g.us')).toBe(subgroups);
  expect(getSubgroups(wid('999@g.us'))).toBe(subgroups);
});

test('returns the subgroups of the parent community for a linked group', () => {
  const subgroups = [wid('111@g.us'), wid('333@g.us')];
  const getSubgroups = loadGetSubgroups({
    '111@g.us': { parentGroup: wid('999@g.us') },
    '999@g.us': { isParentGroup: true, joinedSubgroups: subgroups },
  });

  expect(getSubgroups('111@g.us')).toBe(subgroups);
});

test('reports the missing parent of a linked group', () => {
  const getSubgroups = loadGetSubgroups({
    '111@g.us': { parentGroup: wid('999@g.us') },
  });

  try {
    getSubgroups('111@g.us');
    throw new Error('should have thrown');
  } catch (error) {
    expect(error).toBeInstanceOf(WPPError);
    expect((error as WPPError).code).toBe('group_not_exist');
    expect((error as Error).message).toContain('999@g.us');
  }
});

test('returns an empty list for a community without subgroups', () => {
  const getSubgroups = loadGetSubgroups({
    '999@g.us': { isParentGroup: true },
  });

  expect(getSubgroups('999@g.us')).toEqual([]);
});

test('throws is_not_community for a regular group instead of a TypeError', () => {
  const getSubgroups = loadGetSubgroups({
    '444@g.us': { joinedSubgroups: [] },
  });

  expect(() => getSubgroups('444@g.us')).toThrow(WPPError);
  try {
    getSubgroups('444@g.us');
  } catch (error) {
    expect(error).toBeInstanceOf(WPPError);
    expect((error as WPPError).code).toBe('is_not_community');
    expect((error as Error).message).toContain('444@g.us');
  }
});

test('throws group_not_exist when the group is not cached', () => {
  const getSubgroups = loadGetSubgroups({});

  try {
    getSubgroups('555@g.us');
    throw new Error('should have thrown');
  } catch (error) {
    expect(error).toBeInstanceOf(WPPError);
    expect((error as WPPError).code).toBe('group_not_exist');
  }
});
