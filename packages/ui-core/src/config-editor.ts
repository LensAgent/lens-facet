import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { applyEdits, modify, parse } from 'jsonc-parser'

export const CONFIG_EDIT_OPTIONS = {
  formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' }
} as const

export function editConfigValue(
  content: string,
  path: readonly (string | number)[],
  value: unknown
): string {
  if (sameJsonValue(valueAtPath(parse(content) as unknown, path), value)) return content
  return applyEdits(content, modify(content, [...path], value, CONFIG_EDIT_OPTIONS))
}

export async function writeConfigDocument(
  client: LensApiClient,
  document: ConfigDocument,
  nextContent: string
): Promise<ConfigDocument> {
  if (document.content === nextContent) return document
  const route = ROUTE_BY_ID.get('CFG-03')
  if (route === undefined) throw new Error('Missing CFG-03 Route catalog entry.')
  const response = await client.request<ConfigDocument>({
    route,
    body: { content: nextContent, expected_file_digest: document.file_digest }
  })
  return response.data
}

function valueAtPath(value: unknown, path: readonly (string | number)[]): unknown {
  let current = value
  for (const segment of path) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) return undefined
      current = current[segment]
    } else {
      if (typeof current !== 'object' || current === null || Array.isArray(current)) return undefined
      current = (current as Readonly<Record<string, unknown>>)[segment]
    }
  }
  return current
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => sameJsonValue(value, right[index]))
  }
  if (!isRecord(left) || !isRecord(right)) return false
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key) => Object.hasOwn(right, key) && sameJsonValue(left[key], right[key]))
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
