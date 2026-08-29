import type { UserQuestionPrompt } from '@lens/contracts-types'
import { Alert, Button, Checkbox, Radio, TextInput, Textarea } from '@mantine/core'
import { Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { answerForUserQuestion, parseJsonAnswer, parseUserQuestionPrompt } from './call-user-prompt.js'
import { callPromptKey, callUiStateStore } from './call-ui-state.js'

export function CallUserPrompt({
  actionPending,
  callId,
  prompt: rawPrompt,
  onAnswer
}: {
  readonly actionPending: boolean
  readonly callId: string
  readonly prompt: unknown
  readonly onAnswer: (answer: unknown) => void
}) {
  const prompt = parseUserQuestionPrompt(rawPrompt)
  const promptKey = callPromptKey(rawPrompt)
  const [draft, setDraftState] = useState(() => callUiStateStore.draft(callId, promptKey))
  useEffect(() => {
    setDraftState(callUiStateStore.draft(callId, promptKey))
  }, [callId, promptKey])
  const updateDraft = (next: typeof draft): void => {
    callUiStateStore.setDraft(callId, next)
    setDraftState(next)
  }

  if (prompt === null) {
    const parsed = parseJsonAnswer(draft.jsonAnswer)
    return (
      <form className="call-timeline-item__answer" onSubmit={(event) => {
        event.preventDefault()
        if (parsed !== undefined) onAnswer(parsed)
      }}>
        <Alert color="yellow">Unsupported prompt format. Submit a JSON answer.</Alert>
        <Textarea
          label="JSON answer"
          minRows={3}
          onChange={(event) => updateDraft({ ...draft, jsonAnswer: event.target.value })}
          placeholder='"answer"'
          spellCheck={false}
          value={draft.jsonAnswer}
        />
        {draft.jsonAnswer.length > 0 && parsed === undefined && <p className="settings-note">Enter valid JSON.</p>}
        <Button disabled={actionPending || parsed === undefined} type="submit">Submit answer</Button>
      </form>
    )
  }

  if (prompt.kind === 'policy_approval') {
    return (
      <div className="call-timeline-item__answer">
        <strong>{prompt.question}</strong>
        <div className="action-row">
          <Button disabled={actionPending} leftSection={<Check size={14} />} onClick={() => onAnswer({ decision: 'approve' })}>Approve</Button>
          <Button color="red" disabled={actionPending} leftSection={<X size={14} />} onClick={() => onAnswer({ decision: 'reject' })} variant="light">Reject</Button>
        </div>
      </div>
    )
  }

  return (
    <form className="call-timeline-item__answer" onSubmit={(event) => {
      event.preventDefault()
      const answer = answerForUserQuestion(prompt, draft.selectedValues, draft.freeform)
      if (answer !== undefined) onAnswer(answer)
    }}>
      <strong>{prompt.question}</strong>
      <QuestionOptions
        prompt={prompt}
        selectedValues={draft.selectedValues}
        onChange={(values) => {
          updateDraft({
            ...draft,
            selectedValues: values,
            ...(!prompt.multiSelect ? { freeform: '' } : {})
          })
        }}
      />
      {prompt.allowFreeform && (
        <TextInput
          label={prompt.options === undefined || prompt.options.length === 0 ? 'Answer' : 'Other answer'}
          onChange={(event) => {
            updateDraft({
              ...draft,
              freeform: event.target.value,
              ...(!prompt.multiSelect && event.target.value.trim().length > 0 ? { selectedValues: [] } : {})
            })
          }}
          value={draft.freeform}
        />
      )}
      <Button
        disabled={actionPending || answerForUserQuestion(prompt, draft.selectedValues, draft.freeform) === undefined}
        leftSection={<Check size={14} />}
        type="submit"
      >
        Submit answer
      </Button>
    </form>
  )
}

function QuestionOptions({
  prompt,
  selectedValues,
  onChange
}: {
  readonly prompt: UserQuestionPrompt
  readonly selectedValues: readonly string[]
  readonly onChange: (values: string[]) => void
}) {
  const options = prompt.options ?? []
  if (options.length === 0) return null
  if (prompt.multiSelect) {
    return (
      <Checkbox.Group label="Choose one or more" onChange={onChange} value={[...selectedValues]}>
        <div className="call-user-prompt__options">
          {options.map((option) => <Checkbox description={option.description} key={option.value} label={option.label} value={option.value} />)}
        </div>
      </Checkbox.Group>
    )
  }
  return (
    <Radio.Group label="Choose one" onChange={(value) => onChange([value])} value={selectedValues[0] ?? ''}>
      <div className="call-user-prompt__options">
        {options.map((option) => <Radio description={option.description} key={option.value} label={option.label} value={option.value} />)}
      </div>
    </Radio.Group>
  )
}
