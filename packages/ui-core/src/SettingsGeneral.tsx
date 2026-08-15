import { Monitor, Moon, Sun } from 'lucide-react'
import {
  setPreferences,
  usePreferences,
  type Appearance,
  type DefaultPermission,
  type EnterBehavior
} from './local-preferences.js'

const PERMISSION_OPTIONS: ReadonlyArray<{ readonly value: DefaultPermission; readonly label: string }> = [
  { value: 'read_only', label: 'Read only' },
  { value: 'workspace_write', label: 'Workspace write' },
  { value: 'external', label: 'External' },
  { value: 'ask', label: 'Ask' },
  { value: 'auto_approve', label: 'Auto approve' }
]

const ENTER_OPTIONS: ReadonlyArray<{ readonly value: EnterBehavior; readonly label: string }> = [
  { value: 'send', label: 'Enter sends · Shift+Enter for newline' },
  { value: 'newline', label: 'Enter inserts a newline · Cmd/Ctrl+Enter sends' }
]

const LANGUAGE_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: 'en', label: 'English' }
]

/**
 * General tab (Phase 4). All controls here are local browser preferences — see
 * `packages/ui-core/src/local-preferences.ts` for exactly which ones have a real
 * effect (Appearance, Enter key behavior) versus which are stored for later
 * (Default permission, Language) because their backing feature is out of scope for
 * v1 (Mode/policy_preset selection, and any real localization system).
 */
export function SettingsGeneral() {
  const preferences = usePreferences()

  return (
    <div className="settings-section">
      <p className="settings-intro">
        These are local browser preferences. None of them are sent to the backend Config API.
      </p>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Default permission</strong>
          <p>
            Intended default policy for new sessions. Not yet applied: session Mode / policy
            preset selection is out of scope for this build.
          </p>
        </div>
        <select
          value={preferences.defaultPermission}
          onChange={(event) => setPreferences({ defaultPermission: event.target.value as DefaultPermission })}
        >
          {PERMISSION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Language</strong>
          <p>UI text is English-only in this build. Stored here for future localization.</p>
        </div>
        <select
          value={preferences.language}
          onChange={(event) => setPreferences({ language: event.target.value })}
        >
          {LANGUAGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Appearance</strong>
          <p>&quot;System&quot; follows the OS light/dark preference and updates live.</p>
        </div>
        <div className="settings-appearance-grid">
          <AppearanceOption value="light" current={preferences.appearance} icon={Sun} label="Light" />
          <AppearanceOption value="dark" current={preferences.appearance} icon={Moon} label="Dark" />
          <AppearanceOption value="system" current={preferences.appearance} icon={Monitor} label="System" />
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <strong>Enter key behavior</strong>
          <p>
            There is no backend &quot;interrupt current Run&quot; Route — <code>AG-02</code>
            always enqueues a PendingMessage while an Agent is busy. This only controls which key
            submits the composer.
          </p>
        </div>
        <select
          value={preferences.enterBehavior}
          onChange={(event) => setPreferences({ enterBehavior: event.target.value as EnterBehavior })}
        >
          {ENTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
    </div>
  )
}

function AppearanceOption({
  value,
  current,
  icon: Icon,
  label
}: {
  readonly value: Appearance
  readonly current: Appearance
  readonly icon: typeof Sun
  readonly label: string
}) {
  return (
    <button
      type="button"
      className={value === current ? 'settings-appearance-option is-active' : 'settings-appearance-option'}
      onClick={() => setPreferences({ appearance: value })}
    >
      <Icon size={18} />
      <span>{label}</span>
    </button>
  )
}
