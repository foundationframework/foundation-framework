// @ottili/foundation-framework — subpath "./shell"
//
// Shell composition: which regions exist, what each one is allowed to contain, and what the
// degraded snapshot does to them.
//
// Renderer-independent. `foundation-ui` will draw these regions for the web and `foundation-tui`
// for the terminal (workstream E); what lives here is the decision about *what* is composed,
// which both renderers must agree on or a Rooke user and a web user see different products.

import type { ShellContribution } from '@ottili/foundation-contracts/manifest';
import type { FeatureState } from '@ottili/foundation-contracts/renderer';
import { allowsMutation } from '@ottili/foundation-contracts/renderer';
import type { RuntimeSnapshot } from './runtime.js';

export const MODULE_ID = 'ottili.foundation.framework/shell' as const;

export type ShellRegion =
  | 'brand'
  | 'primary_navigation'
  | 'company_switcher'
  | 'product_switcher'
  | 'command_palette'
  | 'quick_create'
  | 'notifications'
  | 'actor_menu'
  | 'content'
  | 'inspector'
  | 'degraded_banner';

export interface ShellPlan {
  readonly regions: readonly ShellRegion[];
  /** Regions that are present but must not accept input. */
  readonly disabled: readonly ShellRegion[];
  readonly bannerKey: string | null;
  readonly mutationsAllowed: boolean;
}

const ALWAYS: readonly ShellRegion[] = Object.freeze([
  'brand',
  'primary_navigation',
  'company_switcher',
  'actor_menu',
  'content',
]);

/**
 * What a degraded snapshot leaves standing.
 *
 * Chapter 25: "While active, all mutations, permission-sensitive routes, action discovery and
 * realtime are disabled." Expressed as a region list rather than as four booleans, because four
 * booleans is four places to forget one — and the one that gets forgotten is action discovery,
 * which is the one that leaks what a company has bought.
 */
const SNAPSHOT_REGIONS: readonly ShellRegion[] = Object.freeze([
  'brand',
  'primary_navigation',
  'content',
  'degraded_banner',
]);

export function planShell(input: {
  readonly contribution: ShellContribution;
  readonly snapshot: RuntimeSnapshot;
  readonly onDegradedSnapshot: boolean;
}): ShellPlan {
  if (input.onDegradedSnapshot) {
    return {
      regions: SNAPSHOT_REGIONS,
      // The switcher stays visible and inert: hiding it makes the shell look broken, while
      // leaving it live would let someone switch into a company the snapshot says nothing about.
      disabled: ['company_switcher', 'primary_navigation'],
      bannerKey: 'foundation.degraded.snapshot',
      mutationsAllowed: false,
    };
  }

  const regions: ShellRegion[] = [...ALWAYS];
  if (input.contribution.command_palette) regions.push('command_palette');
  if (input.contribution.quick_create) regions.push('quick_create');
  if (input.contribution.inspector) regions.push('inspector');
  regions.push('product_switcher', 'notifications');
  if (input.snapshot.degraded.length > 0) regions.push('degraded_banner');

  const mutationsAllowed =
    allowsMutation(input.snapshot.state) && input.snapshot.session.status === 'active';

  return {
    regions,
    // Quick create and the palette both start mutations. When the state does not allow one they
    // are disabled rather than removed, so the affordance stays where the user expects it and
    // says why it cannot be used.
    disabled: mutationsAllowed ? [] : ['quick_create', 'command_palette'],
    bannerKey: input.snapshot.degraded[0]?.messageKey ?? null,
    mutationsAllowed,
  };
}

/** Whether the content region should render product content or an interstitial. */
export function contentMode(state: FeatureState): 'product' | 'interstitial' {
  switch (state.state) {
    case 'ready':
    case 'stale':
    case 'partial':
    case 'empty':
      return 'product';
    default:
      return 'interstitial';
  }
}
