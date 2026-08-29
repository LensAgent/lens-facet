import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const coreRoot = resolve(process.env.LENS_CORE_PATH ?? resolve(repositoryRoot, '../lens-core'))
const coreServerPath = resolve(coreRoot, 'apps/server/src/http/server.ts')
const coreErrorsPath = resolve(coreRoot, 'packages/contracts/src/errors.ts')
const facetRoutesPath = resolve(repositoryRoot, 'packages/api-client/src/routes.ts')
const metadataPath = resolve(repositoryRoot, 'packages/contracts-types/src/metadata.ts')
const facetErrorsPath = resolve(repositoryRoot, 'packages/contracts-types/src/error-codes.ts')
const mode = process.argv[2] ?? '--check'

if (mode !== '--check' && mode !== '--write') {
  fail('Usage: node scripts/contracts-sync.mjs --check|--write')
}

const [coreServer, coreErrorsSource, facetRoutesSource] = await Promise.all([
  readFile(coreServerPath, 'utf8'),
  readFile(coreErrorsPath, 'utf8'),
  readFile(facetRoutesPath, 'utf8')
])
const coreRoutes = collectCoreRoutes(parse(coreServerPath, coreServer))
const coreErrors = readStringArray(parse(coreErrorsPath, coreErrorsSource), 'ERROR_CODES')
const facetRoutes = collectFacetRoutes(parse(facetRoutesPath, facetRoutesSource))
const sourceCommit = execFileSync('git', ['-C', coreRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const sourceDigest = `sha256:${createHash('sha256').update(JSON.stringify({
  routes: [...coreRoutes].sort(),
  error_codes: coreErrors
})).digest('hex')}`
const registeredRouteCount = facetRoutes.filter((route) => route.availability === 'registered').length
const requiredRouteCount = facetRoutes.length - registeredRouteCount
const expectedMetadata = {
  source_repository: 'LensAgent/lens-core',
  source_commit: sourceCommit,
  source_digest: sourceDigest,
  generated_at: new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z'),
  contract_version: 'frontend-http-v1',
  explicit_route_count: coreRoutes.size,
  required_route_count: requiredRouteCount,
  total_route_count: facetRoutes.length,
  error_code_count: coreErrors.length
}

if (mode === '--write') {
  await Promise.all([
    writeFile(metadataPath, printMetadata(expectedMetadata)),
    writeFile(facetErrorsPath, printErrorCodes(coreErrors))
  ])
}

const [metadataSource, facetErrorsSource] = await Promise.all([
  readFile(metadataPath, 'utf8'),
  readFile(facetErrorsPath, 'utf8')
])
const actualMetadata = readObject(parse(metadataPath, metadataSource), 'CONTRACT_METADATA')
const facetErrors = readStringArray(parse(facetErrorsPath, facetErrorsSource), 'ERROR_CODES')
const failures = []

for (const route of facetRoutes) {
  const key = `${route.method} ${route.path}`
  if (route.availability === 'registered' && !coreRoutes.has(key)) {
    failures.push(`Facet marks ${key} as registered, but Core does not register it.`)
  }
  if (route.availability === 'required' && coreRoutes.has(key)) {
    failures.push(`Core now registers ${key}; change its Facet availability to registered.`)
  }
}
const facetRouteKeys = new Set(facetRoutes.map((route) => `${route.method} ${route.path}`))
for (const key of coreRoutes) {
  if (!facetRouteKeys.has(key)) failures.push(`Core registers ${key}, but the Facet Route Catalog omits it.`)
}

for (const [key, expected] of Object.entries(expectedMetadata)) {
  if (key === 'generated_at') continue
  if (actualMetadata[key] !== expected) {
    failures.push(`CONTRACT_METADATA.${key} is ${JSON.stringify(actualMetadata[key])}; expected ${JSON.stringify(expected)}.`)
  }
}
if (!sameArray(facetErrors, coreErrors)) {
  failures.push('Facet ERROR_CODES do not exactly match Core ERROR_CODES.')
}

if (failures.length > 0) {
  fail(`Contract sync failed:\n${failures.map((item) => `- ${item}`).join('\n')}`)
}

process.stdout.write(`Contract sync passed: ${coreRoutes.size} Routes, ${coreErrors.length} error codes, ${sourceCommit.slice(0, 12)}.\n`)

function parse(path, source) {
  return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
}

function collectCoreRoutes(sourceFile) {
  const routes = new Set()
  const methods = new Set(['get', 'post', 'put', 'patch', 'delete'])

  const visit = (node, bindings = new Map()) => {
    if (ts.isForOfStatement(node)
      && ts.isVariableDeclarationList(node.initializer)
      && node.initializer.declarations.length === 1
      && ts.isIdentifier(node.initializer.declarations[0].name)
      && ts.isArrayLiteralExpression(unwrapExpression(node.expression))) {
      const name = node.initializer.declarations[0].name.text
      const values = unwrapExpression(node.expression).elements
        .filter(ts.isStringLiteralLike)
        .map((element) => element.text)
      for (const value of values) visit(node.statement, new Map([...bindings, [name, value]]))
      return
    }
    if (ts.isCallExpression(node)
      && ts.isPropertyAccessExpression(node.expression)
      && ts.isIdentifier(node.expression.expression)
      && node.expression.expression.text === 'app'
      && methods.has(node.expression.name.text)) {
      const path = evaluateString(node.arguments[0], bindings)
      if (path?.startsWith('/') === true) routes.add(`${node.expression.name.text.toUpperCase()} ${path}`)
    }
    ts.forEachChild(node, (child) => visit(child, bindings))
  }

  visit(sourceFile)
  return routes
}

function collectFacetRoutes(sourceFile) {
  const routes = []
  const visit = (node) => {
    if (ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === 'route'
      && ts.isStringLiteralLike(node.arguments[1])
      && ts.isStringLiteralLike(node.arguments[2])) {
      let availability = 'registered'
      const options = node.arguments[6]
      if (options !== undefined && ts.isObjectLiteralExpression(options)) {
        for (const property of options.properties) {
          if (ts.isPropertyAssignment(property)
            && property.name.getText(sourceFile) === 'availability'
            && ts.isStringLiteralLike(property.initializer)) availability = property.initializer.text
        }
      }
      routes.push({
        method: node.arguments[1].text,
        path: node.arguments[2].text,
        availability
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return routes
}

function evaluateString(node, bindings) {
  if (node === undefined) return undefined
  const expression = unwrapExpression(node)
  if (ts.isStringLiteralLike(expression)) return expression.text
  if (!ts.isTemplateExpression(expression)) return undefined
  let value = expression.head.text
  for (const span of expression.templateSpans) {
    if (!ts.isIdentifier(span.expression) || !bindings.has(span.expression.text)) return undefined
    value += bindings.get(span.expression.text) + span.literal.text
  }
  return value
}

function unwrapExpression(node) {
  let current = node
  while (ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isParenthesizedExpression(current)) {
    current = current.expression
  }
  return current
}

function findVariable(sourceFile, name) {
  let found
  const visit = (node) => {
    if (found !== undefined) return
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) found = node.initializer
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  if (found === undefined) throw new Error(`Could not find ${name} in ${sourceFile.fileName}.`)
  return found
}

function readStringArray(sourceFile, name) {
  const initializer = unwrapExpression(findVariable(sourceFile, name))
  if (!ts.isArrayLiteralExpression(initializer)) throw new Error(`${name} must be an array literal.`)
  return initializer.elements.map((element) => {
    if (!ts.isStringLiteralLike(element)) throw new Error(`${name} must contain only string literals.`)
    return element.text
  })
}

function readObject(sourceFile, name) {
  let initializer = unwrapExpression(findVariable(sourceFile, name))
  if (ts.isCallExpression(initializer)
    && ts.isPropertyAccessExpression(initializer.expression)
    && initializer.expression.expression.getText(sourceFile) === 'Object'
    && initializer.expression.name.text === 'freeze') initializer = unwrapExpression(initializer.arguments[0])
  if (!ts.isObjectLiteralExpression(initializer)) throw new Error(`${name} must be an object literal.`)
  return Object.fromEntries(initializer.properties.map((property) => {
    if (!ts.isPropertyAssignment(property)) throw new Error(`${name} contains an unsupported property.`)
    const key = ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)
      ? property.name.text
      : property.name.getText(sourceFile)
    const value = property.initializer
    if (ts.isStringLiteralLike(value)) return [key, value.text]
    if (ts.isNumericLiteral(value)) return [key, Number(value.text)]
    throw new Error(`${name}.${key} must be a string or number literal.`)
  }))
}

function printMetadata(metadata) {
  const properties = Object.entries(metadata).map(([key, value]) => ts.factory.createPropertyAssignment(
    key,
    typeof value === 'number' ? ts.factory.createNumericLiteral(value) : ts.factory.createStringLiteral(value, true)
  ))
  const declaration = ts.factory.createVariableStatement(
    [ts.factory.createModifier(ts.SyntaxKind.ExportKeyword)],
    ts.factory.createVariableDeclarationList([
      ts.factory.createVariableDeclaration(
        'CONTRACT_METADATA',
        undefined,
        undefined,
        ts.factory.createCallExpression(
          ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('Object'), 'freeze'),
          undefined,
          [ts.factory.createObjectLiteralExpression(properties, true)]
        )
      )
    ], ts.NodeFlags.Const)
  )
  return printStatements([declaration])
}

function printErrorCodes(errorCodes) {
  const declaration = ts.factory.createVariableStatement(
    [ts.factory.createModifier(ts.SyntaxKind.ExportKeyword)],
    ts.factory.createVariableDeclarationList([
      ts.factory.createVariableDeclaration(
        'ERROR_CODES',
        undefined,
        undefined,
        ts.factory.createAsExpression(
          ts.factory.createArrayLiteralExpression(errorCodes.map((code) => ts.factory.createStringLiteral(code, true)), true),
          ts.factory.createTypeReferenceNode('const')
        )
      )
    ], ts.NodeFlags.Const)
  )
  const errorCodeType = ts.factory.createTypeAliasDeclaration(
    [ts.factory.createModifier(ts.SyntaxKind.ExportKeyword)],
    'ErrorCode',
    undefined,
    ts.factory.createIndexedAccessTypeNode(
      ts.factory.createTypeQueryNode(ts.factory.createIdentifier('ERROR_CODES')),
      ts.factory.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword)
    )
  )
  return printStatements([declaration, errorCodeType])
}

function printStatements(statements) {
  const sourceFile = ts.factory.updateSourceFile(ts.createSourceFile('generated.ts', '', ts.ScriptTarget.Latest), statements)
  return `${ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(sourceFile)}`
}

function sameArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}
