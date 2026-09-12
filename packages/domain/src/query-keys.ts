export const queryKeys = {
  route: (
    identityScope: string,
    routeId: string,
    path: Readonly<Record<string, string>>,
    query: Readonly<Record<string, unknown>>
  ) => ['lens', identityScope, routeId, path, query] as const
}
