import '@mantine/core/styles.css'
import { createTheme, MantineProvider, type CSSVariablesResolver } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import type { ReactNode } from 'react'
import { usePreferences } from './local-preferences.js'

/**
 * The single theme definition point for Facet — see
 * docs/architecture/ui-component-system-decision.md item 2.
 *
 * Everything visual is declared here so that Facet CSS never needs a parallel token
 * set. Mantine redefines its own CSS variables per `[data-mantine-color-scheme]`, so
 * light and dark come from this one layer and no appearance-branched colour rules are
 * needed anywhere else.
 *
 * Density is deliberately tighter than Mantine's defaults: this is a runtime
 * workbench where an operator reads state, not a marketing page. Controls default to
 * the small end of the scale and the spacing/type ramps are pulled in to match.
 *
 * Green is reserved for product identity and healthy state (`design.md`), so it is
 * registered as `signal` and is *not* the primary colour — a primary green would make
 * every button read as a health indicator. Primary is a restrained cool neutral.
 */
const theme = createTheme({
  primaryColor: 'slate',
  primaryShade: { light: 7, dark: 5 },
  colors: {
    // Cool neutral primary: present enough to read as the action colour, quiet enough
    // not to compete with status colour for meaning.
    slate: [
      '#eef1f6', '#dde3ec', '#b8c4d6', '#91a3c0', '#7186ad',
      '#5d739f', '#526a9a', '#425887', '#394e79', '#2d426b'
    ],
    // Product identity and healthy state only.
    signal: [
      '#e6f5ed', '#d2e9dd', '#a6d2bb', '#76bb96', '#4fa777',
      '#369b64', '#26955b', '#18824c', '#0d7442', '#006435'
    ]
  },
  defaultRadius: 'sm',
  radius: { xs: '2px', sm: '4px', md: '6px', lg: '8px', xl: '12px' },
  scale: 1,
  fontSizes: { xs: '0.75rem', sm: '0.8125rem', md: '0.875rem', lg: '1rem', xl: '1.125rem' },
  lineHeights: { xs: '1.3', sm: '1.35', md: '1.45', lg: '1.5', xl: '1.55' },
  spacing: { xs: '0.5rem', sm: '0.625rem', md: '0.875rem', lg: '1.25rem', xl: '1.75rem' },
  fontFamily: '"Segoe UI", "Noto Sans", system-ui, sans-serif',
  fontFamilyMonospace: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
  headings: {
    fontFamily: '"Arial Narrow", "Roboto Condensed", "Segoe UI", sans-serif',
    fontWeight: '600',
    sizes: {
      h1: { fontSize: '1.375rem', lineHeight: '1.3' },
      h2: { fontSize: '1.125rem', lineHeight: '1.35' },
      h3: { fontSize: '1rem', lineHeight: '1.4' },
      h4: { fontSize: '0.9375rem', lineHeight: '1.4' },
      h5: { fontSize: '0.875rem', lineHeight: '1.4' },
      h6: { fontSize: '0.8125rem', lineHeight: '1.4' }
    }
  },
  // Panels are separated by rules, not by elevation. Shadows are for true overlays
  // only, which is why the small end of the ramp is flat.
  shadows: {
    xs: 'none',
    sm: 'none',
    md: '0 4px 12px rgba(0, 0, 0, 0.28)',
    lg: '0 8px 24px rgba(0, 0, 0, 0.34)',
    xl: '0 16px 40px rgba(0, 0, 0, 0.4)'
  },
  // Motion is cut by default; only pending feedback animates.
  respectReducedMotion: true,
  cursorType: 'pointer',
  focusRing: 'auto',
  components: {
    Button: { defaultProps: { size: 'xs' } },
    ActionIcon: { defaultProps: { size: 'md', variant: 'subtle' } },
    TextInput: { defaultProps: { size: 'xs' } },
    Textarea: { defaultProps: { size: 'xs' } },
    NumberInput: { defaultProps: { size: 'xs' } },
    PasswordInput: { defaultProps: { size: 'xs' } },
    Select: { defaultProps: { size: 'xs' } },
    MultiSelect: { defaultProps: { size: 'xs' } },
    Switch: { defaultProps: { size: 'sm' } },
    Checkbox: { defaultProps: { size: 'xs' } },
    Badge: { defaultProps: { size: 'sm', variant: 'light' } },
    Code: { defaultProps: { color: 'transparent' } },
    Table: { defaultProps: { verticalSpacing: 'xs', horizontalSpacing: 'sm', fontSize: 'xs' } },
    Tabs: { defaultProps: { variant: 'default' } },
    Alert: { defaultProps: { radius: 'sm' } },
    Modal: { defaultProps: { radius: 'sm', centered: true, overlayProps: { backgroundOpacity: 0.6, blur: 2 } } },
    Tooltip: { defaultProps: { withArrow: true, openDelay: 250, fz: 'xs' } },
    Paper: { defaultProps: { withBorder: true, radius: 'sm' } },
    Loader: { defaultProps: { size: 'xs' } }
  }
})

/**
 * Secondary text needs a colour that is muted but still readable, and Mantine has no such
 * variable: `--mantine-color-dimmed` is `dark-2`, which reaches only 3.53:1 against a
 * `--mantine-color-default` panel and so fails WCAG AA for the `xs` sizes Facet uses it at.
 * Raising `dimmed` itself is not an option, because it is also the strong-rule border colour and
 * the colour Mantine's own components use.
 *
 * `--mantine-color-selected-surface` exists for a related reason. Mantine derives a dark-scheme
 * `*-light` as `darken(shade 9, 0.5)`, and this theme's primary shade 9 is already dark, so the
 * result was darker than the panel it sits on -- a selected row that receded instead of standing
 * out. Overriding `--mantine-primary-color-light` itself would restyle every `variant="light"`
 * component, so selection gets its own variable.
 *
 * This is the single point allowed to branch on appearance, which is why the per-scheme values
 * live here rather than in tokens.css. `tokens.css` aliases `--color-ink-muted` and
 * `--color-sidebar-active` to these.
 */
const cssVariablesResolver: CSSVariablesResolver = (current) => {
  // `slate` is declared in this file's `createTheme` call, so it is always present; the index
  // signature on MantineTheme.colors cannot express that.
  const slate = current.colors.slate ?? current.colors.blue
  return {
  variables: {},
  light: {
    '--mantine-color-muted-text': current.colors.gray[7],
    '--mantine-color-selected-surface': slate[1]
  },
  dark: {
    '--mantine-color-muted-text': current.colors.dark[1],
    '--mantine-color-selected-surface': slate[8]
  }
  }
}

export function FacetThemeProvider({ children }: { readonly children: ReactNode }) {
  const preferences = usePreferences()
  const systemLight = useMediaQuery(
    '(prefers-color-scheme: light)',
    undefined,
    { getInitialValueInEffect: false }
  )
  const colorScheme = preferences.appearance === 'system'
    ? (systemLight ? 'light' : 'dark')
    : preferences.appearance

  // No `data-appearance` attribute is set: Mantine's own
  // `[data-mantine-color-scheme]` is the only appearance hook, and Facet CSS resolves
  // colour through `--mantine-*`. A second attribute would invite a second theme.
  return (
    <MantineProvider
      defaultColorScheme="dark"
      forceColorScheme={colorScheme}
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
    >
      {children}
    </MantineProvider>
  )
}
