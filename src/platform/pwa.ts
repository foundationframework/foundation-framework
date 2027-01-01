// @ottili/foundation-framework — subpath "./platform/pwa"
//
// The installed-web-app host. Same capability record as the browser, one difference that matters.
//
// A PWA can be launched offline, which means the degraded snapshot is not an edge case here but
// the normal cold-start path. That is also why the TTL ceiling is not negotiable: an installed
// app that trusted a day-old snapshot would show a navigation tree that a revoked employee could
// still open, for a day.

import type { HostProbe, PlatformCapabilities } from './web.js';

export const MODULE_ID = 'ottili.foundation.framework/platform/pwa' as const;

export interface PwaProbe extends HostProbe {
  readonly hasServiceWorker: boolean;
  readonly standalone: boolean;
}

export function describePwa(probe: PwaProbe): PlatformCapabilities & {
  readonly offlineCapable: boolean;
} {
  return Object.freeze({
    id: 'pwa' as const,
    crossTabSync: probe.hasBroadcastChannel,
    eventStream: probe.hasEventSource,
    streamingUpload: probe.hasTransformStream,
    persistentStorage: probe.hasStorage,
    // Offline capability requires both a service worker and somewhere to keep the snapshot. One
    // without the other is an app that launches and then cannot say anything.
    offlineCapable: probe.hasServiceWorker && probe.hasStorage,
  });
}
