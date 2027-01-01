// @ottili/foundation-framework — subpath "./platform/desktop"
//
// The desktop webview host.
//
// The one rule this adapter exists to state: a desktop host has a filesystem and a keychain, and
// Foundation uses neither. The session stays a host-scoped http-only cookie held by the webview,
// exactly as in a browser. A desktop build that stored a refresh token in a file would have
// created a credential with no revocation path and no expiry the server could enforce — the
// keychain is the product's business if it has one, not Foundation's.

import type { HostProbe, PlatformCapabilities } from './web.js';

export const MODULE_ID = 'ottili.foundation.framework/platform/desktop' as const;

export interface DesktopProbe extends HostProbe {
  /** The host process can open a system browser for the interactive auth surface. */
  readonly hasExternalBrowser: boolean;
}

export function describeDesktop(probe: DesktopProbe): PlatformCapabilities & {
  readonly externalAuthBrowser: boolean;
} {
  return Object.freeze({
    id: 'desktop' as const,
    crossTabSync: probe.hasBroadcastChannel,
    eventStream: probe.hasEventSource,
    streamingUpload: probe.hasTransformStream,
    persistentStorage: probe.hasStorage,
    externalAuthBrowser: probe.hasExternalBrowser,
  });
}

/** Foundation never writes a credential to disk. Stated as a constant so a test can assert it. */
export const WRITES_CREDENTIALS_TO_DISK = false as const;
