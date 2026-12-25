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

const roleMethods = [
  'iAmAdmin',
  'iAmMember',
  'iAmSuperAdmin',
  'iAmRestrictedMember',
] as const;

function loadRoleHelper(
  role: (typeof roleMethods)[number],
  selfValue: boolean
) {
  const exports: any = {};
  const ensured: any[] = [];
  const participants: any = {};
  for (const method of roleMethods) {
    participants[method] = () => (method === role ? selfValue : !selfValue);
  }
  const groupId = { toString: () => '123@g.us' };

  runInContext(
    transpileModule(
      readFileSync(
        path.join(__dirname, `../src/group/functions/${role}.ts`),
        'utf8'
      ),
      { compilerOptions: { module: ModuleKind.CommonJS } }
    ).outputText,
    createContext({
      exports,
      require(id: string) {
        if (id === './') {
          return {
            ensureGroup: async (id: any) => {
              ensured.push(id);
              return {
                id,
                groupMetadata: { participants },
              };
            },
          };
        }
        if (id === '../../whatsapp') return {};
        throw new Error(`Unexpected dependency: ${id}`);
      },
    })
  );

  return { fn: exports[role], ensured, groupId };
}

for (const role of roleMethods) {
  for (const selfValue of [true, false]) {
    test(`${role} returns the native ${role}() result (${selfValue})`, async () => {
      const { fn, ensured, groupId } = loadRoleHelper(role, selfValue);
      const result = await fn(groupId);
      expect(result).toBe(selfValue);
      expect(ensured).toEqual([groupId]);
    });
  }
}
