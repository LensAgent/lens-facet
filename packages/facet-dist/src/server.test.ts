import { createServer, type IncomingHttpHeaders } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it } from 'vitest'
import { startHost } from './server.js'

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup() })

async function proxyFixture() {
  const requests: IncomingHttpHeaders[] = []
  const upstream = createServer((request, response) => {
    requests.push(request.headers)
    response.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'pair-fixture=opaque; HttpOnly; SameSite=Strict; Path=/' })
    response.end(JSON.stringify({ data: { status: 'pending' }, correlation_id: 'proxy-fixture' }))
  })
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => new Promise<void>(resolve => { upstream.closeAllConnections(); upstream.close(() => resolve()) }))
  const address = upstream.address()
  if (address === null || typeof address === 'string') throw new Error('Missing test listener')
  const reservation = createServer()
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve))
  const reserved = reservation.address()
  if (reserved === null || typeof reserved === 'string') throw new Error('Missing test port')
  await new Promise<void>(resolve => reservation.close(() => resolve()))
  const root = await mkdtemp(join(tmpdir(), 'lens-facet-pair-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'index.html'), '<html>Fixture</html>')
  const host = await startHost({ listen: { host: '127.0.0.1', port: reserved.port }, core: { baseUrl: `http://127.0.0.1:${address.port}` } }, root)
  cleanups.push(() => host.close())
  return { url: host.url, requests }
}

it('preserves browser cookies and overwrites forwarding claims with the actual local hop', async () => {
  const fixture = await proxyFixture()
  const response = await fetch(`${fixture.url}/api/v1/pair/confirm`, {
    method: 'POST', headers: { origin: fixture.url, cookie: 'pair-fixture=opaque', 'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'attacker.invalid', 'x-forwarded-proto': 'https', forwarded: 'for=203.0.113.9' }, body: '{}'
  })
  expect(response.status).toBe(200)
  expect(response.headers.get('set-cookie')).toContain('HttpOnly')
  expect(fixture.requests[0]?.cookie).toBe('pair-fixture=opaque')
  expect(fixture.requests[0]?.['x-forwarded-for']).toBe('127.0.0.1')
  expect(fixture.requests[0]?.['x-forwarded-host']).toBe(new URL(fixture.url).host)
  expect(fixture.requests[0]?.['x-forwarded-proto']).toBe('http')
  expect(fixture.requests[0]?.forwarded).toBeUndefined()
  await response.body?.cancel()
})

it('rejects cross-site requests and untrusted Host names before forwarding any API call', async () => {
  const fixture = await proxyFixture()
  for (const headers of [{ origin: 'https://attacker.invalid' }, { 'sec-fetch-site': 'cross-site' }, { host: 'attacker.invalid', origin: 'http://attacker.invalid' }]) {
    const response = await fetch(`${fixture.url}/api/v1/pair/start`, { method: 'POST', headers, body: '{}' })
    expect(response.status).toBe(403)
    await response.body?.cancel()
  }
  expect(fixture.requests).toHaveLength(0)
})
