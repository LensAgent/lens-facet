import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { clearTimeout, setTimeout } from 'node:timers'

const facetRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const coreRoot = resolve(process.argv[2] ?? join(facetRoot, '../lens-core'))
if (!existsSync(join(coreRoot, 'src/http/server.ts'))) throw new Error('Core source is required: run pnpm test:contract <Core checkout>.')
const coreRequire = createRequire(join(coreRoot, 'package.json'))
for (const [name, root] of [['Facet', facetRoot], ['Core', coreRoot]]) {
  const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim()
  const modified = execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8', windowsHide: true }).length > 0
  console.log(`Contract ${name} revision: ${revision}${modified ? ' (working tree modified)' : ''}`)
}
console.log('The fixture uses isolated temporary state and a test authorization stub; it does not call a model or access user sessions.')
const fixture = spawn(process.execPath, ['--import', pathToFileURL(coreRequire.resolve('tsx')).href, join(facetRoot, 'scripts/contract-fixture.mjs'), coreRoot], {
  cwd: coreRoot, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true
})
const fixtureClosed = new Promise(resolveClosed => fixture.once('close', resolveClosed))
try {
  const baseUrl = await new Promise((resolveReady, reject) => {
    const timeout = setTimeout(() => reject(new Error('Core contract fixture did not start.')), 20_000)
    fixture.once('error', error => { clearTimeout(timeout); reject(error) })
    fixture.once('exit', code => { clearTimeout(timeout); reject(new Error(`Core contract fixture exited before readiness (${code}).`)) })
    fixture.once('message', message => {
      clearTimeout(timeout)
      if (typeof message?.baseUrl !== 'string') reject(new Error('Invalid fixture readiness response.'))
      else resolveReady(message.baseUrl)
    })
  })
  const test = spawn(process.execPath, [join(facetRoot, 'node_modules/vitest/vitest.mjs'), 'run', 'packages/api-client/src/contract-shape.test.ts'], {
    cwd: facetRoot, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, LENS_CONTRACT_BASE_URL: baseUrl, LENS_CONTRACT_FINGERPRINT: 'fixture', LENS_CONTRACT_CREDENTIAL: '', LENS_CONTRACT_REQUIRED: '1', LENS_CONTRACT_FIXTURE: '1' }
  })
  process.exitCode = await new Promise((resolveExit, reject) => { test.once('error', reject); test.once('exit', code => resolveExit(code ?? 1)) })
} finally {
  if (fixture.connected) fixture.send('close')
  if (fixture.exitCode === null && fixture.signalCode === null) {
    const timer = setTimeout(() => fixture.kill(), 10_000)
    await fixtureClosed
    clearTimeout(timer)
  }
}
