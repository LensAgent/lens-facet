import '@mantine/core/styles.css'
import { MantineProvider } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { useLayoutEffect, type ReactNode } from 'react'
import { usePreferences } from './local-preferences.js'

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

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-appearance', colorScheme)
  }, [colorScheme])

  return (
    <MantineProvider defaultColorScheme="dark" forceColorScheme={colorScheme}>
      {children}
    </MantineProvider>
  )
}
