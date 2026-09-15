#!/usr/bin/env node
/**
 * Copies the built web assets into this package, without their sourcemaps.
 *
 * Runs from `prepack`, so `npm pack` and `npm publish` always take a fresh build rather than whatever was
 * last copied here. The alternative -- committing the assets -- puts build output in git and lets the
 * package drift from the source it claims to be.
 *
 * The maps are dropped, not forgotten. `vite.config.ts` sets `sourcemap: true`, and the emitted maps carry
 * `sourcesContent`: measured at 183 embedded files, 63 of them `.ts`/`.tsx`. This package is published
 * publicly while the repository stays private, so shipping the maps would publish the complete frontend
 * source with its comments and defeat the point of keeping the repository closed.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const built = resolve(packageRoot, '..', '..', 'apps', 'webui', 'dist')

if (!existsSync(join(built, 'index.html'))) {
  process.stderr.write(`No build at ${built}.\nRun \`pnpm run build\` at the repository root first.\n`)
  process.exit(1)
}

for (const stale of ['assets', 'index.html']) {
  rmSync(join(packageRoot, stale), { recursive: true, force: true })
}

for (const entry of readdirSync(built)) {
  cpSync(join(built, entry), join(packageRoot, entry), { recursive: true })
}

let removed = 0
const strip = (directory) => {
  if (!existsSync(directory)) return
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) {
      strip(path)
      continue
    }
    if (entry.endsWith('.map')) {
      unlinkSync(path)
      removed += 1
    }
  }
}
mkdirSync(join(packageRoot, 'assets'), { recursive: true })
strip(packageRoot)

// stderr, not stdout: this runs from `prepack`, and `npm pack --json` parses stdout -- progress
// written there corrupts the output that tooling reads.
process.stderr.write(`Collected Facet assets from ${built} (${removed} sourcemap(s) excluded).\n`)
