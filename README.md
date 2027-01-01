# @ottili/foundation-framework

Ottili Foundation v2 package, stage **D0**.

Runtime support (declared): `B / N / S / T` (B/N/S/T).
Runtime support proven by the D0 packed-consumer harness: `N, S`.

Public subpaths: `.`, `./runtime`, `./shell`, `./security`, `./platform/web`, `./platform/pwa`, `./platform/desktop`.

D0 contains no domain logic and no service behavior. It fixes the package identity,
export surface and dependency edges so consumers can be tested against real artifacts.

## `./security` — Content-Security-Policy

`buildCspHeaders`, `createCspNonce`, `buildContentSecurityPolicy`, `cspHeaderName`.

Ported from `F@dd5b635:foundation-security/src/csp.ts` in foundation-2.1, which had it as a
private package of its own. It is a subpath here because the flat v2 line has one package fewer
than the 2.1 tree, and because this way it is compiled into `dist/` and installed like anything
else — `scripts/m1/check-exports.mjs` proves a product can resolve it from the packed tarball
instead of reaching back into `src`.

```ts
import { buildCspHeaders, createCspNonce } from '@ottili/foundation-framework/security';

const nonce = createCspNonce();
// Set the header on the request Next forwards as well as on the response: the App Router reads
// the nonce back off the request's own Content-Security-Policy header.
const { name, value } = buildCspHeaders({ nonce, mode: 'report-only' });
```

Ship a first policy in `mode: 'report-only'`. The policy is identical in both modes — promoting a
product from report-only to enforcing changes the header name and nothing else.

Behaviour and its twenty-one ported tests are unchanged from 2.1; see
`tests/foundation/csp-security.test.mjs`.
