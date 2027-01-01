// @ottili/foundation-framework — subpath "./platform/web"
//
// What the host can actually do, as a capability record rather than a user-agent test.
//
// Feature detection, not platform detection. "Is this Electron" is the wrong question and the
// answer changes with every release; "does this host have a `BroadcastChannel`" is the question
// the code actually has, and it stays true. The three platform adapters differ only in what they
// detect and what they can offer, which is why they share this shape.

export const MODULE_ID = 'ottili.foundation.framework/platform/web' as const;

export interface PlatformCapabilities {
  readonly id: 'web' | 'pwa' | 'desktop';
  /** Cross-tab session and preference synchronisation. Absent in SSR and some webviews. */
  readonly crossTabSync: boolean;
  /** Server-sent events. Absent in Node without a polyfill; the poll fallback covers it. */
  readonly eventStream: boolean;
  /** Streaming request bodies, which is what the upload progress path needs. */
  readonly streamingUpload: boolean;
  /** Partitioned local storage for the degraded snapshot. Absent means no snapshot at all. */
  readonly persistentStorage: boolean;
}

export interface HostProbe {
  readonly hasBroadcastChannel: boolean;
  readonly hasEventSource: boolean;
  readonly hasTransformStream: boolean;
  readonly hasStorage: boolean;
}

/**
 * Describe a host from a probe.
 *
 * The probe is a parameter rather than read from globals, so this is testable and so the package
 * keeps its promise not to touch globals. The web adapter in a real browser is called with a
 * probe the composition root fills in.
 */
export function describePlatform(probe: HostProbe): PlatformCapabilities {
  return Object.freeze({
    id: 'web',
    crossTabSync: probe.hasBroadcastChannel,
    eventStream: probe.hasEventSource,
    streamingUpload: probe.hasTransformStream,
    persistentStorage: probe.hasStorage,
  });
}
