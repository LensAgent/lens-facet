import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * The Task page is what a reader sees after picking a Task but before picking a Session. It said
 * "No Session is selected." and offered one button, which named the reader's position and gave them
 * nothing to do from it.
 *
 * Source-level guards rather than rendered-DOM assertions: this package still has no render harness
 * (React Testing Library is 待建立 in frontend-tech-stack.md), and both invariants below are the kind
 * a later edit reverts without noticing, because reverting them still compiles and still renders.
 */
const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'App.tsx'), 'utf8')

describe('task page', () => {
  it('lists the Task\u2019s Sessions', () => {
    // The page holds the Task id and nothing else, so the only way out of it used to be the rail.
    expect(app, 'fetches the Sessions of this Task').toContain('useTaskSessions(')
    expect(app, 'each row opens its Session').toContain('onSelectSession(session.session_id)')
  })

  it('does not fetch Sessions it will not render', () => {
    // The page is one branch of a component that also renders an open Session, where the rail
    // already lists the set. Passing the Task id unconditionally would page Sessions for every open
    // Session in the workbench.
    expect(app).toContain('useTaskSessions(client, sessionId === null ? taskId : null)')
  })

  it('browses the Workspace the Task runs in', () => {
    // "Project files" called `onOpenProject()` with no argument, which fell through to the
    // Workspace the Project row happened to have active -- a different folder from the Task's
    // whenever the Task was started somewhere other than the default, which is exactly the case the
    // rail marks with a branch icon. The Workspace ids arrive on the Task, so this costs no request.
    expect(app, 'no unscoped open').not.toMatch(/onOpenProject\(\)/u)
    expect(app, 'resolved from the Task payload').toContain('task.workspace_ids.includes(')
    expect(app, 'opens that Workspace').toContain('onOpenProject(taskWorkspace?.workspace_id)')
  })
})
