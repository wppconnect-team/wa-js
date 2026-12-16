/*!
 * Copyright 2023 WPPConnect Team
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

import * as loader from '../loader';
import { ContactModel, functions } from '../whatsapp';

loader.onLoggedIn(applyPatch);

/**
 * getUserhash was removed from WAWebContactGetters in WA ~2.3000.1043126001,
 * reimplement the same logic using WAMd5 when it is missing. Read it from that
 * module: searching for a missing function loads every WhatsApp module.
 */
// TODO: drop the native branch once no version in wa-version/html has
// WAWebContactGetters.getUserhash (removed around 2.3000.1043126001).
function getUserhash(contact: ContactModel) {
  let native: unknown;
  try {
    native = loader.loadModule('WAWebContactGetters')?.getUserhash;
  } catch (_error) {
    // The webpack loader throws for a module id it does not know.
  }
  if (typeof native === 'function') return native(contact);
  return contact.id.isUser()
    ? functions.md5((contact.id.user || '') + 'WA_ADD_NOTIF')
    : null;
}

function applyPatch() {
  const funcs: {
    [key: string]: (...args: any[]) => any;
  } = {
    isMyContact: functions.getIsMyContact,
    mentionName: functions.getMentionName,
    notifyName: functions.getNotifyName,
    pnForLid: functions.getPnForLid,
    displayNameOrPnForLid: functions.getDisplayNameOrPnForLid,
    formattedPhone: functions.getFormattedPhone,
    userid: functions.getUserid,
    userhash: getUserhash,
    searchName: functions.getSearchName,
    searchVerifiedName: functions.getSearchVerifiedName,
    header: functions.getHeader,
    isMe: functions.getIsMe,
    isUser: (contact: ContactModel) => () => contact.id.isUser(),
    isGroup: (contact: ContactModel) => () => contact.id.isGroup(),
    isBroadcast: (contact: ContactModel) => () => contact.id.isBroadcast(),
    isPSA: (contact: ContactModel) => () => contact.id.isPSA(),
    isIAS: functions.getIsIAS,
    isSupportAccount: functions.getIsSupportAccount,
    formattedShortNameWithNonBreakingSpaces:
      functions.getFormattedShortNameWithNonBreakingSpaces,
    formattedShortName: functions.getFormattedShortName,
    formattedName: functions.getFormattedName,
    formattedUser: functions.getFormattedUser,
    isWAContact: functions.getIsWAContact,
    canRequestPhoneNumber: functions.getCanRequestPhoneNumber,
    showBusinessCheckmarkAsPrimary: functions.getShowBusinessCheckmarkAsPrimary,
    showBusinessCheckmarkAsSecondary:
      functions.getShowBusinessCheckmarkAsSecondary,
    showBusinessCheckmarkInChatlist:
      functions.getShowBusinessCheckmarkInChatlist,
    isDisplayNameApproved: functions.getIsDisplayNameApproved,
    shouldForceBusinessUpdate: functions.getShouldForceBusinessUpdate,
  };

  for (const attr in funcs) {
    const func = funcs[attr];
    if (typeof (ContactModel.prototype as any)[attr] === 'undefined') {
      Object.defineProperty(ContactModel.prototype, attr, {
        get: function () {
          return func(this);
        },
        configurable: true,
      });
    }
  }
}
