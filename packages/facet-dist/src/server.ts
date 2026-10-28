import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isIP } from 'node:net'
import { componentIdentity } from './identity.js'
import type { FacetConfig } from './config.js'

export interface FacetHost {
  readonly url: string
  /** Resolves when a graceful stop has been requested through the host's control path. */
  readonly shutdownRequested: Promise<void>
  close(): Promise<void>
}

/**
 * `/api` and `/health` are proxied to Core so the browser sees one origin.
 *
 * This is not a preference. The built UI constructs every request relative, Core answers no CORS
 * preflight, and the UI sends `X-Lens-Client-Kind` / `X-Lens-Browser-Fingerprint` / `X-Lens-Project-Id`,
 * which force one. A cross-origin base URL therefore cannot work against Core as it is, so the host
 * puts the assets and the API on the same origin instead.
 */
const PROXY_PREFIXES = ['/api/', '/health/'] as const

/**
 * The host's own health lives under `/facet/` because `/health/` belongs to Core through the proxy
 * above. Without the separate prefix a manager polling `/health/live` would be told about Core and
 * conclude the Facet was healthy whenever Core was.
 */
const HEALTH_PREFIX = '/facet/health/'

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8'
}

/** The built assets sit at the package root, one level above both `src/` and `dist/`. */
export const assetsRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function startHost(config: FacetConfig, assets = assetsRoot): Promise<FacetHost> {
  const root = resolve(assets)
  if (!existsSync(join(root, 'index.html'))) {
    throw new Error(`No built Facet assets at ${root}. Run the build before starting the host.`)
  }
  const upstream = new URL(config.core.baseUrl)

  let signalShutdown: () => void = () => undefined
  const shutdownRequested = new Promise<void>((resolvePromise) => { signalShutdown = resolvePromise })

  const server = createServer((incoming, response) => {
    const path = (incoming.url ?? '/').split('?')[0] ?? '/'
    if (path.startsWith(HEALTH_PREFIX)) {
      health(incoming, response, path.slice(HEALTH_PREFIX.length), () => { signalShutdown() })
      return
    }
    if (path.startsWith('/api/') && !loopbackAddress(incoming.socket.remoteAddress)) {
      send(response, 403, { error: { code: 'HTTPS_REQUIRED', message: 'Use a local TLS reverse proxy for remote API access.' } })
      return
    }
    if (path.startsWith('/api/') && !trustedBrowserRequest(incoming, config.listen.host)) {
      send(response, 403, { error: { code: 'REQUEST_ORIGIN_FORBIDDEN', message: 'The request origin does not match this Facet host.' } })
      return
    }
    if (PROXY_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      proxy(incoming, response, upstream)
      return
    }
    serveAsset(root, path, response)
  })
  // An idle SSE subscription must not be cut by the host; Core owns that stream's lifetime.
  server.timeout = 0
  server.headersTimeout = 0
  server.requestTimeout = 0
  server.keepAliveTimeout = 0

  return new Promise<FacetHost>((resolvePromise, reject) => {
    server.on('error', (error: NodeJS.ErrnoException) => {
      reject(error.code === 'EADDRINUSE'
        ? new Error(`Port ${config.listen.port} is already in use. Stop whatever holds it, or change "listen.port".`)
        : error)
    })
    server.listen(config.listen.port, config.listen.host, () => {
      resolvePromise({
        url: `http://${config.listen.host}:${config.listen.port}`,
        shutdownRequested,
        close: () => closeServer(server)
      })
    })
  })
}

function health(incoming: IncomingMessage, response: ServerResponse, route: string, requestShutdown: () => void): void {
  if (route === 'live' && incoming.method === 'GET') {
    send(response, 200, { status: 'live', ...summary() })
    return
  }
  if (route === 'ready' && incoming.method === 'GET') {
    // The host is ready as soon as it is listening with assets present. It deliberately does not
    // report Core's reachability: a manager tracks Core through Core's own health, and folding that
    // in here would make a stopped Core look like a broken Facet.
    send(response, 200, { status: 'ready', ...summary() })
    return
  }
  if (route === 'shutdown' && incoming.method === 'POST') {
    // Not gated by any client allowlist -- the Facet has none, and stopping the host has to work
    // regardless. Restricted to loopback instead, because `listen.host` may be a LAN address and an
    // unauthenticated remote stop would be a trivial denial of service.
    if (!loopbackAddress(incoming.socket.remoteAddress)) {
      send(response, 403, { error: { code: 'SHUTDOWN_FORBIDDEN', message: 'Shutdown may only be requested from the local machine.' } })
      return
    }
    // Acknowledge first, stop after the response has left the socket. A manager observes Stopped by
    // polling, so a dropped acknowledgement is indistinguishable from a route that does not exist.
    response.once('finish', () => { requestShutdown() })
    send(response, 202, { status: 'stopping', ...summary() })
    return
  }
  send(response, 404, { error: { code: 'NOT_FOUND', message: `No Facet health route at ${route}.` } })
}

function summary(): Readonly<Record<string, unknown>> {
  const identity = componentIdentity()
  return {
    component: identity.component,
    software_version: identity.softwareVersion,
    protocols: { ...identity.protocols },
    pid: process.pid
  }
}

function send(response: ServerResponse, status: number, body: Readonly<Record<string, unknown>>): void {
  const payload = JSON.stringify(status < 400 ? { data: body } : body)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(payload)
}

/**
 * Streams through without buffering, which is what `/api/v1/events` needs: the SSE subscription has
 * to reach the browser as it is written, and any accumulate-then-forward proxy turns live updates
 * into a stalled page. No compression is added, for the same reason.
 */
function proxy(incoming: IncomingMessage, response: ServerResponse, upstream: URL): void {
  const headers = { ...incoming.headers }
  delete headers.host
  // Facet owns this hop. Client-supplied forwarding claims must never become pairing eligibility.
  for (const name of ['forwarded', 'via', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port']) delete headers[name]
  headers['x-forwarded-for'] = incoming.socket.remoteAddress ?? 'unknown'
  headers['x-forwarded-proto'] = 'http'
  const hostHeader = incoming.headers.host
  if (typeof hostHeader === 'string' && hostHeader !== '') headers['x-forwarded-host'] = hostHeader
  const send = upstream.protocol === 'https:' ? httpsRequest : httpRequest
  const port = upstream.port === '' ? (upstream.protocol === 'https:' ? 443 : 80) : Number(upstream.port)
  const forwarded = send(
    { host: upstream.hostname, port, method: incoming.method, path: incoming.url, headers },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
      upstreamResponse.pipe(response)
    }
  )
  forwarded.on('error', () => {
    if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify({ error: { code: 'CORE_UNREACHABLE', message: 'lens-core is not accepting requests.' } }))
  })
  incoming.pipe(forwarded)
}

/**
 * Serves a built asset, falling back to `index.html` so client-side routes survive a reload. The
 * fallback is what makes a deep link work on refresh instead of 404ing.
 */
function serveAsset(root: string, path: string, response: ServerResponse): void {
  const candidate = safeJoin(root, path)
  const file = candidate !== null && isFile(candidate) ? candidate : join(root, 'index.html')
  const type = MEDIA_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
  // Hashed asset names are immutable; index.html must never be cached or a rebuild is invisible.
  const cache = file.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable'
  response.writeHead(200, { 'content-type': type, 'cache-control': cache })
  createReadStream(file).pipe(response)
}

/** Rejects any path that escapes the asset root, so a crafted URL cannot read the filesystem. */
function safeJoin(root: string, path: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const joined = resolve(root, `.${normalize(decoded)}`)
  return joined === root || joined.startsWith(root + sep) ? joined : null
}

function loopbackAddress(address: string | undefined): boolean {
  // Absent for a non-IP socket. Refusing is the safe answer: the caller cannot be shown to be local.
  if (address === undefined) return false
  // A dual-stack listener reports an IPv4 peer in mapped form.
  const normalized = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address
  return normalized === '::1' || (isIP(normalized) === 4 && normalized.startsWith('127.'))
}

function trustedBrowserRequest(request: IncomingMessage, listenHost: string): boolean {
  const host = request.headers.host
  if (typeof host !== 'string' || request.headers['sec-fetch-site'] === 'cross-site') return false
  try {
    const target = new URL(`http://${host}`)
    if (target.username || target.password || target.pathname !== '/' || target.search || target.hash) return false
    const hostname = target.hostname.replace(/^\[|\]$/gu, '')
    if (hostname !== 'localhost' && !loopbackAddress(hostname) && hostname !== listenHost) return false
    const origin = request.headers.origin
    if (origin === undefined) return true
    const source = new URL(origin)
    return (source.protocol === 'http:' || source.protocol === 'https:') && source.host === target.host
  } catch { return false }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolvePromise) => {
    server.closeAllConnections()
    server.close(() => resolvePromise())
  })
}
