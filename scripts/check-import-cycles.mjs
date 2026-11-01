import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { ESLint } from 'eslint'

const directory = await mkdtemp(join(process.cwd(), 'scripts', '.cycle-fixture-'))
try {
  const files = {
    'runtime-a.ts': "import { b } from './runtime-b.js'\nexport const a = () => b()\n",
    'runtime-b.ts': "import { a } from './runtime-a.js'\nexport const b = () => a()\n",
    'type-a.ts': "import type { B } from './type-b.js'\nexport interface A { child?: B }\n",
    'type-b.ts': "import type { A } from './type-a.js'\nexport interface B { child?: A }\n",
    'missing.ts': "import { missing } from './missing-target.js'\nexport const value = missing\n",
    'alias-a.ts': "import { aliasB } from '@lens/cycle-fixture'\nexport const aliasA = () => aliasB()\n",
    'alias-b.ts': "import { aliasA } from './alias-a.js'\nexport const aliasB = () => aliasA()\n",
    'real-alias.ts': "export { navigation } from '@lens/domain'\n"
  }
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(join(directory, name), content)))
  const base = JSON.parse(await readFile('tsconfig.base.json', 'utf8'))
  const config = { extends: join(process.cwd(), 'tsconfig.json'), compilerOptions: { paths: {
    ...base.compilerOptions.paths,
    '@lens/cycle-fixture': [relative(process.cwd(), join(directory, 'alias-b.ts')).replaceAll('\\', '/')]
  } } }
  const project = join(directory, 'tsconfig.json')
  await writeFile(project, JSON.stringify(config))
  const eslint = new ESLint({ overrideConfig: [{
    files: ['scripts/.cycle-fixture-*/**/*.ts'],
    settings: { 'import/resolver': { typescript: { project } } }
  }] })
  const results = await eslint.lintFiles(Object.keys(files).map(name => relative(process.cwd(), join(directory, name))))
  const messages = name => results.find(result => result.filePath.endsWith(name))?.messages ?? []
  for (const name of ['runtime-a.ts', 'runtime-b.ts', 'alias-a.ts', 'alias-b.ts']) {
    assert.ok(messages(name).some(message => message.ruleId === 'import/no-cycle'), `${name}: runtime cycle was not detected`)
    assert.ok(!messages(name).some(message => message.ruleId === 'import/no-unresolved'), `${name}: import did not resolve`)
  }
  for (const name of ['type-a.ts', 'type-b.ts', 'real-alias.ts']) assert.equal(messages(name).length, 0, `${name}: valid import was rejected`)
  assert.ok(messages('missing.ts').some(message => message.ruleId === 'import/no-unresolved'), 'missing import was not detected')
  console.log('Import-cycle, resolution and workspace-alias calibration passed.')
} finally {
  await rm(directory, { recursive: true, force: true })
}
