// @vitest-environment happy-dom
import type { LensApiClient } from '@lens/api-client'
import type { ResultDocument } from '@lens/contracts-types'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TerminalScreenshot } from './TerminalScreenshot.js'

afterEach(() => { vi.restoreAllMocks() })

it('loads only terminal screenshot results and releases a replaced preview', async () => {
  const artifact = vi.fn().mockResolvedValue({ blob: new Blob(), mediaType: 'image/png' })
  const request = vi.fn().mockResolvedValueOnce({ data: { media_type: 'application/octet-stream' } })
    .mockResolvedValueOnce({ data: { media_type: 'image/png' } })
  const client = { artifact, request } as unknown as LensApiClient
  const result = { structured: { view: 'screenshot', terminal_id: 'terminal' }, artifact_ids: ['raw', 'png'] } as unknown as ResultDocument
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:terminal')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const view = render(<TerminalScreenshot client={client} result={result} />)
  expect((await screen.findByRole('img')).getAttribute('src')).toBe('blob:terminal')
  expect(artifact.mock.calls[0]?.[0].path).toEqual({ artifact_id: 'png' })
  view.rerender(<TerminalScreenshot client={client} result={{ ...result, structured: { path: 'file.png' } }} />)
  expect(revoke).toHaveBeenCalledWith('blob:terminal')
  expect(artifact).toHaveBeenCalledTimes(1)
  view.unmount()
})
