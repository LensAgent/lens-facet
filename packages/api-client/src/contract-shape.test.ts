import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ROUTES } from './routes.js'

/**
 * Checks live Server responses against the field names the response types declare.
 *
 * This is the check that was missing. Every fault in this class looked different in the browser
 * — "not a SuccessEnvelope", "instance_epoch is missing", "invalid JSON", a 404 loop, three
 * separate `Cannot read properties of undefined` crashes — and every one was the same cause: the
 * Server omitting or renaming a field the client's types declare as present. TypeScript cannot
 * catch it, because `contracts-types` is a hand-copied snapshot of the Server's *internal* types
 * and so drifts in lockstep. Only comparing against a running Server catches it.
 *
 * Skipped unless a Server is reachable, so it never blocks an offline run.
 */
const BASE = process.env.LENS_CONTRACT_BASE_URL ?? 'http://127.0.0.1:4317'
// A client identifier from the Server's pair file, supplied by the environment. It is a device
// credential for that Server, so it is never committed: without it these checks skip.
const FP = process.env.LENS_CONTRACT_FINGERPRINT ?? ''
const headers = { 'x-lens-client-kind': 'browser', 'x-lens-browser-fingerprint': FP, authorization: `Bearer ${process.env.LENS_CONTRACT_CREDENTIAL ?? ''}` }

// Route -> the interface in contracts-types whose required fields the response must carry.
const EXPECTATIONS: readonly (readonly [string, string])[] = [
  ['/api/v1/access', 'ClientAccess'],
  ['/api/v1/runtime/diagnostics', 'RuntimeDiagnostics'],
  ['/api/v1/snapshot', 'RuntimeSnapshot'],
  ['/api/v1/config/options', 'ConfigOptions'],
  ['/api/v1/projects', 'Page'],
  ['/api/v1/tasks', 'Page'],
  ['/api/v1/calls', 'Page'],
  ['/api/v1/capabilities', 'Page'],
  ['/api/v1/artifacts', 'Page'],
  ['/api/v1/runtime/logs', 'RuntimeRecordWindow'],
  ['/api/v1/runtime/agent-ops', 'RuntimeRecordWindow'],
  ['/api/v1/runtime/traces', 'RuntimeRecordWindow']
]

const types = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'contracts-types', 'src', 'index.ts'), 'utf8')

/** Required (non-optional) top-level field names declared by an interface. */
function requiredFields(name: string): readonly string[] {
  const start = types.search(new RegExp(`export interface ${name}(?=[\\s<{])`, 'u'))
  if (start < 0) throw new Error(`contracts-types has no interface ${name}`)
  const open = types.indexOf('{', start)
  const close = types.indexOf('\n}', open)
  return [...types.slice(open, close).matchAll(/readonly ([a-z_]+)(\??):/gu)]
    .filter((match) => match[2] === '')
    .map((match) => match[1] ?? '')
}

// The health Routes have no interface in contracts-types, so their documented field lists are
// stated here directly (02A `LiveResponse` / `ReadyResponse`).
const HEALTH: readonly (readonly [string, readonly string[]])[] = [
  ['/health/live', ['status', 'instance_epoch']],
  ['/health/ready', ['status', 'state_revision', 'metadata_revision', 'config_digest', 'pair_digest', 'runtime_contract_digest', 'pending_restart', 'access_contract']]
]

async function reachable(): Promise<boolean> {
  if (FP.length === 0) return false
  try {
    return (await fetch(`${BASE}/health/live`, { headers, signal: AbortSignal.timeout(1500) })).ok
  } catch {
    return false
  }
}

describe('server response shapes', async () => {
  const up = await reachable()
  if (process.env.LENS_CONTRACT_REQUIRED === '1' && !up) throw new Error('The required contract-test Core is unavailable.')
  it.runIf(up)('uses the same HTTP protocol and routes as the running Core', async () => {
    const manifest = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'facet-dist', 'package.json'), 'utf8'))
    const health = await (await fetch(`${BASE}/health/live`, { headers })).json()
    expect(health.data.protocols['facet-core-api']).toBe(manifest.lens.protocols['facet-core-api'])
    const response = await fetch(`${BASE}/api/v1/openapi.json`, { headers })
    expect(response.status).toBe(200)
    const { paths } = await response.json() as { paths: Record<string, Record<string, unknown>> }
    const missing = ROUTES.filter(route => !paths[route.path.replace(/:(\w+)/g, '{$1}')]?.[route.method.toLowerCase()])
    expect(missing.map(route => `${route.method} ${route.path}`)).toEqual([])
  })

  it.runIf(up)('carries every declared field on every Route the UI reads', async () => {
    const missing: string[] = []
    for (const [path, fields] of HEALTH) {
      const body = await (await fetch(`${BASE}${path}`, { headers })).json() as { data?: Record<string, unknown> }
      for (const field of fields) {
        if (body.data === undefined || !(field in body.data)) missing.push(`${path}: ${field}`)
      }
    }
    for (const [path, typeName] of EXPECTATIONS) {
      const response = await fetch(`${BASE}${path}?limit=5`, { headers })
      const body = await response.json() as Record<string, unknown>
      if (typeof body.correlation_id !== 'string') missing.push(`${path}: envelope correlation_id`)
      const data = body.data as Record<string, unknown> | undefined
      if (data === undefined) { missing.push(`${path}: envelope data`); continue }
      for (const field of requiredFields(typeName)) {
        if (!(field in data)) missing.push(`${path}: ${typeName}.${field}`)
      }
    }
    expect(missing).toEqual([])
  })

  it.runIf(up)('matches the declared type of array and string fields', async () => {
    // Presence is not enough: `pending_restart` was present as a boolean while both the contract
    // and every reading site treated it as a list, so the UI printed "undefined" and threw on
    // `.join`. Checking the declared shape catches that without a browser.
    const shapes: readonly (readonly [string, string, 'array' | 'string'])[] = [
      ['/health/ready', 'pending_restart', 'array'],
      ['/health/ready', 'config_digest', 'string'],
      ['/api/v1/runtime/logs', 'items', 'array'],
      ['/api/v1/capabilities', 'items', 'array'],
      ['/api/v1/config/options', 'model_profiles', 'array']
    ]
    const wrong: string[] = []
    for (const [path, field, expected] of shapes) {
      const body = await (await fetch(`${BASE}${path}?limit=5`, { headers })).json() as { data: Record<string, unknown> }
      const value = body.data[field]
      const actual = Array.isArray(value) ? 'array' : typeof value
      if (actual !== expected) wrong.push(`${path}: ${field} is ${actual}, expected ${expected}`)
    }
    expect(wrong).toEqual([])
  })

  it.runIf(up && process.env.LENS_CONTRACT_FIXTURE === '1')('returns configured model compaction thresholds and their sources over HTTP', async () => {
    const response = await fetch(`${BASE}/api/v1/config/options`, { headers })
    expect(response.status).toBe(200)
    const body = await response.json() as { data: { models: Record<string, unknown>[] } }
    expect(body.data.models).toBeInstanceOf(Array)
    for (const [reference, threshold, source] of [
      ['contract-fixture/model-override', 48_000, 'model'],
      ['contract-fixture/provider-inherited', 90_000, 'provider']
    ] as const) {
      const model = body.data.models.find((entry) => entry.model_reference === reference)
      expect(model, `fixture model ${reference}`).toBeDefined()
      expect(model?.automatic_compaction_threshold_tokens, `${reference}: threshold type`).toBeTypeOf('number')
      expect(model?.automatic_compaction_threshold_tokens, `${reference}: threshold value`).toBe(threshold)
      expect(model?.compaction_threshold_source, `${reference}: threshold source`).toBe(source)
    }
  })

  it.runIf(up)('reports revisions as decimal strings, not numbers', async () => {
    // Clients compare these with BigInt; a JSON number both breaks the contract and caps
    // precision at 2^53.
    const body = await (await fetch(`${BASE}/health/ready`, { headers })).json() as { data: Record<string, unknown> }
    for (const field of ['state_revision', 'metadata_revision']) {
      expect(typeof body.data[field], `${field} type`).toBe('string')
      expect(() => BigInt(String(body.data[field]))).not.toThrow()
    }
  })

  it.runIf(up)('returns Page<T> on id-bearing collection Routes', async () => {
    const projects = await (await fetch(`${BASE}/api/v1/projects`, { headers })).json() as { data: { items: { project_id: string }[] } }
    const projectId = projects.data.items[0]?.project_id
    const tasks = await (await fetch(`${BASE}/api/v1/tasks?limit=1`, { headers })).json() as { data: { items: { task_id: string }[] } }
    const taskId = tasks.data.items[0]?.task_id
    const paths = [
      ...(projectId === undefined ? [] : [`/api/v1/projects/${projectId}/workspaces`]),
      ...(taskId === undefined ? [] : [`/api/v1/tasks/${taskId}/agents`])
    ]
    expect(paths.length, 'had a Project to exercise').toBeGreaterThan(0)
    const wrong: string[] = []
    for (const path of paths) {
      const body = await (await fetch(`${BASE}${path}?limit=50`, { headers })).json() as { data: unknown }
      if (Array.isArray(body.data)) wrong.push(`${path}: bare array, expected Page<T>`)
      else if (!Array.isArray((body.data as { items?: unknown }).items)) wrong.push(`${path}: no items array`)
    }
    expect(wrong).toEqual([])
  })

  it.runIf(up)('supplies the per-Task Workspace set and Project counts', async () => {
    // Workspace inheritance and Project counts are supplied with the collection
    // without a request per row. Every Task inherits the Project Workspace set.
    const tasks = await (await fetch(`${BASE}/api/v1/tasks?limit=20`, { headers })).json() as { data: { items: { task_id: string, project_id: string, workspace_ids?: unknown }[] } }
    const wrong: string[] = []
    for (const task of tasks.data.items) {
      if (!Array.isArray(task.workspace_ids)) wrong.push(`${task.task_id}: workspace_ids is ${typeof task.workspace_ids}, expected an array`)
      else if (task.workspace_ids.some((id) => typeof id !== 'string')) wrong.push(`${task.task_id}: workspace_ids holds a non-string`)
    }
    expect(wrong).toEqual([])

    const projectId = tasks.data.items[0]?.project_id
    if (projectId !== undefined) {
      const detail = await (await fetch(`${BASE}/api/v1/projects/${projectId}`, { headers })).json() as { data: Record<string, unknown> }
      for (const field of ['task_count', 'active_task_count', 'session_count']) {
        expect(typeof detail.data[field], `ProjectDetail.${field}`).toBe('number')
      }
      expect(detail.data.project, 'ProjectDetail.project').toBeTypeOf('object')
      // The count must agree with the collection it counts, or it is worse than no count.
      expect(detail.data.task_count as number).toBeGreaterThanOrEqual(tasks.data.items.length)
    }
  })

  it.runIf(up)('reads and updates Project Skill settings with revision CAS', async () => {
    const projects = await (await fetch(`${BASE}/api/v1/projects`, { headers })).json() as { data: { items: { project_id: string }[] } }
    const projectId = projects.data.items[0]?.project_id
    if (projectId === undefined) throw new Error('The contract fixture must contain a Project.')
    const path = `/api/v1/projects/${projectId}/skills`
    const initialResponse = await fetch(`${BASE}${path}`, { headers })
    expect(initialResponse.status).toBe(200)
    const initial = await initialResponse.json() as { data: Record<string, unknown> }
    for (const field of requiredFields('ProjectSkillSettings')) expect(initial.data).toHaveProperty(field)
    expect(typeof initial.data.project_revision).toBe('number')
    expect(Array.isArray(initial.data.disabled_skill_ids)).toBe(true)
    expect(Array.isArray(initial.data.skills)).toBe(true)
    for (const skill of initial.data.skills as Record<string, unknown>[]) {
      for (const field of requiredFields('ProjectSkill')) expect(skill).toHaveProperty(field)
    }
    if (process.env.LENS_CONTRACT_FIXTURE !== '1') return
    const put = async (revision: unknown, ids: string[]) => fetch(`${BASE}${path}`, { method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ expected_project_revision: revision, disabled_skill_ids: ids }) })
    const saved = await put(initial.data.project_revision, ['skill:missing'])
    expect(saved.status).toBe(200)
    const result = await saved.json() as { data: Record<string, unknown> }
    expect(result.data.disabled_skill_ids).toEqual(['skill:missing'])
    expect((await put(initial.data.project_revision, [])).status).toBe(409)
    expect((await put(result.data.project_revision, [])).status).toBe(200)
  })

  it.runIf(up)('names entity ids as <entity>_id, not id', async () => {
    const body = await (await fetch(`${BASE}/api/v1/projects`, { headers })).json() as { data: { items: Record<string, unknown>[] } }
    for (const item of body.data.items) expect(typeof item.project_id, 'ProjectSummary.project_id').toBe('string')
  })

  it.runIf(up)('wraps detail Routes in their documented envelope', async () => {
    // `TASK-03` returned a bare `TaskSummary`, so a client reading `task.title` -- exactly what the
    // documented `TaskDetail` says to read -- dereferenced `undefined` and discarded the view.
    const tasks = await (await fetch(`${BASE}/api/v1/tasks?limit=1`, { headers })).json() as { data: { items: { task_id: string }[] } }
    const taskId = tasks.data.items[0]?.task_id
    if (taskId === undefined) return
    const detail = await (await fetch(`${BASE}/api/v1/tasks/${taskId}`, { headers })).json() as { data: Record<string, unknown> }
    expect(detail.data.task, 'TaskDetail.task').toBeTypeOf('object')
    for (const field of ['root_agent_count', 'total_agent_count', 'active_run_count']) {
      expect(typeof detail.data[field], `TaskDetail.${field}`).toBe('number')
    }

    // Session status and run count are derived, and were missing from the wire altogether.
    const sessions = await (await fetch(`${BASE}/api/v1/tasks/${taskId}/sessions?limit=5`, { headers })).json() as { data: { items: Record<string, unknown>[] } }
    for (const session of sessions.data.items) {
      expect(typeof session.status, 'SessionSummary.status').toBe('string')
      expect(typeof session.active_run_count, 'SessionSummary.active_run_count').toBe('number')
      expect(Object.hasOwn(session, 'root_agent_id'), 'SessionSummary.root_agent_id').toBe(true)
    }
  })

  it.runIf(up)('answers a batch read with the documented envelope', async () => {
    // The four batch Routes name their id list per entity and answer with `BatchReadResponse<T>`.
    // A single `ids` parameter rejected every request written to the contract, and a bare array
    // gave the caller no `items` and no way to learn which ids were missing.
    const projects = await (await fetch(`${BASE}/api/v1/projects?limit=1`, { headers })).json() as { data: { items: { project_id: string }[] } }
    const projectId = projects.data.items[0]?.project_id
    if (projectId === undefined) return
    const body = await (await fetch(`${BASE}/api/v1/messages/batch?project_id=${projectId}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message_ids: ['message_absent'] })
    })).json() as { data?: Record<string, unknown>, error?: { code: string } }
    expect(body.error?.code, 'accepted the documented id field').toBeUndefined()
    const data = body.data ?? {}
    expect(Array.isArray(data.items), 'BatchReadResponse.items').toBe(true)
    // An id that does not resolve is reported, not fatal: the caller asked about a set.
    expect(data.missing_ids, 'BatchReadResponse.missing_ids').toEqual(['message_absent'])
    expect(typeof data.state_revision, 'BatchReadResponse.state_revision').toBe('string')
    expect(typeof data.generated_at, 'BatchReadResponse.generated_at').toBe('string')
  })

  it.runIf(up)('honours the documented page direction', async context => {
    const projects = await (await fetch(`${BASE}/api/v1/projects?limit=1`, { headers })).json() as { data: { items: { project_id: string }[] } }
    for (const { project_id } of projects.data.items) {
      const scope = `project_id=${encodeURIComponent(project_id)}`
      const tasks = await (await fetch(`${BASE}/api/v1/tasks?limit=20&${scope}`, { headers })).json() as { data: { items: { task_id: string }[] } }
      for (const { task_id } of tasks.data.items) {
        const sessions = await (await fetch(`${BASE}/api/v1/tasks/${task_id}/sessions?${scope}`, { headers })).json() as { data: { items: { root_agent_id: string | null }[] } }
        for (const { root_agent_id } of sessions.data.items) {
          if (!root_agent_id) continue
          const page = async (direction: string, cursor?: string) => {
            const params = new URLSearchParams({ project_id, limit: '2', direction })
            if (cursor) params.set('cursor', cursor)
            const response = await fetch(`${BASE}/api/v1/agents/${root_agent_id}/context?${params}`, { headers })
            expect(response.status).toBe(200)
            const body = await response.json() as { data: { items: { ordinal: number, content: string }[], next_cursor: string | null } }
            return { contents: body.data.items.map(item => item.content), ordinals: body.data.items.map(item => item.ordinal), next: body.data.next_cursor }
          }
          const first = await page('forward')
          if (!first.next) continue
          const last = await page('backward')
          expect(last.next).toBeTypeOf('string')
          const nextForward = await page('forward', first.next)
          const nextBackward = await page('backward', last.next!)
          const ascending = [...first.ordinals, ...nextForward.ordinals]
          const descending = [...last.ordinals, ...nextBackward.ordinals]
          expect(ascending).toEqual([...new Set(ascending)].sort((a, b) => a - b))
          expect(descending).toEqual([...new Set(descending)].sort((a, b) => b - a))
          expect(descending[0]).toBeGreaterThan(first.ordinals[1]!)
          if (process.env.LENS_CONTRACT_FIXTURE === '1') {
            expect(first.contents).toEqual(['Fixture request 0', 'Fixture request 1'])
            expect(nextForward.contents).toEqual(['Fixture request 2', 'Fixture request 3'])
            expect(last.contents).toEqual(['Fixture response', 'Fixture request 23'])
            expect(nextBackward.contents).toEqual(['Fixture request 22', 'Fixture request 21'])
          }
          return
        }
      }
    }
    if (process.env.LENS_CONTRACT_FIXTURE === '1') throw new Error('The contract fixture must exercise a second context page.')
    context.skip('No sampled Session has enough context to exercise a second page.')
  })

  it.runIf(up)('names every wire field in snake_case', async () => {
    // The Server returned its internal objects verbatim on two Routes, so `file_digest` and
    // `capability_id` arrived as `fileDigest` and `id`. Nothing failed loudly: the reading side saw
    // `undefined`, dropped the field from the next request body, and the Server then rejected that
    // request for a missing required property. Names are part of the contract.
    const opaque = new Set(['content', 'arguments', 'result', 'schema', 'parameters', 'payload',
      'fields', 'attributes', 'input_schema', 'output_schema', 'config', 'metadata', 'details'])
    const camel = /[a-z][A-Z]/u
    function offenders(value: unknown, depth = 0): readonly string[] {
      if (depth > 4 || value === null || typeof value !== 'object') return []
      if (Array.isArray(value)) return value.slice(0, 3).flatMap((entry) => offenders(entry, depth + 1))
      return Object.entries(value).flatMap(([key, entry]) => [
        ...(camel.test(key) ? [key] : []),
        ...(opaque.has(key) ? [] : offenders(entry, depth + 1))
      ])
    }
    const found: string[] = []
    for (const [path] of [...HEALTH, ...EXPECTATIONS]) {
      const body = await (await fetch(`${BASE}${path}?limit=3`, { headers })).json() as { data?: unknown }
      for (const key of new Set(offenders(body.data))) found.push(`${path}: ${key}`)
    }
    expect(found).toEqual([])
  })

  it.runIf(up)('emits kind and occurred_at on the SSE envelope', async () => {
    // The event name in the `event:` line is not visible to a consumer reading the body.
    const res = await fetch(`${BASE}/api/v1/events`, { headers: { ...headers, Accept: 'text/event-stream' } })
    const reader = res.body?.getReader()
    expect(reader).toBeDefined()
    const chunk = await reader?.read()
    await reader?.cancel()
    const frame = new TextDecoder().decode(chunk?.value)
    const line = frame.split('\n').find((entry) => entry.startsWith('data: '))
    expect(line, 'first SSE frame carries data').toBeDefined()
    const event = JSON.parse((line ?? '').slice(6)) as Record<string, unknown>
    expect(typeof event.kind, 'kind').toBe('string')
    expect(typeof event.occurred_at, 'occurred_at').toBe('string')
    expect(typeof event.instance_epoch, 'instance_epoch').toBe('string')
    expect(typeof event.state_revision, 'state_revision').toBe('string')
  })
})
