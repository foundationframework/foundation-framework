// @ottili/foundation-framework — subpath "./security"
//
// Content-Security-Policy construction for a product app (Blueprint ch. 21 — Extension Runtime,
// and the sandbox iframe whose host the policy has to allow).
//
// Ported from `F@dd5b635:foundation-security/src/csp.ts` in foundation-2.1. Behaviour is
// unchanged and its twenty-one tests port with it; what changed is the address. In 2.1 this was a
// package of its own (`@ottili/foundation-security`, private, unbuilt, exporting straight from
// TypeScript source). Here it is a named subpath of the flat v2 line, compiled into `dist/` like
// every other export, so `check-exports.mjs` proves it installs the way a product installs it
// rather than resolving back to `src`.
//
// WHY A NONCE AND NOT `unsafe-inline`
// ----------------------------------
// Next's App Router emits inline bootstrap and hydration scripts. Allowing `'unsafe-inline'` for
// scripts would satisfy them and remove the single protection CSP exists to provide — any injected
// `<script>` would also run. So the middleware mints a per-request nonce, Next stamps it onto its
// own scripts, and `'strict-dynamic'` lets those scripts load the chunks they need without the
// policy having to enumerate every hashed filename.
//
// `style-src` keeps `'unsafe-inline'`, and that is a deliberate, narrower concession: the design
// system sets CSS custom properties inline for theming and density, and the data grid computes
// sticky offsets as inline styles. A style injection is a defacement risk, not a code-execution
// one, and removing it would mean either a second nonce plumbed through every style attribute or
// dropping runtime theming. Stated here rather than left for someone to discover.
//
// ROLLOUT
// -------
// `mode: "report-only"` emits `Content-Security-Policy-Report-Only`, which browsers evaluate and
// report without blocking. That is how a first CSP is deployed safely — enforcing blind is exactly
// the silent breakage the note this was ported from warned about ("getting this wrong silently
// breaks the app rather than failing loudly"). `mode: "enforce"` is the same policy in the
// enforcing header; a product flips it once its reports are clean.
//
// The other three exports are the two the port names plus the policy builder they are made of.
// `buildCspHeaders` cannot be understood or tested without them: the header *is* the policy, and
// the tests that matter most assert on directives inside it. Publishing only the two entry points
// would hide the part a product has to get right.

export const MODULE_ID = 'ottili.foundation.framework/security' as const;

export type CspMode = 'enforce' | 'report-only';

export interface CspOptions {
  /** Per-request nonce, base64. Required in enforce mode — without it Next's own scripts are blocked. */
  readonly nonce?: string;
  readonly mode?: CspMode;
  /**
   * Origins the app calls: the Unified API, Ottili Auth, realtime endpoints.
   *
   * Same-origin is always allowed. Anything here is *additional*, so an app proxying its API
   * through Next rewrites needs none of it.
   */
  readonly connectOrigins?: readonly string[];
  /** Origins serving images beyond same-origin and data: URIs — an avatar or logo CDN. */
  readonly imageOrigins?: readonly string[];
  /** Origins serving fonts. */
  readonly fontOrigins?: readonly string[];
  /**
   * Origins allowed to be framed *by* this app — the extension sandbox host (Blueprint ch. 21).
   *
   * Empty means `frame-src 'none'`: a product with no extension host must not be able to embed
   * anything, which is the default that makes the sandbox opt-in.
   */
  readonly frameOrigins?: readonly string[];
  /** Where violation reports are POSTed. */
  readonly reportUri?: string;
  /**
   * Relaxes the policy for `next dev`, which uses eval for hot reloading and websockets for HMR.
   *
   * Never set in production: `'unsafe-eval'` is precisely what the policy is for.
   */
  readonly development?: boolean;
}

/** The header name for the chosen mode. */
export function cspHeaderName(mode: CspMode = 'enforce'): string {
  return mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
}

function directive(name: string, values: readonly string[]): string {
  return `${name} ${values.join(' ')}`;
}

/** Deduplicates while preserving order, so the header stays readable and diffable. */
function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Builds the policy string.
 *
 * Deliberately no `*` anywhere and no blanket `https:`: a wildcard source is a policy that permits
 * whatever an attacker can host, which is indistinguishable from having no policy for the
 * directives that matter.
 */
export function buildContentSecurityPolicy(options: CspOptions = {}): string {
  const {
    nonce,
    connectOrigins = [],
    imageOrigins = [],
    fontOrigins = [],
    frameOrigins = [],
    reportUri,
    development = false,
  } = options;

  const scriptSrc = unique([
    "'self'",
    nonce ? `'nonce-${nonce}'` : '',
    // With a nonce, `strict-dynamic` lets the trusted bootstrap load its own chunks, so the policy
    // does not have to list every hashed filename — and browsers that honour it then *ignore*
    // 'self', which is why it is only used when a nonce exists.
    nonce ? "'strict-dynamic'" : '',
    // Next's dev server compiles with eval. Production never gets this.
    development ? "'unsafe-eval'" : '',
  ]);

  const connectSrc = unique([
    "'self'",
    ...connectOrigins,
    // HMR websocket, dev only.
    ...(development ? ['ws:', 'wss:'] : []),
  ]);

  const directives = [
    directive('default-src', ["'self'"]),
    directive('base-uri', ["'self'"]),
    // No plugins, ever.
    directive('object-src', ["'none'"]),
    directive('script-src', scriptSrc),
    // See the module docstring: inline styles are load-bearing for theming and sticky columns.
    directive('style-src', unique(["'self'", "'unsafe-inline'"])),
    directive('img-src', unique(["'self'", 'data:', 'blob:', ...imageOrigins])),
    directive('font-src', unique(["'self'", 'data:', ...fontOrigins])),
    directive('connect-src', connectSrc),
    directive('frame-src', frameOrigins.length > 0 ? unique(frameOrigins) : ["'none'"]),
    // Clickjacking: the modern equivalent of X-Frame-Options, which stays set alongside it for
    // older browsers.
    directive('frame-ancestors', ["'none'"]),
    directive('form-action', ["'self'"]),
    // Blocks a plain-HTTP subresource from silently downgrading the page.
    'upgrade-insecure-requests',
  ];

  if (reportUri) directives.push(directive('report-uri', [reportUri]));

  return directives.join('; ');
}

/**
 * A per-request nonce.
 *
 * `crypto.getRandomValues` rather than `Math.random`: a predictable nonce is a nonce an attacker
 * can reuse, which makes the whole policy decorative. Edge and Node both expose Web Crypto, which
 * is what lets this run in Next middleware.
 */
export function createCspNonce(): string {
  const bytes = new Uint8Array(16);
  const source = (globalThis as { crypto?: Crypto }).crypto;
  if (!source?.getRandomValues) {
    throw new Error(
      'Web Crypto is unavailable, so a secure CSP nonce cannot be generated. Refusing to emit a predictable one.',
    );
  }
  source.getRandomValues(bytes);
  // btoa is available in Edge, Node 16+ and browsers alike.
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * The header pair for a request: the policy, plus the nonce echoed for the app to read.
 *
 * Next's App Router reads the nonce from the request's `Content-Security-Policy` header itself, so
 * middleware must set it on the *request* it forwards as well as on the response.
 */
export function buildCspHeaders(options: CspOptions = {}): { name: string; value: string } {
  return {
    name: cspHeaderName(options.mode ?? 'enforce'),
    value: buildContentSecurityPolicy(options),
  };
}
