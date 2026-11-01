import type { ConfigOptionModel } from '@lens/contracts-types'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ConfigWarnings, ModelBudgetFacts } from './config-diagnostics.js'

describe('configuration diagnostics', () => {
  it('shows server thresholds and their distinct boundary conditions', () => {
    const option = {
      automatic_compaction_threshold_tokens: 121600,
      input_limit_tokens: 122880,
      compaction_threshold_source: 'provider',
      input_limit_estimate: 'safe',
      token_estimate_version: 2
    } as ConfigOptionModel
    const html = renderToStaticMarkup(<ModelBudgetFacts option={option} />)
    expect(html).toContain((121600).toLocaleString())
    expect(html).toContain((122880).toLocaleString())
    expect(html).toContain('expected estimate reaches')
    expect(html).toContain('safe estimate exceeds')
    expect(html).toContain('Estimator version: 2')
    expect(html).toContain('exceeds this input limit')
    expect(html).toContain('Source: provider')
  })

  it('does not invent a threshold from an old Core model window', () => {
    const html = renderToStaticMarkup(<ModelBudgetFacts option={{ context_window_tokens: 128000 } as ConfigOptionModel} />)
    expect(html.match(/Not provided by Core/gu)).toHaveLength(3)
    expect(html).not.toContain('117,760')
    expect(html).not.toContain('Active Lens cache settings')
    expect(html).toContain('has not reported its active cache settings')
  })

  it('only describes cache settings as active when Core reports the mode and a null reason', () => {
    for (const option of [undefined, { cache_disabled_reason: null }, { effective_cache_mode: 'implicit' }]) {
      const html = renderToStaticMarkup(<ModelBudgetFacts option={option as ConfigOptionModel | undefined} />)
      expect(html).not.toContain('Active Lens cache settings')
      expect(html).toContain('has not reported its active cache settings')
    }
    const html = renderToStaticMarkup(<ModelBudgetFacts option={{ effective_cache_mode: 'implicit', cache_disabled_reason: null } as ConfigOptionModel} />)
    expect(html).toContain('Active Lens cache settings')
  })

  it('shows the effective cache mode and explains that off does not rule out automatic caching', () => {
    const html = renderToStaticMarkup(<ModelBudgetFacts option={{ effective_cache_mode: 'off', cache_disabled_reason: 'profile_disabled' } as ConfigOptionModel} />)
    expect(html).toContain('Disabled by the harness profile.')
    expect(html).toContain('Provider-managed automatic caching may still apply.')
  })

  it('renders nonblocking configuration warnings and tolerates older responses', () => {
    expect(renderToStaticMarkup(<ConfigWarnings document={{}} />)).toBe('')
    const html = renderToStaticMarkup(<ConfigWarnings document={{ validation_warnings: [{
      path: '/contextProjection', code: 'CONFIG_NOT_IMPLEMENTED', message: 'Accepted but not applied.'
    }] }} />)
    expect(html).toContain('role="status"')
    expect(html).toContain('CONFIG_NOT_IMPLEMENTED')
    expect(html).toContain('/contextProjection')
    expect(html).toContain('Accepted but not applied.')
  })
})
