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

const SRC = path.join(__dirname, '..', 'src');

function loadModule(
  file: string,
  resolveDependency: (id: string) => unknown = () => {
    throw new Error(`No dependency resolver for ${file}`);
  }
): any {
  const module = { exports: {} as any };
  const context = createContext({
    module,
    exports: module.exports,
    console: { error: () => {}, log: () => {}, warn: () => {} },
    require: (id: string) => resolveDependency(id),
  });

  runInContext(
    transpileModule(readFileSync(path.join(SRC, file), 'utf8'), {
      compilerOptions: { module: ModuleKind.CommonJS },
    }).outputText,
    context
  );

  return module.exports;
}

const errors = loadModule('util/errors.ts');

type ResolveParticipants = (groupId: any, wids: any[]) => Promise<any[]>;
type MembershipAction = (
  groupId: any,
  participants: any[],
  action: string
) => Promise<any[]>;

function loadMembershipFunction(
  file: 'approve' | 'reject',
  options: {
    resolveParticipants: ResolveParticipants;
    membershipAction: MembershipAction;
  }
) {
  return loadModule(`group/functions/${file}.ts`, (id: string) => {
    if (id === '../../assert') {
      return { assertWid: (value: any) => value };
    }
    if (id === '../../util') {
      return { WPPError: errors.WPPError };
    }
    if (id === '../../whatsapp') {
      return {};
    }
    if (id === '../../whatsapp/functions') {
      return { membershipApprovalRequestAction: options.membershipAction };
    }
    if (id === './getMembershipRequestParticipants') {
      return {
        getMembershipRequestParticipants: options.resolveParticipants,
      };
    }
    throw new Error(`Unexpected dependency: ${id}`);
  });
}

async function rejection(call: () => Promise<unknown> | unknown) {
  try {
    await call();
  } catch (error) {
    return error as any;
  }
  return undefined;
}

const GROUP = '123456@g.us';
const MEMBER = '5554999999999@c.us';

test('approve keeps the native failure as the typed error cause', async () => {
  const nativeError = new TypeError(
    "Cannot read properties of undefined (reading 'isPSA')"
  );
  const { approve } = loadMembershipFunction('approve', {
    resolveParticipants: async () => [],
    membershipAction: async () => {
      throw nativeError;
    },
  });

  const error = await rejection(() => approve(GROUP, MEMBER));

  expect(error).toBeInstanceOf(errors.WPPError);
  expect(error.code).toBe('error_on_accept_membership_request');
  expect(error.message).toBe(`Error on accept member on group ${GROUP}`);
  expect(error.cause).toBe(nativeError);
  expect(error.cause.message).toBe(nativeError.message);
});

test('approve keeps a participant lookup failure as the typed error cause', async () => {
  const lookupError = new TypeError(
    "Cannot read properties of undefined (reading 'id')"
  );
  const { approve } = loadMembershipFunction('approve', {
    resolveParticipants: async () => {
      throw lookupError;
    },
    membershipAction: async () => [],
  });

  const error = await rejection(() => approve(GROUP, MEMBER));

  expect(error.code).toBe('error_on_accept_membership_request');
  expect(error.cause).toBe(lookupError);
});

test('reject keeps the native failure as the typed error cause', async () => {
  const nativeError = new Error('Membership request no longer exists');
  const { reject } = loadMembershipFunction('reject', {
    resolveParticipants: async () => [],
    membershipAction: async () => {
      throw nativeError;
    },
  });

  const error = await rejection(() => reject(GROUP, MEMBER));

  expect(error).toBeInstanceOf(errors.WPPError);
  expect(error.code).toBe('error_on_reject_membership_request');
  expect(error.message).toBe(`Error on reject member on group ${GROUP}`);
  expect(error.cause).toBe(nativeError);
});

test('approve and reject still return the native result unchanged', async () => {
  const response = [{ error: null, wid: MEMBER }];
  const calls: Array<{ action: string; participants: any[] }> = [];
  const membershipAction: MembershipAction = async (
    _groupId,
    participants,
    action
  ) => {
    calls.push({ action, participants });
    return response;
  };

  const { approve } = loadMembershipFunction('approve', {
    resolveParticipants: async () => [{ phoneNumber: MEMBER }],
    membershipAction,
  });
  const { reject } = loadMembershipFunction('reject', {
    resolveParticipants: async () => [{ phoneNumber: MEMBER }],
    membershipAction,
  });

  expect(await approve(GROUP, MEMBER)).toBe(response);
  expect(await reject(GROUP, MEMBER)).toBe(response);
  expect(calls).toEqual([
    { action: 'Approve', participants: [{ phoneNumber: MEMBER }] },
    { action: 'Reject', participants: [{ phoneNumber: MEMBER }] },
  ]);
});
