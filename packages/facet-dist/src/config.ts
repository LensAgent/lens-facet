import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * Facet-owned configuration.
 *
 * The Facet owns its own file rather than having settings mirrored from somewhere else, so an
 * external manager reads the configured endpoint from here -- including while the process is
 * stopped, which is how it decides what to probe before it has anything to probe.
 */
export interface FacetConfig {
  readonly listen: Listen
  readonly core: Core
}

interface Listen {
  readonly host: string
  readonly port: number
}

interface Core {
  /**
   * The Core the host reverse-proxies to. This is a *proxy upstream*, not a base URL the browser
   * ever sees.
   *
   * The built UI issues same-origin relative requests, and Core answers no CORS preflight while the
   * UI sends `X-Lens-Client-Kind` and friends, so a cross-origin browser configuration cannot work
   * today. Serving `/api` and `/health` from this host's own origin is what makes the UI reachable.
   */
  readonly baseUrl: string
}

export const DEFAULT_CONFIG_PATH = 'config/facet.jsonc'

/** Resolved relative to `cwd`, which is the component's app root when a manager starts it. */
export function configPath(root: string, path = DEFAULT_CONFIG_PATH): string {
  return resolve(root, path)
}

export async function loadConfig(path: string): Promise<FacetConfig> {
  let source: string
  try {
    source = await readFile(path, 'utf8')
  } catch (error) {
    throw new Error(`Configuration at ${path} could not be read: ${message(error)}. Copy config/facet.example.jsonc to ${DEFAULT_CONFIG_PATH}.`)
  }
  let document: unknown
  try {
    document = JSON.parse(stripJsonc(source)) as unknown
  } catch (error) {
    throw new Error(`Configuration at ${path} is not valid JSONC: ${message(error)}.`)
  }
  return validate(document, path)
}

/**
 * Rewrites JSONC as plain JSON: drops `//` and block comments and trailing commas.
 *
 * String-aware, which is the entire difficulty. The default `core.baseUrl` is
 * `http://127.0.0.1:4317`, so a scanner that did not track string literals would read the `//`
 * inside that value as the start of a comment and silently truncate the URL.
 *
 * Comment bytes become spaces and newlines are preserved rather than deleted, so the offsets and
 * line numbers in a `JSON.parse` error still point at the right place in the file the user edited.
 *
 * Implemented here instead of taking a JSONC dependency: this package otherwise has none, and the
 * host is meant to stay minimal.
 */
export function stripJsonc(source: string): string {
  let out = ''
  let index = 0
  let inString = false
  while (index < source.length) {
    const character = source.charAt(index)
    if (inString) {
      // Consume the escape and its target together, so an escaped quote does not end the string.
      if (character === '\\') {
        out += source.slice(index, index + 2)
        index += 2
        continue
      }
      if (character === '"') inString = false
      out += character
      index += 1
      continue
    }
    if (character === '"') {
      inString = true
      out += character
      index += 1
      continue
    }
    if (character === '/' && source.charAt(index + 1) === '/') {
      while (index < source.length && source.charAt(index) !== '\n') {
        out += ' '
        index += 1
      }
      continue
    }
    if (character === '/' && source.charAt(index + 1) === '*') {
      while (index < source.length && !(source.charAt(index) === '*' && source.charAt(index + 1) === '/')) {
        out += source.charAt(index) === '\n' ? '\n' : ' '
        index += 1
      }
      out += '  '
      index += 2
      continue
    }
    if (character === '}' || character === ']') {
      // Blank a trailing comma, keeping the gap so offsets do not shift.
      out = out.replace(/,(\s*)$/u, (_match, gap: string) => ` ${gap}`)
    }
    out += character
    index += 1
  }
  return out
}

function validate(document: unknown, path: string): FacetConfig {
  const root = object(document, 'the document root', path)
  const listen = object(root.listen, '"listen"', path)
  const core = object(root.core, '"core"', path)
  const baseUrl = string(core.baseUrl, '"core.baseUrl"', path)
  // Rejected here rather than at the first proxied request, because a typo would otherwise present
  // as every page load failing with a 502 and no indication of why.
  let parsed: URL
  try {
    parsed = new URL(baseUrl)
  } catch {
    throw new Error(`"core.baseUrl" in ${path} is not an absolute URL: ${baseUrl}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`"core.baseUrl" in ${path} must be http or https, not ${parsed.protocol}`)
  }
  return {
    listen: { host: string(listen.host, '"listen.host"', path), port: port(listen.port, path) },
    core: { baseUrl: baseUrl.replace(/\/$/u, '') }
  }
}

function object(value: unknown, field: string, path: string): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${field} in ${path} must be an object.`)
  }
  return value as Readonly<Record<string, unknown>>
}

function string(value: unknown, field: string, path: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`${field} in ${path} must be a non-empty string.`)
  return value
}

function port(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`"listen.port" in ${path} must be an integer between 1 and 65535.`)
  }
  return value
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
