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

import { assertFindChat, assertWid } from '../../assert';
import { Wid } from '../../whatsapp';
import { sendDelete } from '../../whatsapp/functions';

/**
 * Delete a chat
 *
 * @category Chat
 */
async function _delete(chatId: string | Wid) {
  const wid = assertWid(chatId);

  const chat = await assertFindChat(wid);

  const action: Promise<any> | undefined = sendDelete(chat);
  const request = chat.promises.sendDelete;
  let status = 200;
  let actionFailed = false;
  const actionSettled = action
    ? action.then(
        () => undefined,
        () => {
          actionFailed = true;
        }
      )
    : Promise.resolve();

  if (request) {
    const result = await request.catch(() => ({
      status: 500,
    }));
    status = result?.status || status;
  }

  await actionSettled;
  if (actionFailed && status >= 200 && status < 300) {
    status = 500;
  }

  return {
    wid,
    status,
  };
}

// Avoid reserved word error
export { _delete as delete };
