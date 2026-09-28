/**
 * Reconciles the composer's remembered model with what the connected backend actually offers.
 *
 * The stored model reference is a browser preference, so it outlives every config change and follows the
 * browser rather than the install: switching the same page between two Cores, or renaming a Provider,
 * leaves it naming something that does not exist. Sent unchecked it does not degrade -- Core rejects the
 * whole request with `MODEL_NOT_FOUND`, so the Task cannot get a Session at all, over a value the reader
 * never typed and cannot see. That is how `porkey/...` blocked a rail whose config said `porkkey/...`.
 *
 * Reasoning effort has the same problem one step further in: a Provider can offer a model whose Harness
 * Profile allows only `none`, and an effort remembered from a model that allowed `high` is rejected just as
 * hard. Both are therefore checked against the same catalogue.
 *
 * Dropping rather than substituting is deliberate. Omitting the field asks Core for the Role default, which
 * is the one answer known to be configured; guessing a replacement would silently run the Agent on a model
 * nobody chose.
 */
export interface ModelOption {
  readonly model_reference: string
  readonly allowed_reasoning_efforts: readonly string[]
}

export interface StoredModelPreference {
  readonly modelReference: string | null
  readonly modelReasoningEffort: string | null
}

export interface ResolvedModelPreference {
  /** What to send, or null to let the Role default decide. */
  readonly modelReference: string | null
  readonly modelReasoningEffort: string | null
  /** Set when something stored had to be discarded, so the caller can forget it too. */
  readonly discarded: boolean
}

export function resolveModelPreference(
  stored: StoredModelPreference,
  available: readonly ModelOption[]
): ResolvedModelPreference {
  // An empty catalogue means the options request has not answered, not that nothing is configured. Refusing
  // to send anything would be wrong here; the caller only reaches this with a loaded catalogue, and treating
  // "unknown" as "keep what you have" is the safer of the two mistakes.
  if (available.length === 0) {
    return { modelReference: stored.modelReference, modelReasoningEffort: stored.modelReasoningEffort, discarded: false }
  }
  const match = stored.modelReference === null
    ? null
    : available.find((option) => option.model_reference === stored.modelReference) ?? null
  if (stored.modelReference !== null && match === null) {
    // The model is gone, so the effort remembered alongside it means nothing either: it was chosen for a
    // model this backend does not have, and the Role default may not permit it.
    return { modelReference: null, modelReasoningEffort: null, discarded: true }
  }
  if (stored.modelReasoningEffort !== null && match !== null && !match.allowed_reasoning_efforts.includes(stored.modelReasoningEffort)) {
    // The model is fine; only the effort is not offered for it. Keep the model the reader chose.
    return { modelReference: stored.modelReference, modelReasoningEffort: null, discarded: true }
  }
  return { modelReference: stored.modelReference, modelReasoningEffort: stored.modelReasoningEffort, discarded: false }
}
