// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => { window.localStorage.clear(); vi.restoreAllMocks(); vi.resetModules() })

it('uses the browser language on first use and keeps an explicit selection across reloads', async () => {
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-CN')
  const first = await import('./local-preferences.js')
  expect(first.getPreferences().language).toBe('zh-CN')
  first.setPreferences({ language: 'en' })
  vi.resetModules()
  const next = await import('./local-preferences.js')
  expect(next.getPreferences().language).toBe('en')
})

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
