import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const coreRoot = resolve(process.argv[2])
const fromCore = relative => import(pathToFileURL(join(coreRoot, relative)).href)
const [{ createServer }, { openDatabase }, { Store }, { EventBus }, { ConfigRuntime }, { Observability }, { ACCESS_PERMISSIONS }] = await Promise.all([
  fromCore('src/http/server.ts'), fromCore('src/store/database.ts'), fromCore('src/store/store.ts'),
  fromCore('src/runtime/events.ts'), fromCore('src/config/runtime.ts'), fromCore('src/runtime/observability.ts'), fromCore('src/contracts/authorization.ts')
])
const require = createRequire(join(coreRoot, 'package.json'))
const { parse } = require('jsonc-parser')
const directory = await mkdtemp(join(tmpdir(), 'lens-facet-contract-'))
let app, store, events, observability
let closing = false
async function close() {
  if (closing) return
  closing = true
  events?.close()
  await app?.close()
  await store?.close()
  await observability?.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
}
try {
  const source = parse(await readFile(join(coreRoot, 'config/lens.example.jsonc'), 'utf8'))
  for (const provider of Object.values(source.providers)) provider.options = {}
  source.providers['contract-fixture'] = {
    adapter: '@ai-sdk/openai',
    options: {},
    reasoningEfforts: ['none'],
    compactionThresholdTokens: 90_000,
    models: {
      'model-override': { contextWindowTokens: 128_000, maxOutputTokens: 8192, compactionThresholdTokens: 48_000 },
      'provider-inherited': { contextWindowTokens: 128_000, maxOutputTokens: 8192 }
    }
  }
  source.tls.enabled = false
  source.listen.host = '127.0.0.1'
  delete source.observability
  await writeFile(join(directory, 'lens.jsonc'), JSON.stringify(source))
  const config = new ConfigRuntime(directory, 'lens.jsonc')
  await config.load()
  events = new EventBus('contract-fixture', { maxBufferedEvents: 100, maxBufferedBytes: 1_000_000 }, () => 0)
  store = new Store(openDatabase(directory, 'fixture.db'), events)
  const project = store.createProject('Contract fixture', [directory])
  const task = store.createTask(project.id, 'Contract fixture')
  const session = store.createSession(project.id, task.id, 'Contract fixture')
  const model = Object.entries(source.providers).flatMap(([provider, value]) => Object.keys(value.models).map(name => `${provider}/${name}`))[0]
  const agent = store.createAgent(project.id, { taskId: task.id, sessionId: session.id,
    name: 'Fixture', model, modelReasoningEffort: 'none', policyPreset: 'Read', capabilities: {}, loadedCapabilities: [] })
  for (let index = 0; index < 24; index++) store.enqueueMessage(project.id, agent.id, `Fixture request ${index}`)
  const claimed = store.claimRun(project.id, agent.id)
  for (const pending of claimed.pending) store.consumePending(project.id, pending.id)
  store.appendAssistantMessage(project.id, agent.id, claimed.step.id, 'Fixture response')
  store.finishStep(project.id, claimed.step.id, 'success')
  observability = new Observability(directory, undefined)
  const runtime = { registry: { catalog: () => [], list: () => [], discoveredSkills: () => [
    { id: 'skill:fixture', title: 'Fixture Skill', description: 'Contract fixture' }
  ] }, refreshSkills() {}, async ensureSkills() {}, skillDiscovery: () => ({ available: true, unsharedExecutors: [], sources: {}, issues: [] }),
    contractDigest: () => 'fixture', capabilitiesDigest: () => 'fixture', metadataRevision: 0 }
  app = createServer({ config, events, store, observability, defaultProjectId: project.id,
    pair: { pairDigest: 'fixture', metadataRevision: 0, validateAuthority: authority => authority,
      authorize: async () => ({ source: 'user', clientId: 'fixture', strongTrust: true, transport: 'http', correlationId: 'fixture',
        authorization: { clientId: 'fixture', authEpoch: 1, policyRevision: 1, permissions: ACCESS_PERMISSIONS, projectIds: ['*'] } }) },
    runtime: () => runtime, ready: () => ({ mode: 'full', blockers: [] }) })
  await app.listen({ host: '127.0.0.1', port: 0 })
  process.send?.({ baseUrl: `http://127.0.0.1:${app.server.address().port}` })
  process.once('message', () => { void close().then(() => process.exit(0), error => { console.error(error.message); process.exit(1) }) })
  process.once('SIGTERM', () => { void close().then(() => process.exit(0), () => process.exit(1)) })
} catch (error) {
  await close()
  throw error
}
