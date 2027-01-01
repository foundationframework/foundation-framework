// @ottili/foundation-framework — subpath "."
//
// `FoundationProductRuntime` and shell composition. Chapter 14 is explicit that this package has
// "no wildcard export of all internals", and the v1 umbrella re-export is exactly what that
// removes: `F@d9643cdb…/packages/foundation/framework` re-exported every package it depended on,
// so a product could reach anything through one import and nothing could be moved without
// breaking someone.
//
// Every export below is named. There is no `export *` anywhere in this package, and the
// boundary gate fails the build if one appears.

export const FOUNDATION_PACKAGE_ID = '@ottili/foundation-framework' as const;
export const FOUNDATION_PACKAGE_VERSION = '3.0.0-alpha.1' as const;
export const FOUNDATION_RUNTIME_SUPPORT = ['B', 'N', 'S', 'T'] as const;
export const MODULE_ID = 'ottili.foundation.framework/index' as const;

export { FoundationProductRuntime, contextChanges, requiresScopeReset } from './runtime.js';
export type { RuntimeConfig, RuntimePorts, RuntimeSnapshot } from './runtime.js';

export { contentMode, planShell } from './shell.js';
export type { ShellPlan, ShellRegion } from './shell.js';

export { describePlatform } from './platform/web.js';
export type { PlatformCapabilities } from './platform/web.js';
