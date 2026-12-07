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

import { BackendEventBus, Cmd } from '../../whatsapp';

/**
 * Check is main interface is authenticated and loaded, bot not synced
 *
 * @example
 * ```javascript
 * const isMainLoaded = WPP.conn.isMainLoaded();
 * ```
 */
export function isMainLoaded(): boolean {
  if (typeof Cmd.isMainLoaded === 'boolean') {
    return Cmd.isMainLoaded;
  }

  /**
   * WhatsApp moved the startup flag out of `Cmd`; the backend event bus keeps
   * it as `isMainStreamReadyMd`. WhatsApp itself waits for this flag before
   * processing the history sync, so it means the main interface is loaded.
   */
  return BackendEventBus?.isMainStreamReadyMd === true;
}
