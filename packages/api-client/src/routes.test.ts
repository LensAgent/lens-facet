import { describe, expect, it } from 'vitest'
import { ROUTES } from './routes.js'

describe('Route Catalog', () => {
  it('contains every explicit frontend Route exactly once', () => {
    expect(ROUTES).toHaveLength(80)
    expect(new Set(ROUTES.map((route) => route.id)).size).toBe(80)
    expect(new Set(ROUTES.map((route) => `${route.method} ${route.path}`)).size).toBe(80)
  })

  it('marks only the five server-enforced idempotent mutations', () => {
    expect(ROUTES.filter((route) => route.idempotentMutation).map((route) => route.id)).toEqual([
      'AG-02', 'CALL-02', 'CORE-10', 'CORE-11', 'CORE-12'
    ])
  })

  it('does not expose derived HEAD or Pair management Routes', () => {
    expect(ROUTES.some((route) => route.method === ('HEAD' as never))).toBe(false)
    expect(ROUTES.some((route) => route.path.includes('/pair'))).toBe(false)
  })
})
