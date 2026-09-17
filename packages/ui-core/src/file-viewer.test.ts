import type { ResultDocument } from '@lens/contracts-types'
import { describe, expect, it } from 'vitest'
import { readFileText } from './ProjectModal.js'

/**
 * Every file opened in the browser rendered as empty. `read_file` answers the Executor's own
 * `ReadFile` message -- `{ content }` -- so the Result carries it as `structured` and
 * `ResultDocument.text` is null, which is what the viewer was reading. Nothing failed: the Call
 * succeeded, the pane rendered, and it rendered nothing.
 */
const base: ResultDocument = {
  result_id: 'result_1',
  call_id: 'call_1',
  outcome: 'success',
  text: null,
  structured: null,
  artifact_ids: [],
  truncated: false,
  created_at: '2026-09-12T00:00:00.000Z'
}

describe('read_file text', () => {
  it('reads the content a read_file Result actually carries', () => {
    expect(readFileText({ ...base, structured: { content: '# Title\nbody\n' } })).toBe('# Title\nbody\n')
  })

  it('still prefers a real text payload', () => {
    expect(readFileText({ ...base, text: 'plain', structured: { content: 'ignored' } })).toBe('plain')
  })

  it('renders nothing rather than throwing on a payload it cannot read', () => {
    expect(readFileText(undefined)).toBe('')
    expect(readFileText(base)).toBe('')
    expect(readFileText({ ...base, structured: [] })).toBe('')
    expect(readFileText({ ...base, structured: { matches: ['a'] } })).toBe('')
    expect(readFileText({ ...base, structured: { content: 42 } as unknown as Readonly<Record<string, unknown>> })).toBe('')
  })

  it('keeps an empty file distinguishable from a failure to read one', () => {
    expect(readFileText({ ...base, structured: { content: '' } })).toBe('')
  })
})
