import type { LensApiClient, RouteArea } from '@lens/api-client'
import { BookOpen, TerminalSquare } from 'lucide-react'
import { useState } from 'react'
import { ReferencePage } from './ReferencePage.js'
import { RouteWorkbench } from './RouteRunner.js'

const AREAS: readonly RouteArea[] = [
  'runtime', 'workspace', 'task', 'session', 'agent', 'message', 'history', 'context',
  'config', 'capability', 'call', 'result', 'artifact'
]

type ApiTab = 'reference' | 'console'

export function OperationsApi({ client }: { readonly client: LensApiClient }) {
  const [tab, setTab] = useState<ApiTab>('reference')
  const [area, setArea] = useState<RouteArea>('runtime')

  return (
    <div className="operations-panel">
      <div className="settings-subtabs">
        <button className={tab === 'reference' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'} onClick={() => setTab('reference')} type="button">
          <BookOpen size={14} /> Reference
        </button>
        <button className={tab === 'console' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'} onClick={() => setTab('console')} type="button">
          <TerminalSquare size={14} /> Console
        </button>
      </div>
      {tab === 'reference' ? <ReferencePage /> : (
        <>
          <label className="area-selector"><span>Route area</span>
            <select onChange={(event) => setArea(event.target.value as RouteArea)} value={area}>
              {AREAS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <RouteWorkbench area={area} client={client} />
        </>
      )}
    </div>
  )
}
