import { NativeSelect, SegmentedControl } from '@mantine/core'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useMessages } from './messages.js'
import {
  setPreferences,
  usePreferences,
  type Appearance,
  type EnterBehavior
} from './local-preferences.js'

const LANGUAGE_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'zh-CN', label: '简体中文（部分界面）' }
]

/**
 * General tab (Phase 4). All controls here are local browser preferences. The
 * language and appearance apply immediately; backend policy remains server-owned.
 *
 * "Default permission" moved out of this tab (2026-08-21) to sit next to the
 * "Open Project" link in `SessionComposer.tsx` — see that file's doc comment.
 */
export function SettingsGeneral() {
  const preferences = usePreferences()
  const t = useMessages()

  return (
    <div className="settings-section">
      <div className="settings-row">
        <div className="settings-row__label">
          <strong>{t.language}</strong>
        </div>
        <NativeSelect
          aria-label={t.language}
          data={LANGUAGE_OPTIONS}
          value={preferences.language}
          onChange={(event) => setPreferences({ language: event.target.value })}
        />
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>{t.appearance}</strong>
        </div>
        <SegmentedControl
          data={[
            { value: 'light', label: <span><Sun size={16} /> {t.light}</span> },
            { value: 'dark', label: <span><Moon size={16} /> {t.dark}</span> },
            { value: 'system', label: <span><Monitor size={16} /> {t.system}</span> }
          ]}
          fullWidth
          onChange={(value) => setPreferences({ appearance: value as Appearance })}
          value={preferences.appearance}
        />
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>{t.enterBehavior}</strong>
        </div>
        <NativeSelect
          aria-label={t.enterBehavior}
          data={[{ value: 'send', label: t.enterSend }, { value: 'newline', label: t.enterNewline }]}
          value={preferences.enterBehavior}
          onChange={(event) => setPreferences({ enterBehavior: event.target.value as EnterBehavior })}
        />
      </div>
    </div>
  )
}
