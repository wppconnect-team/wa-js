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

import { internalEv } from '../../eventEmitter';
import * as loader from '../../loader';
import { Cmd } from '../../whatsapp';
import { isMainLoaded } from '../functions/isMainLoaded';

loader.onInjected(register);

function register() {
  let emitted = false;

  const trigger = async () => {
    if (emitted) return;

    emitted = true;
    internalEv.emit('conn.main_loaded');
  };

  /**
   * When WA-JS is injected into a page that is already loaded the main
   * interface is ready long before this listener exists, so emit now instead
   * of waiting for an event that already happened.
   */
  if (isMainLoaded()) {
    trigger();
    return;
  }

  /**
   * Current builds announce the main stream readiness on `Cmd`; older builds
   * emitted `main_loaded` instead.
   */
  Cmd.once('main_loaded', trigger);
  Cmd.once('main_stream_mode_ready_from_bridge', trigger);
}
