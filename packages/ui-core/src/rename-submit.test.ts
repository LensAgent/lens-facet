import { describe, expect, it } from 'vitest'
import { renameSubmission } from './TaskTree.js'

/**
 * A rename is one edit and must be one request. Enter submits, then committing unmounts the input
 * and fires `onBlur`, which submitted a second time with the revision the first request had already
 * consumed -- the Server answered `REVISION_CONFLICT`, correctly, for a conflict the client created.
 */
describe('rename submission', () => {
  const base = { submitted: false, pending: false, value: 'New name', current: 'Old name' }

  it('submits a changed name once', () => {
    expect(renameSubmission(base)).toBe('submit')
  })

  it('ignores the blur that follows a submitted edit', () => {
    expect(renameSubmission({ ...base, submitted: true })).toBe('ignore')
  })

  it('ignores a submission while one is in flight', () => {
    expect(renameSubmission({ ...base, pending: true })).toBe('ignore')
  })

  it('cancels instead of writing when nothing changed', () => {
    expect(renameSubmission({ ...base, value: 'Old name' })).toBe('cancel')
    expect(renameSubmission({ ...base, value: '  Old name  ' })).toBe('cancel')
  })

  it('cancels on an empty name rather than sending one', () => {
    for (const value of ['', '   ']) expect(renameSubmission({ ...base, value }), JSON.stringify(value)).toBe('cancel')
  })
})
