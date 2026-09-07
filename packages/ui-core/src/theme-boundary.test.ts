import { readFileSync, readdirSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Executable form of the acceptance checks in
 * docs/architecture/ui-component-system-decision.md. Those were a list of greps to run
 * by hand, which is how the repository ended up with 191 appearance-branched colour
 * rules and 21 `.mantine-*` overrides against a decision that forbade both.
 */
const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..', '..', '..')
const uiCoreSrc = here
const tokens = readFileSync(join(repoRoot, 'tokens.css'), 'utf8')
const facetCss = readFileSync(join(uiCoreSrc, 'styles.css'), 'utf8')
const shellCss = readFileSync(join(repoRoot, 'apps', 'webui', 'src', 'styles.css'), 'utf8')
const theme = readFileSync(join(uiCoreSrc, 'theme.tsx'), 'utf8')

async function sourceFiles(): Promise<readonly string[]> {
  const entries = await readdir(uiCoreSrc)
  return entries
    .filter((entry) => (entry.endsWith('.ts') || entry.endsWith('.tsx')) && !entry.endsWith('.test.ts'))
    .map((entry) => join(uiCoreSrc, entry))
}

// A declaration assigns a custom property; `var(--mantine-x)` merely reads one.
function assignmentsOf(css: string, prefix: string): readonly string[] {
  return [...css.matchAll(/(--[a-z0-9-]+)\s*:/gu)]
    .map((match) => match[1] ?? '')
    .filter((name) => name.startsWith(prefix))
}

describe('theme boundary', () => {
  it('declares the theme in exactly one file', async () => {
    const offenders: string[] = []
    for (const file of await sourceFiles()) {
      if (file.endsWith('theme.tsx')) continue
      if (readFileSync(file, 'utf8').includes('createTheme')) offenders.push(file)
    }
    expect(offenders).toEqual([])
    expect(theme).toContain('createTheme')
  })

  it('never reassigns a Mantine variable', () => {
    for (const [label, css] of [['tokens.css', tokens], ['ui-core/styles.css', facetCss], ['webui/styles.css', shellCss]] as const) {
      expect(assignmentsOf(css, '--mantine-'), label).toEqual([])
    }
  })

  it('keeps the alias layer free of literal values', () => {
    // Every alias must resolve to a Mantine variable, so the layer is a naming scheme
    // rather than a second palette. Literal colours are what made the previous
    // tokens.css single-mode.
    const literalColour = /(#[0-9a-f]{3,8}\b|\b(?:oklch|rgb|rgba|hsl|hsla|lab|lch|color-mix)\()/giu
    const aliasBlock = tokens.slice(tokens.indexOf(':root'))
    expect(aliasBlock.match(literalColour) ?? []).toEqual([])
    for (const alias of assignmentsOf(tokens, '--color-')) {
      const value = new RegExp(`${alias}\\s*:([^;]+);`, 'u').exec(tokens)?.[1] ?? ''
      expect(value, alias).toContain('--mantine-')
    }
  })

  it('has no appearance-branched colour rules', () => {
    // Mantine's [data-mantine-color-scheme] is the only appearance hook. A second one
    // means the alias layer stopped being light/dark aware.
    expect(facetCss).not.toContain('data-appearance')
    expect(shellCss).not.toContain('data-appearance')
  })

  it('sets no appearance attribute of its own', async () => {
    // Matches on the attribute being written rather than merely named, so the comment
    // in theme.tsx explaining why it is absent does not trip this.
    for (const file of await sourceFiles()) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/setAttribute\(\s*['"`]data-appearance/u)
    }
  })

  it('does not reach into Mantine component internals', () => {
    expect(facetCss).not.toMatch(/\.mantine-/u)
    expect(shellCss).not.toMatch(/\.mantine-/u)
  })

  it('does not restyle native controls globally', () => {
    // A bare `button {}` or `input {}` rule would restyle every Mantine control.
    expect(facetCss).not.toMatch(/(^|\})\s*(button|input|select|textarea)\s*(,[^{]*)?\{/u)
  })
})

/**
 * Mantine defines every colour variable only under
 * `:root[data-mantine-color-scheme='dark'|'light']` — there is no scheme-independent
 * fallback. Since tokens.css resolves the entire shell through those variables, an alias
 * pointing at a name Mantine does not define, or a document without the scheme attribute,
 * paints nothing at all: no background, no text, no borders. That is indistinguishable from
 * a crash, which is exactly how it presented.
 */
describe('token resolution', () => {
  const mantineDir = join(repoRoot, 'node_modules', '.pnpm')
  const pkg = readdirSync(mantineDir).find((entry) => entry.startsWith('@mantine+core@'))
  const mantineCss = pkg === undefined
    ? ''
    : readFileSync(join(mantineDir, pkg, 'node_modules', '@mantine', 'core', 'styles.css'), 'utf8')
  const indexHtml = readFileSync(join(repoRoot, 'apps', 'webui', 'index.html'), 'utf8')

  // Colours declared in createTheme get their -filled/-light/-N variants generated at
  // runtime by Mantine's CSS variables resolver, so they are absent from the static file.
  const themeColours = [...theme.matchAll(/^\s{4}([a-z][a-zA-Z0-9]*):\s*\[/gmu)].map((match) => match[1] ?? '')

  // theme.tsx may also add variables through `cssVariablesResolver`; those are injected at
  // runtime and so are likewise absent from the static file. A variable defined for only one
  // scheme still fails, because the alias reading it would then resolve to nothing.
  function resolverVariables(scheme: string): ReadonlySet<string> {
    const block = new RegExp(`${scheme}:\\s*\\{([^}]*)\\}`, 'u').exec(theme)?.[1] ?? ''
    return new Set([...block.matchAll(/'(--mantine-[a-z0-9-]+)'\s*:/gu)].map((match) => match[1] ?? ''))
  }

  function declared(scheme: string): ReadonlySet<string> {
    const names = new Set<string>()
    for (const block of mantineCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
      const selector = block[1] ?? ''
      if (selector.includes('data-mantine-color-scheme') && !selector.includes(scheme)) continue
      for (const declaration of (block[2] ?? '').matchAll(/(--mantine-[a-z0-9-]+)\s*:/gu)) {
        names.add(declaration[1] ?? '')
      }
    }
    return names
  }

  it('ships the colour scheme attribute in the document', () => {
    expect(indexHtml).toMatch(/<html[^>]*data-mantine-color-scheme=/u)
  })

  it('resolves every alias in both schemes', () => {
    expect(mantineCss.length, 'located @mantine/core styles.css').toBeGreaterThan(0)
    const aliases = [...tokens.slice(tokens.indexOf(':root')).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gu)]
    expect(aliases.length).toBeGreaterThan(20)
    for (const scheme of ['dark', 'light']) {
      const available = new Set([...declared(scheme), ...resolverVariables(scheme)])
      for (const [, name, value] of aliases) {
        for (const reference of (value ?? '').matchAll(/var\((--mantine-[a-z0-9-]+)/gu)) {
          const target = reference[1] ?? ''
          const custom = themeColours.some((colour) => target.startsWith(`--mantine-color-${colour}-`))
          expect(available.has(target) || custom, `${name} -> ${target} (${scheme})`).toBe(true)
        }
      }
    }
  })
})

/**
 * The alias layer names roles, but nothing stopped a rule from using a surface alias for `color`
 * or a text alias for `background`. That is what happened when tokens.css was repointed at
 * Mantine: 134 rules kept their old meaning while the aliases changed under them, putting the
 * page-surface colour on a panel surface at 1.14:1 and secondary text at 1.35:1.
 */
describe('token roles', () => {
  const SURFACE = ['--color-paper', '--color-surface', '--color-surface-raised', '--color-surface-inset',
    '--color-sidebar', '--color-sidebar-raised', '--color-sidebar-hover', '--color-chat',
    '--color-chat-raised', '--color-control-panel', '--color-overlay']
  const TEXT = ['--color-ink', '--color-ink-muted']
  const RULE = ['--color-rule', '--color-rule-strong']

  function declarations(css: string, property: RegExp): readonly (readonly [number, string])[] {
    return [...css.matchAll(property)].map((match) => [css.slice(0, match.index).split('\n').length, match[1] ?? ''] as const)
  }

  for (const [label, css] of [['ui-core/styles.css', facetCss], ['webui/styles.css', shellCss]] as const) {
    it(`${label} never paints a surface or rule alias as text`, () => {
      const offenders = declarations(css, /(?<!-)\bcolor:\s*var\((--color-[a-z-]+)\)/gu)
        .filter(([, token]) => SURFACE.includes(token) || RULE.includes(token))
        .map(([line, token]) => `${label}:${line} color: ${token}`)
      expect(offenders).toEqual([])
    })

    it(`${label} never paints a text alias as background`, () => {
      const offenders = declarations(css, /background(?:-color)?:\s*var\((--color-[a-z-]+)\)/gu)
        .filter(([, token]) => TEXT.includes(token) || RULE.includes(token))
        .map(([line, token]) => `${label}:${line} background: ${token}`)
      expect(offenders).toEqual([])
    })
  }

  it('keeps a selected row lighter than the surface it sits on', () => {
    // Mantine builds a dark-scheme `*-light` as `darken(shade 9, 0.5)`. With a primary whose shade
    // 9 is already dark that lands below the panel colour, so the selected Project row rendered
    // darker than the rail around it. Selection has to read as raised, not recessed.
    //
    // The check resolves whatever `--color-sidebar-active` actually points at, applying Mantine's
    // own dark-scheme rule, so it fails both for a too-dark palette shade and for pointing the
    // alias back at a `*-light` variant.
    const pkg = readdirSync(join(repoRoot, 'node_modules', '.pnpm')).find((entry) => entry.startsWith('@mantine+core@'))
    const mantineCss = pkg === undefined ? '' : readFileSync(join(repoRoot, 'node_modules', '.pnpm', pkg, 'node_modules', '@mantine', 'core', 'styles.css'), 'utf8')
    const palette = [...(/slate:\s*\[([^\]]*)\]/u.exec(theme)?.[1] ?? '').matchAll(/'(#[0-9a-fA-F]{6})'/gu)].map((match) => match[1] ?? '')
    expect(palette.length, 'read the primary palette from theme.tsx').toBe(10)

    const darken = (value: string, amount: number): string => '#' + [1, 3, 5]
      .map((offset) => Math.round(Number.parseInt(value.slice(offset, offset + 2), 16) * (1 - amount)))
      .map((channel) => channel.toString(16).padStart(2, '0'))
      .join('')
    const relative = (value: string): number => {
      const channels = [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255)
        .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0)
    }

    /** The dark-scheme colour a Facet alias ends up painting. */
    function darkValue(alias: string): string {
      const target = new RegExp(`${alias}:\\s*var\\((--mantine-[a-z0-9-]+)\\)`, 'u').exec(tokens)?.[1] ?? ''
      if (target === '--mantine-color-selected-surface') {
        const index = Number(/dark:\s*\{[^}]*selected-surface': slate\[(\d)\]/u.exec(theme)?.[1] ?? '-1')
        return palette[index] ?? ''
      }
      // Mantine's own derivation, which is what made the original value too dark.
      if (target === '--mantine-primary-color-light') return darken(palette[9] ?? '', 0.5)
      if (target === '--mantine-primary-color-light-hover') return darken(palette[9] ?? '', 0.3)
      return new RegExp(`${target}:\\s*(#[0-9a-fA-F]{6})`, 'u').exec(mantineCss)?.[1] ?? ''
    }

    const panel = /--mantine-color-dark-6:\s*(#[0-9a-fA-F]{6})/u.exec(mantineCss)?.[1] ?? ''
    expect(panel, 'resolved the panel shade').toMatch(/^#[0-9a-fA-F]{6}$/u)
    for (const alias of ['--color-sidebar-active', '--color-chat-user']) {
      const value = darkValue(alias)
      expect(value, `${alias} resolves to a colour`).toMatch(/^#[0-9a-fA-F]{6}$/u)
      expect(relative(value), `${alias} (${value}) against the panel (${panel})`).toBeGreaterThan(relative(panel))
    }
  })

  it('keeps text aliases above the WCAG AA ratio on every Facet surface', () => {
    const pkg = readdirSync(join(repoRoot, 'node_modules', '.pnpm')).find((entry) => entry.startsWith('@mantine+core@'))
    const mantineCss = pkg === undefined ? '' : readFileSync(join(repoRoot, 'node_modules', '.pnpm', pkg, 'node_modules', '@mantine', 'core', 'styles.css'), 'utf8')
    const hex = new Map([...mantineCss.matchAll(/(--mantine-color-(?:dark|gray)-\d):\s*(#[0-9a-fA-F]{6})/gu)].map((m) => [m[1] ?? '', m[2] ?? '']))
    // Dark scheme: `body` is dark-7, `default` dark-6, `default-hover` dark-5; `text` is dark-0
    // and `--mantine-color-muted-text` comes from the resolver in theme.tsx.
    const surfaces = { body: hex.get('--mantine-color-dark-7'), panel: hex.get('--mantine-color-dark-6'), inset: hex.get('--mantine-color-dark-5') }
    const texts = { ink: hex.get('--mantine-color-dark-0'), muted: hex.get(`--mantine-color-dark-${/dark\[(\d)\]/u.exec(theme)?.[1] ?? '1'}`) }
    expect(Object.values({ ...surfaces, ...texts }).every((value) => value !== undefined), 'resolved every shade').toBe(true)

    const luminance = (value: string): number => {
      const channels = [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255)
        .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0)
    }
    const ratio = (a: string, b: string): number => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
      return (high + 0.05) / (low + 0.05)
    }

    const failures: string[] = []
    for (const [textName, text] of Object.entries(texts)) {
      for (const [surfaceName, surface] of Object.entries(surfaces)) {
        const value = ratio(text ?? '#000000', surface ?? '#000000')
        if (value < 4.5) failures.push(`${textName} on ${surfaceName}: ${value.toFixed(2)}:1`)
      }
    }
    expect(failures).toEqual([])
  })
})
