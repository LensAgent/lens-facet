import { describe, expect, it } from 'vitest'
import { CONTRACT_METADATA, ERROR_CODES } from '@lens/contracts-types'
import { ROUTES } from './routes.js'

describe('Route Catalog', () => {
  it('contains every registered and required frontend Route exactly once', () => {
    expect(ROUTES).toHaveLength(CONTRACT_METADATA.total_route_count)
    expect(new Set(ROUTES.map((route) => route.id)).size).toBe(ROUTES.length)
    expect(new Set(ROUTES.map((route) => `${route.method} ${route.path}`)).size).toBe(ROUTES.length)
    expect(ROUTES.filter((route) => route.availability === 'registered')).toHaveLength(118)
    expect(CONTRACT_METADATA.explicit_route_count).toBe(118)
    expect(CONTRACT_METADATA.required_route_count).toBe(
      ROUTES.filter((route) => route.availability === 'required').length
    )
    expect(CONTRACT_METADATA.error_code_count).toBe(ERROR_CODES.length)
  })

  it('marks only the six server-enforced idempotent mutations', () => {
    expect(ROUTES.filter((route) => route.idempotentMutation).map((route) => route.id)).toEqual([
      'SES-02', 'AG-02', 'CALL-02', 'CORE-10', 'CORE-11', 'CORE-12'
    ])
  })

  it('does not expose derived HEAD or Pair management Routes', () => {
    expect(ROUTES.some((route) => route.method === ('HEAD' as never))).toBe(false)
    expect(ROUTES.some((route) => route.path.includes('/pair'))).toBe(false)
  })
})
