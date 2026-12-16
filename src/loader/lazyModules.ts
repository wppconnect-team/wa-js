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

/**
 * Where to find a module that is not part of the eagerly loaded bundles.
 */
export interface LazyModuleSource {
  /**
   * Bootloader components whose resource bundle defines the module, in the
   * order they should be tried. Names not present in the live component map
   * are skipped.
   */
  components: string[];
  /**
   * Used to rediscover candidates from the live component map when none of
   * `components` exists anymore (e.g. WhatsApp renamed them). Matching
   * component names are tried after the explicit ones.
   */
  pattern?: RegExp;
  /**
   * `JSResourceForInteraction` names whose bundle defines the module, tried
   * after the components. Their resources are only known once a bundle that
   * references them was fetched.
   */
  resources?: string[];
}

/**
 * Modules that live in a lazily bootloaded resource bundle.
 *
 * On WhatsApp Web >= 2.3000 the Meta module graph is split into resource
 * bundles the Bootloader fetches on demand. A module whose bundle the current
 * session never happened to need is simply absent from the module registry, so
 * `searchId()` cannot find it however many times it re-scans — the binding
 * stays `undefined` for the whole life of the page.
 *
 * The Bootloader can only be asked to fetch a bundle by *component* name (see
 * `Bootloader.__debug.componentMap`); the module ids a bundle defines are not
 * published anywhere on the page, so the mapping cannot be derived at runtime
 * and has to be recorded here.
 *
 * Measured on WA 2.3000.1045220589: a fresh session that never opens the
 * forward UI registers 13327 modules, none of them `WAWebChatForwardMessage`.
 * Bootloading `WAWebMediaForwardMediaMsg` registers 220 more (~25ms) and both
 * forward modules become resolvable.
 */
export const LAZY_MODULES: {
  readonly [moduleId: string]: LazyModuleSource;
} = {
  // WA 2.3000.1049703040-alpha: the label utility component loads the native
  // persistence action without opening a drawer or changing any lists.
  WAWebListsActions: {
    components: ['WAWebSmbMarkAsXLabelAction'],
    pattern: /Lists.*(?:Drawer|Settings|Manage)|SmbMarkAsXLabel/,
  },
  // Verified on a cold QR page in WA 2.3000.1046899131. These components
  // register the original exports without opening UI or invoking actions.
  WAWebGenerateEventCallLink: {
    components: ['WAWebEventsCreateEventModalFlow.react'],
    pattern: /EventsCreateEvent/,
  },
  WAWebGroupGetCommunityParticipantsJob: {
    // WA 2.3000.1051690951 moved the job out of the member modal bundle.
    // Loading the action registers the job without querying participants.
    components: [
      'WAWebQueryAndUpdateCommunityParticipantsAction',
      'WAWebViewCommunityMembersModal.react',
    ],
    pattern: /QueryAndUpdateCommunityParticipants|ViewCommunityMembers/,
    // WA >= 2.3000.1054241206: the action is no longer a component, the
    // member modal bundle loads it on interaction.
    resources: ['WAWebQueryAndUpdateCommunityParticipantsAction'],
  },
  // Verified on WA 2.3000.1058925602: the cart flow bundle registers the
  // bridge and the add, update and delete actions, without opening the cart.
  WAWebBizAddProductToCartAction: {
    components: ['WAWebBizCartFlow'],
    pattern: /BizCartFlow/,
  },
  WAWebBizCartBridge: {
    components: ['WAWebBizCartFlow'],
    pattern: /BizCartFlow/,
  },
  WAWebBizDeleteProductFromCartAction: {
    components: ['WAWebBizCartFlow'],
    pattern: /BizCartFlow/,
  },
  WAWebBizUpdateProductQuantityCartAction: {
    components: ['WAWebBizCartFlow'],
    pattern: /BizCartFlow/,
  },
  WAWebSetPrivacyForOneCategoryAction: {
    components: ['WAWebPrivacyVisibilityEditDrawer.react'],
    pattern: /PrivacyVisibility/,
  },
  // WA105424: the profile resource registers the bridge, updater and About
  // constants without opening the drawer or fetching/changing account data.
  WAWebContactTextStatusBridge: {
    components: ['WAWebProfileDrawer.react'],
    pattern: /^WAWebProfileDrawer/,
  },
  // The profile drawer registers the setter without changing the profile.
  WAWebSetPushnameConnAction: {
    components: ['WAWebProfileDrawer.react'],
    pattern: /^WAWebProfileDrawer/,
  },
  // The new-group flow registers createGroup without creating a group.
  WAWebGroupCreateJob: {
    components: ['WAWebNewGroupFlow.react'],
    pattern: /NewGroupFlow/,
  },
  // Lazy since WA ~2.3000.1049748952; the business profile drawer bundle
  // registers the job without opening the drawer.
  WAWebBusinessProfileJob: {
    components: ['WAWebBizRefreshedProfileDrawer.react'],
    pattern: /BizRefreshedProfile|BizProfile/,
  },
  // Lazy since WA ~2.3000.1052599095, shipped in the same bundle.
  WAWebMediaProduct: {
    components: ['WAWebBizRefreshedProfileDrawer.react'],
    pattern: /BizRefreshedProfile|BizProfile|ProductCatalog/,
  },
  // Both forward modules ship in the same bundle, so either entry recovers
  // the other. `WAWebMediaForwardMediaMsg` is preferred because it is a plain
  // utility module: requiring it has no UI side effects, unlike the `.react`
  // flow components that also pull this bundle.
  WAWebChatForwardMessage: {
    components: [
      'WAWebMediaForwardMediaMsg',
      'WAWebForwardMessageFlow.react',
      'WAWebForwardMessageModal.react',
    ],
    pattern: /forward/i,
  },
  WAWebForwardMessagesToChat: {
    components: [
      'WAWebMediaForwardMediaMsg',
      'WAWebForwardMessageFlow.react',
      'WAWebForwardMessageModal.react',
    ],
    pattern: /forward/i,
  },
  // Moved out of the eagerly loaded bundles in WA ~2.3000.1045986927. Only
  // `.react` flows pull this bundle, so there is no side-effect-free utility
  // component to prefer; `WAWebDeactivateCommunityDrawer.react` is first
  // because its bundle set is by far the smallest (18 chunks against 39+).
  WAWebGroupCommunityJob: {
    components: [
      'WAWebDeactivateCommunityDrawer.react',
      'WAWebCommunityFlow.react',
      'WAWebNewGroupFlow.react',
    ],
    pattern: /communit/i,
  },
  // Verified on WA 2.3000.1047548844: a session that never opens the group
  // "Invite via link" drawer registers neither module. Bootloading
  // `WAWebGroupInviteLinkDrawer.react` registers both, since they ship in the
  // same resource bundle.
  WAWebMexFetchGroupInviteCodeJob: {
    components: ['WAWebGroupInviteLinkDrawer.react'],
    pattern: /GroupInvite/i,
  },
  WAWebGroupInviteJob: {
    components: ['WAWebGroupInviteLinkDrawer.react'],
    pattern: /GroupInvite/i,
  },
  // Verified on WA 2.3000.1050564944: bootloading the status drawer flow
  // registers the revoke action without opening any status. The action
  // module is absent from sessions that never render the status viewer.
  WAWebRevokeStatusAction: {
    components: ['WAWebStatusDrawerFlow.react'],
    pattern: /StatusDrawerFlow/,
  },
  // WA 2.3000.1049703040-alpha: VoIP modules only ship in lazy bundles.
  // The stack implementation bundle also defines the outgoing signaling
  // sender, and the call buttons bundle defines the call starters.
  WAWebVoipSendSignalingXmpp: {
    components: ['WAWebVoipStackInterfaceImpl'],
    pattern: /^WAWebVoipStackInterface/,
  },
  WAWebVoipStartCall: {
    components: ['WAWebCallButtons.react', 'WAWebVoipCallsTabDrawerFlow.react'],
    pattern: /CallButtons|VoipCallsTab/,
  },
  WAWebVoipCreateCallLink: {
    components: [
      'WAWebVoipCallsTabResolveCallInfo',
      'WAWebVoipCreateCallLinksPopup.react',
    ],
    pattern: /VoipCreateCallLink|VoipCallsTab/,
  },
  // Verified on WA 2.3000.1057683895: a cold session registers neither the
  // catalog collection job nor the create/delete/update collection mutations.
  // Bootloading the catalog management flow registers all of them, so the
  // collection APIs failed with "is not a function" until that screen was
  // opened. Loading the flow does not open any UI or change the catalog.
  WAWebProductCollectionsJob: {
    components: ['WAWebBizCatalogManagementFlow.react'],
    pattern: /BizCatalogManagementFlow|ProductCatalog.*Flow/,
  },
};

/**
 * Upper bound on how many components discovered through
 * {@link LazyModuleSource.pattern} are tried, so a loose pattern can never
 * make WA-JS download a large part of the application.
 */
export const MAX_DISCOVERED_COMPONENTS = 8;
