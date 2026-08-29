export function sessionCreateBody(input: {
  readonly title: string
  readonly initialMessage: string
  readonly workspaceId: string
  readonly modelReference: string | null
  readonly policyPreset: string | null
}): Readonly<Record<string, unknown>> {
  return {
    title: input.title,
    initial_message: input.initialMessage,
    ...(input.modelReference === null ? {} : { model_reference: input.modelReference }),
    ...(input.policyPreset === null ? {} : { policy_preset: input.policyPreset }),
    workspace_id: input.workspaceId
  }
}
