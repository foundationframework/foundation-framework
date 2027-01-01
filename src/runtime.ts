// @ottili/foundation-framework — subpath "./runtime"
//
// `FoundationProductRuntime`: the composition layer above the packages, and the only object a
// product shell has to hold.
//
// `O@5af72b13:packages/foundation/framework/src/ProductRuntime.tsx` was the same idea as a React
// component, and its own header explains why it existed: HQ, Console and LD3 each carried about
// two hundred lines of identical wiring, and the duplication had already drifted. That reasoning
// stands. What changes is the shape.
//
// This runtime is headless. `foundation-framework` declares `B/N/S/T` in the package matrix,
// which means it has to run in a terminal, and a React component cannot. So the state machine,
// the ports and the transitions live here, and `@ottili/foundation-react` binds them to React
// while `@ottili/foundation-tui` will bind the same object to a terminal. Both read one
// `RuntimeSnapshot`, so a web user and a Rooke user cannot be shown two different answers.
//
// What a product still owns: its manifest, its message catalogue, its own domain data and its
// own surfaces. Everything below that line is platform behaviour, and a product reimplementing
// it is the duplication this file removes the reason for.

import type { FoundationContext } from '@ottili/foundation-core';
import { planDegradations } from '@ottili/foundation-core';
import type { DegradedPlan, DegradableService } from '@ottili/foundation-core';
import { contextChanges, requiresScopeReset } from '@ottili/foundation-core/context';
import type { ContextChange } from '@ottili/foundation-core/context';
import { resolveNavigation } from '@ottili/foundation-core/navigation';
import { mergeNavigation } from '@ottili/foundation-core/merge';
import { listSettings } from '@ottili/foundation-core/settings';
import type { SettingsEntry } from '@ottili/foundation-core/settings';
import { effectiveAppearance } from '@ottili/foundation-core/customization';
import type { EffectiveAppearance } from '@ottili/foundation-core/customization';
import { createTranslator } from '@ottili/foundation-core/i18n';
import type { MessageCatalogue } from '@ottili/foundation-core/i18n';
import type { TelemetryEvent, TelemetrySink } from '@ottili/foundation-core/observability';
import { NULL_SINK } from '@ottili/foundation-core/observability';
import type { FeatureState } from '@ottili/foundation-contracts/renderer';
import type {
  ProductRuntimeManifest,
  ResolvedNavigationItem,
} from '@ottili/foundation-contracts/manifest';
import type {
  FoundationActionSummary,
  FoundationBootstrap,
} from '@ottili/foundation-contracts/bootstrap';
import { preferencesFromWire } from '@ottili/foundation-core/context';
import { loadBootstrap } from '@ottili/foundation-client/bootstrap';
import type { FoundationTransport, RequestScope } from '@ottili/foundation-client/transport';
import { FoundationStream } from '@ottili/foundation-client/streaming';
import type { StreamPorts } from '@ottili/foundation-client/streaming';
import { applySessionEvent, INITIAL_SESSION } from '@ottili/foundation-auth/session';
import type { SessionEvent, SessionState } from '@ottili/foundation-auth/session';

export const MODULE_ID = 'ottili.foundation.framework/runtime' as const;

export interface RuntimeSnapshot {
  readonly context: FoundationContext | null;
  readonly session: SessionState;
  readonly state: FeatureState;
  readonly navigation: readonly ResolvedNavigationItem[];
  readonly actions: readonly FoundationActionSummary[];
  readonly settings: readonly SettingsEntry[];
  readonly appearance: EffectiveAppearance | null;
  readonly degraded: readonly DegradedPlan[];
  readonly staleSurfaces: readonly string[];
}

/**
 * Everything the runtime needs from outside itself.
 *
 * All of it injected, none of it read from a global. Chapter 15: "No package may read global
 * environment variables directly; configuration enters through a typed composition root." This
 * interface is that root, and it is what lets the same runtime be driven by a browser, by the
 * Lab's fake server and by a test with a frozen clock.
 */
export interface RuntimePorts {
  readonly transport: FoundationTransport;
  readonly stream?: StreamPorts;
  readonly telemetry?: TelemetrySink;
  readonly now: () => string;
  /** Company- and product-partitioned storage for the degraded snapshot. Optional. */
  readonly snapshotStore?: {
    read(key: string): Promise<unknown | null>;
    write(key: string, value: unknown): Promise<void>;
    purge(key: string): Promise<void>;
  };
}

export interface RuntimeConfig {
  readonly manifest: ProductRuntimeManifest;
  readonly catalogue: MessageCatalogue;
  readonly ports: RuntimePorts;
  readonly foundationVersion?: string;
}

const LOADING: FeatureState = Object.freeze({ state: 'loading' });

export class FoundationProductRuntime {
  readonly #config: RuntimeConfig;
  readonly #listeners = new Set<() => void>();
  readonly #telemetry: TelemetrySink;
  readonly #translate: ReturnType<typeof createTranslator>;
  #snapshot: RuntimeSnapshot;
  #stream: FoundationStream | null = null;

  public constructor(config: RuntimeConfig) {
    this.#config = config;
    this.#telemetry = config.ports.telemetry ?? NULL_SINK;
    this.#translate = createTranslator(config.catalogue);
    this.#snapshot = Object.freeze({
      context: null,
      session: INITIAL_SESSION,
      state: LOADING,
      navigation: [],
      actions: [],
      settings: [],
      appearance: null,
      degraded: [],
      staleSurfaces: [],
    });
  }

  public snapshot(): RuntimeSnapshot {
    return this.#snapshot;
  }

  public subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  public emit(event: TelemetryEvent): void {
    this.#telemetry.emit(event);
  }

  public translate(key: string, values?: Readonly<Record<string, string | number>>): string {
    return values === undefined ? this.#translate(key) : this.#translate(key, { values });
  }

  /** The degradable dependencies the read model reported as not healthy. */
  static #degradedFrom(document: FoundationBootstrap): readonly DegradableService[] {
    const known: readonly DegradableService[] = ['ai', 'files', 'notifications', 'search', 'flows'];
    return document.services
      .filter((service) => service.state !== 'healthy')
      .map((service) => service.service_id.split('.').at(-1) as DegradableService)
      .filter((id): id is DegradableService => known.includes(id));
  }

  #publish(patch: Partial<RuntimeSnapshot>): void {
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch });
    for (const listener of this.#listeners) listener();
  }

  /**
   * Load bootstrap for a scope and adopt it, or fail closed.
   *
   * A contract violation produces `contract_mismatch`, not `failed`, and the two render
   * differently on purpose: a wrong body is not a transient outage and offering a retry for it
   * teaches people to mash a button that cannot work.
   */
  public async start(scope: RequestScope): Promise<RuntimeSnapshot> {
    this.#publish({ state: LOADING });
    const started = Date.now();
    const outcome = await loadBootstrap(this.#config.ports.transport, {
      scope,
      productId: this.#config.manifest.product_id,
    });

    if (!outcome.ok) {
      if ('contract' in outcome) {
        this.emit({
          name: 'foundation.contract.violation',
          contractId: 'contract://platform/foundation/v2',
          reason: outcome.reason,
          trace: { requestId: 'n/a', traceId: 'n/a' },
        });
        this.#publish({
          state: { state: 'contract_mismatch', reason: outcome.reason as never },
        });
        return this.#snapshot;
      }
      // A contract violation the SDK caught — a malformed envelope, an unknown envelope
      // version — is still a contract violation, not an outage. Rendering it as `failed` would
      // offer a retry for something a retry cannot fix, which is the distinction chapter 36
      // asks for between a dependency failure and a wrong answer.
      if (outcome.problem.code === 'contract_violation') {
        this.emit({
          name: 'foundation.contract.violation',
          contractId: 'contract://platform/foundation/v2',
          reason: 'contract_violation',
          trace: { requestId: outcome.problem.request_id, traceId: outcome.problem.trace_id },
        });
        this.#publish({ state: { state: 'contract_mismatch', reason: 'contract_violation' } });
        return this.#snapshot;
      }
      this.#publish({
        state: {
          state: 'failed',
          request_id: outcome.problem.request_id,
          retryable: outcome.problem.status >= 500,
        },
      });
      return this.#snapshot;
    }

    // The manifest is client-supplied data. A manifest naming a product the server did not grant
    // is either a misconfigured build or an attempt to compose a surface for a product this
    // company does not have, and both are refused here rather than rendered.
    if (outcome.context.product.productId !== this.#config.manifest.product_id) {
      this.#publish({ state: { state: 'contract_mismatch', reason: 'product_scope_mismatch' } });
      return this.#snapshot;
    }

    this.#adopt(outcome.context, outcome.document);
    this.emit({
      name: 'foundation.bootstrap.loaded',
      revision: outcome.context.revision,
      durationMs: Date.now() - started,
      trace: { requestId: 'n/a', traceId: 'n/a' },
    });
    return this.#snapshot;
  }

  /**
   * Adopt a validated bootstrap.
   *
   * One pass over the whole document: the context drives scoping and authorization, the
   * presentation blocks drive what is drawn. Splitting them across two entry points was the
   * first shape this took, and it made it possible to have a context from one revision and a
   * navigation tree from another — which is precisely the inconsistency `revision` exists to
   * make impossible.
   */
  #adopt(context: FoundationContext, document: FoundationBootstrap): void {
    const changes = contextChanges(this.#snapshot.context, context);
    const merged = mergeNavigation(document.navigation, this.#config.manifest.navigation);
    this.#publish({
      context,
      state: { state: 'ready' },
      navigation: resolveNavigation(merged.merged, context),
      actions: document.actions,
      settings: listSettings(this.#config.manifest.settings, context),
      appearance: effectiveAppearance(
        document.customization,
        preferencesFromWire(document.preferences),
      ),
      degraded: planDegradations(FoundationProductRuntime.#degradedFrom(document)),
      staleSurfaces: [],
      session: applySessionEvent(this.#snapshot.session, {
        type: 'established',
        generation: context.session.generation,
        scopeEpoch: context.session.scopeEpoch,
        expiresAt: context.session.expiresAt,
        assuranceLevel: context.session.assuranceLevel,
      }).state,
    });
    // A contribution the server's navigation had no place for is reported rather than dropped
    // silently: a product whose menu entry never appears should find out from a diagnostic, not
    // from a customer.
    for (const rejection of merged.rejected) {
      this.emit({
        name: 'foundation.contract.violation',
        contractId: 'contract://platform/foundation/v2',
        reason: `navigation_contribution_${rejection.reason}`,
        trace: { requestId: rejection.id, traceId: 'n/a' },
      });
    }
    if (requiresScopeReset(changes)) this.#onScopeReset(changes);
  }

  #onScopeReset(changes: readonly ContextChange[]): void {
    void changes;
    this.emit({ name: 'foundation.scope.reset', cancelled: 0, droppedCaches: 0 });
  }

  /**
   * Switch company.
   *
   * The order is the safety property. Cancel the previous scope's work first — a request still
   * in flight writes its result into a cache after the cache was cleared, and the entry it
   * leaves belongs to the company the user just left. Then reset local state, then load.
   */
  public async switchCompany(to: RequestScope): Promise<RuntimeSnapshot> {
    const cancelled = this.#config.ports.transport.switchScope(to);
    this.#stream?.close();
    this.#stream = null;
    await this.purgeSnapshot();
    this.#publish({
      state: LOADING,
      navigation: [],
      actions: [],
      settings: [],
      appearance: null,
      staleSurfaces: [],
      degraded: [],
    });
    this.emit({ name: 'foundation.scope.reset', cancelled, droppedCaches: 1 });
    return this.start(to);
  }

  /** Apply an auth event. The machine refuses a stale generation; the runtime just records it. */
  public applySession(event: SessionEvent): SessionState {
    const transition = applySessionEvent(this.#snapshot.session, event);
    if (transition.refused === null) this.#publish({ session: transition.state });
    return transition.state;
  }

  /** Open the realtime channel for the current scope. */
  public openStream(url: string, scope: RequestScope): FoundationStream | null {
    const ports = this.#config.ports.stream;
    if (ports === undefined) return null;
    this.#stream = new FoundationStream({
      url,
      scope,
      ports,
      onStatus: (status) => {
        this.emit({
          name: 'foundation.stream.state',
          state:
            status.state === 'open'
              ? 'connected'
              : status.state === 'polling'
                ? 'polling'
                : status.state === 'reconnecting'
                  ? 'disconnected'
                  : 'disconnected',
          scopeEpoch: status.scopeEpoch,
        });
      },
      onResyncRequired: (keys) => {
        this.#publish({ staleSurfaces: [...new Set([...this.#snapshot.staleSurfaces, ...keys])] });
      },
    });
    this.#stream.open();
    return this.#stream;
  }

  public get stream(): FoundationStream | null {
    return this.#stream;
  }

  /** Storage key for the degraded snapshot: company- and product-partitioned, as chapter 25 asks. */
  public snapshotKey(scope: RequestScope): string {
    return `ottili.degraded.${scope.companyId}.${scope.productId}.${scope.subjectId}`;
  }

  public async purgeSnapshot(): Promise<void> {
    const context = this.#snapshot.context;
    const store = this.#config.ports.snapshotStore;
    if (context === null || store === undefined) return;
    await store.purge(
      this.snapshotKey({
        companyId: context.company.companyId,
        productId: context.product.productId,
        subjectId: context.actor.subjectId,
        scopeEpoch: context.session.scopeEpoch,
      }),
    );
  }

  /** Mark surfaces stale from outside — a cross-tab broadcast, a manual refresh. */
  public markStale(keys: readonly string[]): void {
    this.#publish({ staleSurfaces: [...new Set([...this.#snapshot.staleSurfaces, ...keys])] });
  }

  public clearStale(keys: readonly string[]): void {
    const drop = new Set(keys);
    this.#publish({ staleSurfaces: this.#snapshot.staleSurfaces.filter((k) => !drop.has(k)) });
  }
}

export { contextChanges, requiresScopeReset };
