import type { UserQuestionPrompt } from '@lens/contracts-types'
import { Alert, Button, Checkbox, Radio, TextInput, Textarea } from '@mantine/core'
import { Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { answerForUserQuestion, parseJsonAnswer, parseUserQuestionPrompt } from './call-user-prompt.js'

export function CallUserPrompt({
  actionPending,
  prompt: rawPrompt,
  onAnswer
}: {
  readonly actionPending: boolean
  readonly prompt: unknown
  readonly onAnswer: (answer: unknown) => void
}) {
  const prompt = parseUserQuestionPrompt(rawPrompt)
  const [selectedValues, setSelectedValues] = useState<string[]>([])
  const [freeform, setFreeform] = useState('')
  const [jsonAnswer, setJsonAnswer] = useState('')

  useEffect(() => {
    setSelectedValues([])
    setFreeform('')
    setJsonAnswer('')
  }, [rawPrompt])

  if (prompt === null) {
    const parsed = parseJsonAnswer(jsonAnswer)
    return (
      <form className="call-timeline-item__answer" onSubmit={(event) => {
        event.preventDefault()
        if (parsed !== undefined) onAnswer(parsed)
      }}>
        <Alert color="yellow">Unsupported prompt format. Submit a JSON answer.</Alert>
        <Textarea
          label="JSON answer"
          minRows={3}
          onChange={(event) => setJsonAnswer(event.target.value)}
          placeholder='"answer"'
          spellCheck={false}
          value={jsonAnswer}
        />
        {jsonAnswer.length > 0 && parsed === undefined && <p className="settings-note">Enter valid JSON.</p>}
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
      const answer = answerForUserQuestion(prompt, selectedValues, freeform)
      if (answer !== undefined) onAnswer(answer)
    }}>
      <strong>{prompt.question}</strong>
      <QuestionOptions
        prompt={prompt}
        selectedValues={selectedValues}
        onChange={(values) => {
          setSelectedValues(values)
          if (!prompt.multiSelect) setFreeform('')
        }}
      />
      {prompt.allowFreeform && (
        <TextInput
          label={prompt.options === undefined || prompt.options.length === 0 ? 'Answer' : 'Other answer'}
          onChange={(event) => {
            setFreeform(event.target.value)
            if (!prompt.multiSelect && event.target.value.trim().length > 0) setSelectedValues([])
          }}
          value={freeform}
        />
      )}
      <Button
        disabled={actionPending || answerForUserQuestion(prompt, selectedValues, freeform) === undefined}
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
