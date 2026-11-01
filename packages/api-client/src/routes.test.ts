import { describe, expect, it } from 'vitest'
import { CONTRACT_METADATA, ERROR_CODES } from '@lens/contracts-types'
import { ROUTES } from './routes.js'

describe('Route Catalog', () => {
  it('contains every registered and required frontend Route exactly once', () => {
    expect(ROUTES).toHaveLength(CONTRACT_METADATA.total_route_count)
    expect(new Set(ROUTES.map((route) => route.id)).size).toBe(ROUTES.length)
    expect(new Set(ROUTES.map((route) => `${route.method} ${route.path}`)).size).toBe(ROUTES.length)
    expect(ROUTES.filter((route) => route.availability === 'registered')).toHaveLength(144)
    expect(CONTRACT_METADATA.explicit_route_count).toBe(144)
    expect(CONTRACT_METADATA.required_route_count).toBe(
      ROUTES.filter((route) => route.availability === 'required').length
    )
    expect(CONTRACT_METADATA.error_code_count).toBe(ERROR_CODES.length)
  })

  it('marks the server-enforced idempotent mutations', () => {
    expect(ROUTES.filter((route) => route.idempotentMutation).map((route) => route.id)).toEqual([
      'AG-02', 'SIDE-02', 'SIDE-03', 'CALL-02', 'CORE-10', 'CORE-11'
    ])
  })

  it('exposes only self-service pairing and omits derived HEAD and removed broadcast Routes', () => {
    expect(ROUTES.some((route) => route.method === ('HEAD' as never))).toBe(false)
    expect(ROUTES.filter((route) => route.path.includes('/pair')).map(route => route.path)).toEqual([
      '/api/v1/pair/start', '/api/v1/pair/confirm', '/api/v1/pair/status', '/api/v1/pair/logout'
    ])
    expect(ROUTES.some((route) => route.id === 'CORE-12' || route.path.endsWith('/subagent-broadcasts'))).toBe(false)
  })
})

describe('project scope', () => {
  it('rejects an undefined project id instead of sending it as a header', async () => {
    const { LensApiClient } = await import('./client.js')
    const client = new LensApiClient({ identity: { clientId: 'sha256:a', fingerprint: 'f' } as never })
    // Reading a field the response does not carry yields undefined; coercing it produced an
    // `x-lens-project-id: undefined` header and a 404 on every request.
    expect(() => client.setProjectId(undefined as never)).toThrow(TypeError)
    expect(() => client.setProjectId('   ')).toThrow(TypeError)
    client.setProjectId(null)
    expect(client.projectId).toBeNull()
    client.setProjectId(' project_1 ')
    expect(client.projectId).toBe('project_1')
  })
})
