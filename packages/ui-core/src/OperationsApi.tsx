import { UiSelect } from './controls.js'
import type { LensApiClient, RouteArea } from '@lens/api-client'
import { Tabs } from '@mantine/core'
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
      <Tabs onChange={(value) => value !== null && setTab(value as ApiTab)} value={tab}>
        <Tabs.List>
          <Tabs.Tab leftSection={<BookOpen size={14} />} value="reference">Reference</Tabs.Tab>
          <Tabs.Tab leftSection={<TerminalSquare size={14} />} value="console">Console</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === 'reference' ? <ReferencePage /> : (
        <>
          <label className="area-selector"><span>Route area</span>
            <UiSelect onChange={(event) => setArea(event.target.value as RouteArea)} value={area}>
              {AREAS.map((item) => <option key={item} value={item}>{item}</option>)}
            </UiSelect>
          </label>
          <RouteWorkbench area={area} client={client} />
        </>
      )}
    </div>
  )
}
