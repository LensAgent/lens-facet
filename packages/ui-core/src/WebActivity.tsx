import type { WebActivity } from '@lens/contracts-types'

export function WebActivityView({ activity }: { readonly activity: WebActivity | undefined }) {
  if (activity === undefined || activity.sources.length === 0 && activity.searches.length === 0) return null
  return <aside className="settings-note" aria-label="Web activity">
    {activity.searches.length > 0 && <ul>{activity.searches.map(search => <li key={search.call_id}>
      Native web search · {search.status}{search.query === null ? '' : ` · ${search.query}`}
    </li>)}</ul>}
    {activity.sources.length > 0 && <div><strong>Sources</strong><ul>{activity.sources.filter(source => safeSource(source.url)).map(source =>
      <li key={source.source_id}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title || source.url}</a></li>
    )}</ul></div>}
  </aside>
}

function safeSource(value: string): boolean {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && url.username === '' && url.password === '' }
  catch { return false }
}
