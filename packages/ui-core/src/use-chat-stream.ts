import type { ContextItemSummary, MessageDocument, StepOutputSnapshot } from '@lens/contracts-types'
import { settledStreamOutput, streamBufferStore, type StreamBufferSnapshot } from '@lens/domain'
import { useCallback, useEffect, useSyncExternalStore } from 'react'

export function useChatStream(input: {
  readonly stepOutput: StepOutputSnapshot | null
  readonly stepOutputConfirmed: boolean
  readonly contextConfirmed: boolean
  readonly messagesConfirmed: boolean
  readonly messageItems: readonly ContextItemSummary[]
  readonly messageById: ReadonlyMap<string, MessageDocument>
  readonly runIsActive: boolean
}) {
  const { stepOutput, stepOutputConfirmed, contextConfirmed, messagesConfirmed, messageItems, messageById, runIsActive } = input
  const bufferKey = stepOutput?.attempt_id === null || stepOutput?.attempt_id === undefined
    ? null
    : `${stepOutput.step_id}:${stepOutput.attempt_id}`
  const liveBuffer = useStreamBuffer(bufferKey)
  const committedOutput = stepOutput?.source === 'assistant_message'
  const liveText = committedOutput ? stepOutput.text : liveBuffer !== null && liveBuffer.version > 0 ? liveBuffer.text : (stepOutput?.text ?? '')
  const liveThinking = liveBuffer?.thinking ?? stepOutput?.thinking ?? ''
  const liveWeb = committedOutput ? stepOutput.web : liveBuffer?.web ?? stepOutput?.web
  const canonicalOutputVisible = stepOutput?.assistant_message_id != null && messageById.has(stepOutput.assistant_message_id)
    && messageItems.some(item => item.source_id === stepOutput.assistant_message_id)
  const failedOutput = stepOutput?.attempt_state === 'TERMINAL' && stepOutput.attempt_outcome != null && stepOutput.attempt_outcome !== 'success'
  const showStreamingIndicator = !canonicalOutputVisible && !failedOutput && (runIsActive || liveText.length > 0 || liveThinking.length > 0 || (liveWeb?.searches.length ?? 0) > 0)
  useEffect(() => {
    if (!stepOutputConfirmed || stepOutput === null || bufferKey === null || !settledStreamOutput(stepOutput)) return
    streamBufferStore.acknowledge(stepOutput)
    if ((canonicalOutputVisible && contextConfirmed && messagesConfirmed) || failedOutput) streamBufferStore.release(bufferKey)
  }, [stepOutput, stepOutputConfirmed, bufferKey, canonicalOutputVisible, contextConfirmed, messagesConfirmed, failedOutput])
  return { liveText, liveThinking, liveWeb, showStreamingIndicator }
}

function useStreamBuffer(key: string | null): StreamBufferSnapshot | null {
  const subscribe = useCallback((listener: () => void) => {
    if (key === null) return () => {}
    return streamBufferStore.subscribe(key, listener)
  }, [key])
  const getSnapshot = useCallback(() => (key === null ? null : streamBufferStore.getSnapshot(key)), [key])
  return useSyncExternalStore(subscribe, getSnapshot)
}
