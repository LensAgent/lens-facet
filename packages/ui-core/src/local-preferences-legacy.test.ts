// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => { window.localStorage.clear(); vi.resetModules() })

it('drops obsolete local load modes while preserving unrelated preferences', async () => {
  window.localStorage.setItem('lens-facet.preferences.v1', JSON.stringify({
    appearance: 'light', language: 'en', capabilityLoadModes: { 'fixture.tool': 'eager' }
  }))
  vi.resetModules()
  const { getPreferences, setPreferences } = await import('./local-preferences.js')
  expect(getPreferences().appearance).toBe('light')
  expect(Object.hasOwn(getPreferences(), 'capabilityLoadModes')).toBe(false)
  setPreferences({ language: 'zh-CN' })
  const saved = JSON.parse(window.localStorage.getItem('lens-facet.preferences.v1')!) as Record<string, unknown>
  expect(saved.appearance).toBe('light')
  expect(saved.language).toBe('zh-CN')
  expect(Object.hasOwn(saved, 'capabilityLoadModes')).toBe(false)
})
