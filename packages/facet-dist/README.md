# @lensagent/facet

The Lens Facet web UI, plus a minimal host that serves it alongside the Lens Core API.

## Running the host

```bash
lens-facet
```

Copy `config/facet.example.jsonc` to `config/facet.jsonc` first. Paths are resolved against the
process working directory, so run the host from its own app root:

```jsonc
{
  "listen": { "host": "127.0.0.1", "port": 4173 },
  "core": { "baseUrl": "http://127.0.0.1:4317" }
}
```

Set `LENS_FACET_CONFIG` to use a different path.

## `core.baseUrl` is a proxy upstream, not a browser URL

The host serves the built UI and reverse-proxies `/api` and `/health` to the configured Core, so the
browser only ever sees one origin.

This is a requirement rather than a convenience. The UI's API client is constructed without a base
URL, so every request it makes is same-origin and relative. Pointing a browser directly at Core
instead does not work today: Core answers no CORS preflight, and the UI sends `X-Lens-Client-Kind`,
`X-Lens-Browser-Fingerprint` and `X-Lens-Project-Id`, which force one. `core.baseUrl` is therefore
where *this host* forwards to — it is never handed to the browser.

Use `https` in `core.baseUrl` when Core has TLS enabled. The certificate must be one this machine
already trusts.

## Health and identity

```text
GET  /facet/health/live       -> 200 { component, software_version, protocols, pid, status }
GET  /facet/health/ready      -> 200 same shape
POST /facet/health/shutdown   -> 202, then the process exits
```

These live under `/facet/` because `/health/` is proxied to Core. A manager polling `/health/live`
would otherwise be told about Core and conclude the Facet was healthy whenever Core was.

`software_version` and `protocols` come from this package's own metadata, so the same values are
readable from the installed package while the process is stopped.

Readiness reports only whether this host is listening with assets present. It deliberately does not
fold in Core's reachability, because a stopped Core would then look like a broken Facet — Core is
tracked through Core's own health.

`shutdown` is restricted to loopback callers. It is not gated by any client allowlist, since the
Facet has none and stopping the host has to work regardless; `listen.host` may be a LAN address, and
an unauthenticated remote stop would be a trivial denial of service. `SIGINT`/`SIGTERM` still work
for an interactive terminal.

## Serving the assets yourself

```js
import { assetsRoot } from '@lensagent/facet'
```

Exported for anything that would rather serve the assets itself — Core's own static route, or another
gateway. The same-origin requirement above still applies, and unknown paths must fall back to
`index.html` so client-side routes survive a reload.

Sourcemaps are excluded from the published package: they embed the original TypeScript.
