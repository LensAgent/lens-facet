import type { UserQuestionPrompt } from '@lens/contracts-types'

export function parseUserQuestionPrompt(value: unknown): UserQuestionPrompt | null {
  if (!isRecord(value)
    || value.version !== 'user-question-v1'
    || (value.kind !== 'ask_user' && value.kind !== 'policy_approval')
    || typeof value.question !== 'string'
    || typeof value.allowFreeform !== 'boolean'
    || typeof value.multiSelect !== 'boolean') return null

  let options: UserQuestionPrompt['options']
  if (value.options !== undefined) {
    if (!Array.isArray(value.options)) return null
    const parsed = value.options.map((option) => {
      if (!isRecord(option)
        || typeof option.label !== 'string'
        || typeof option.value !== 'string'
        || (option.description !== undefined && typeof option.description !== 'string')) return null
      return {
        label: option.label,
        value: option.value,
        ...(option.description === undefined ? {} : { description: option.description })
      }
    })
    if (parsed.some((option) => option === null)) return null
    options = parsed as NonNullable<UserQuestionPrompt['options']>
  }

  return {
    version: value.version,
    kind: value.kind,
    question: value.question,
    ...(options === undefined ? {} : { options }),
    allowFreeform: value.allowFreeform,
    multiSelect: value.multiSelect
  }
}

export function answerForUserQuestion(
  prompt: UserQuestionPrompt,
  selectedValues: readonly string[],
  freeform: string
): unknown | undefined {
  if (prompt.kind === 'policy_approval') {
    const decision = selectedValues[0]
    return decision === 'approve' || decision === 'reject' ? { decision } : undefined
  }

  const customAnswer = freeform.trim()
  if (prompt.multiSelect) {
    const answers = [...selectedValues]
    if (prompt.allowFreeform && customAnswer.length > 0 && !answers.includes(customAnswer)) answers.push(customAnswer)
    return answers.length === 0 ? undefined : answers
  }
  if (prompt.allowFreeform && customAnswer.length > 0) return customAnswer
  return selectedValues[0]
}

export function parseJsonAnswer(value: string): unknown | undefined {
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed === null ? undefined : parsed
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
