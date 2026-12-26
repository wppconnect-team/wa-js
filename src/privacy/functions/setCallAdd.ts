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

/**
 * Set who can call you.
 *
 * @example
 * ```javascript
 * await WPP.privacy.setCallAdd('all');
 * await WPP.privacy.setCallAdd('known');
 * await WPP.privacy.setCallAdd('contacts');
 * await WPP.privacy.setCallAdd('screen');
 * ```
 *
 * @category Privacy
 */

import { ensureLazyModule } from '../../loader';
import { WPPError } from '../../util';
import {
  getUserPrivacySettings,
  setPrivacyForOneCategory,
} from '../../whatsapp/functions';

export enum setCallAddTypes {
  all = 'all',
  known = 'known',
  contacts = 'contacts',
  screen = 'screen',
}
export async function setCallAdd(
  value: `${setCallAddTypes}`
): Promise<setCallAddTypes | undefined> {
  if (
    typeof value !== 'string' ||
    !Object.values<string>(setCallAddTypes).includes(value)
  ) {
    throw new WPPError(
      'incorrect_type',
      `Incorrect type ${value || '<empty>'} for set call add privacy`,
      {
        value,
      }
    );
  }
  await ensureLazyModule('WAWebSetPrivacyForOneCategoryAction');
  await setPrivacyForOneCategory({
    name: 'calladd',
    value: value,
  });
  const current = getUserPrivacySettings().callAdd;
  return Object.values(setCallAddTypes).find((entry) => entry === current);
}
