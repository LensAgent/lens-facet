import { NativeSelect, SegmentedControl } from '@mantine/core'
import { Monitor, Moon, Sun } from 'lucide-react'
import {
  setPreferences,
  usePreferences,
  type Appearance,
  type EnterBehavior
} from './local-preferences.js'

const ENTER_OPTIONS: ReadonlyArray<{ readonly value: EnterBehavior; readonly label: string }> = [
  { value: 'send', label: 'Enter sends · Shift+Enter for newline' },
  { value: 'newline', label: 'Enter inserts a newline · Cmd/Ctrl+Enter sends' }
]

const LANGUAGE_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: 'en', label: 'English' }
]

/**
 * General tab (Phase 4). All controls here are local browser preferences. The
 * language and backend policy connections are current frontend candidates whose
 * contracts are tracked in the backend collaboration requirements.
 *
 * "Default permission" moved out of this tab (2026-08-21) to sit next to the
 * "Open Workspace" link in `SessionComposer.tsx` — see that file's doc comment.
 */
export function SettingsGeneral() {
  const preferences = usePreferences()

  return (
    <div className="settings-section">
      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Language</strong>
        </div>
        <NativeSelect
          aria-label="Language"
          data={LANGUAGE_OPTIONS}
          value={preferences.language}
          onChange={(event) => setPreferences({ language: event.target.value })}
        />
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Appearance</strong>
        </div>
        <SegmentedControl
          data={[
            { value: 'light', label: <span><Sun size={16} /> Light</span> },
            { value: 'dark', label: <span><Moon size={16} /> Dark</span> },
            { value: 'system', label: <span><Monitor size={16} /> System</span> }
          ]}
          fullWidth
          onChange={(value) => setPreferences({ appearance: value as Appearance })}
          value={preferences.appearance}
        />
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Enter key behavior</strong>
        </div>
        <NativeSelect
          aria-label="Enter key behavior"
          data={ENTER_OPTIONS}
          value={preferences.enterBehavior}
          onChange={(event) => setPreferences({ enterBehavior: event.target.value as EnterBehavior })}
        />
      </div>
    </div>
  )
}
