import { describe, expect, it } from 'vitest'
import { answerForUserQuestion, parseJsonAnswer, parseUserQuestionPrompt } from './call-user-prompt.js'

describe('Call user prompts', () => {
  it('parses the canonical prompt and preserves option descriptions', () => {
    expect(parseUserQuestionPrompt({
      version: 'user-question-v1',
      kind: 'ask_user',
      question: 'Choose targets',
      options: [{ label: 'A', value: 'a', description: 'First target' }],
      allowFreeform: true,
      multiSelect: true
    })).toEqual({
      version: 'user-question-v1',
      kind: 'ask_user',
      question: 'Choose targets',
      options: [{ label: 'A', value: 'a', description: 'First target' }],
      allowFreeform: true,
      multiSelect: true
    })
  })

  it('rejects unknown prompt versions', () => {
    expect(parseUserQuestionPrompt({ version: 'future', kind: 'ask_user', question: '?', allowFreeform: true, multiSelect: false })).toBeNull()
  })

  it('builds scalar, multi-select and policy answers', () => {
    const single = parseUserQuestionPrompt({ version: 'user-question-v1', kind: 'ask_user', question: '?', allowFreeform: true, multiSelect: false })!
    const multi = { ...single, multiSelect: true }
    const policy = { ...single, kind: 'policy_approval' as const, allowFreeform: false }
    expect(answerForUserQuestion(single, [], 'custom')).toBe('custom')
    expect(answerForUserQuestion(multi, ['a'], 'custom')).toEqual(['a', 'custom'])
    expect(answerForUserQuestion(policy, ['approve'], '')).toEqual({ decision: 'approve' })
  })

  it('accepts scalar JSON fallback answers', () => {
    expect(parseJsonAnswer('"yes"')).toBe('yes')
    expect(parseJsonAnswer('null')).toBeUndefined()
    expect(parseJsonAnswer('{')).toBeUndefined()
  })
})
