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

import { getMessageById } from '../../chat';
import { ensureLazyModule } from '../../loader';
import { WPPError } from '../../util';
import {
  MsgKey,
  StatusV3Model,
  StatusV3Store,
  UserPrefs,
} from '../../whatsapp';
import { revokeStatus } from '../../whatsapp/functions';

export async function remove(msgId: string | MsgKey): Promise<boolean> {
  const msg = await getMessageById(msgId);
  try {
    // The revoke action ships in a lazily bootloaded bundle: without this
    // the binding stays undefined and every remove fails (#3719).
    await ensureLazyModule('WAWebRevokeStatusAction');
    // The self status can be keyed by LID even when a phone-number WID exists.
    let status: StatusV3Model | undefined = StatusV3Store.getMyStatus?.();
    if (!status) {
      const lid = UserPrefs.getMaybeMeLidUser?.();
      if (lid) {
        status = StatusV3Store.get(lid);
      }
    }
    if (!status) {
      const pn = UserPrefs.getMaybeMePnUser?.();
      if (pn) {
        status = StatusV3Store.get(pn);
      }
    }
    if (!status) {
      throw new Error('Own status is unavailable');
    }

    await revokeStatus(status as any, msg);
    return true;
  } catch (_error) {
    throw new WPPError(
      'error_on_remove_status',
      `Error on remove status with id ${msgId.toString()}`
    );
  }
}
