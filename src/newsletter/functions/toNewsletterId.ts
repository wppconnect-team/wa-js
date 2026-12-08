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

import { Wid } from '../../whatsapp';

/**
 * Serialize a newsletter id argument
 *
 * The newsletter actions validate the id with `String#includes` and pass it to
 * native bindings, so a `Wid` object (as returned by `chat.id`) must be
 * serialized first. A plain string is returned untouched, which keeps the
 * existing validation and error messages for malformed input.
 */
export function toNewsletterId(id: string | Wid): string {
  if (typeof id === 'string') {
    return id;
  }

  return id?.toString?.() ?? '';
}
