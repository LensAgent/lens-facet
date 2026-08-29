export interface CallAnswerDraft {
  readonly promptKey: string
  readonly selectedValues: readonly string[]
  readonly freeform: string
  readonly jsonAnswer: string
}

interface MutableCallUiState {
  draft: CallAnswerDraft | null
  disclosures: Map<string, boolean>
}

const EMPTY_DRAFT: Omit<CallAnswerDraft, 'promptKey'> = Object.freeze({
  selectedValues: [],
  freeform: '',
  jsonAnswer: ''
})

export class CallUiStateStore {
  readonly #states = new Map<string, MutableCallUiState>()

  constructor(readonly maximumCalls = 128) {
    if (!Number.isSafeInteger(maximumCalls) || maximumCalls <= 0) {
      throw new RangeError('maximumCalls must be a positive integer.')
    }
  }

  draft(callId: string, promptKey: string): CallAnswerDraft {
    const state = this.#state(callId)
    if (state.draft?.promptKey !== promptKey) {
      state.draft = { promptKey, ...EMPTY_DRAFT }
    }
    return state.draft
  }

  setDraft(callId: string, draft: CallAnswerDraft): void {
    const state = this.#state(callId)
    state.draft = Object.freeze({ ...draft, selectedValues: Object.freeze([...draft.selectedValues]) })
  }

  disclosure(callId: string, disclosureId: string, defaultOpen = false): boolean {
    const state = this.#state(callId)
    return state.disclosures.get(disclosureId) ?? defaultOpen
  }

  setDisclosure(callId: string, disclosureId: string, open: boolean): void {
    this.#state(callId).disclosures.set(disclosureId, open)
  }

  clear(callId: string): void {
    this.#states.delete(callId)
  }

  get size(): number {
    return this.#states.size
  }

  #state(callId: string): MutableCallUiState {
    const existing = this.#states.get(callId)
    if (existing !== undefined) {
      this.#states.delete(callId)
      this.#states.set(callId, existing)
      return existing
    }
    const created: MutableCallUiState = { draft: null, disclosures: new Map() }
    this.#states.set(callId, created)
    while (this.#states.size > this.maximumCalls) {
      const oldest = this.#states.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.#states.delete(oldest)
    }
    return created
  }
}

export function callPromptKey(prompt: unknown): string {
  try {
    return JSON.stringify(prompt) ?? 'undefined'
  } catch {
    return String(prompt)
  }
}

export const callUiStateStore = new CallUiStateStore()
