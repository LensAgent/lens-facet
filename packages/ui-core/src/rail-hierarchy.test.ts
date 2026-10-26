import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Guards the rail depth required by session-hierarchy-requirements.md: the left
 * navigation shows Project, Task and Session, and the active Workspace is a
 * Project-owned execution-environment selector rather than a fourth level.
 *
 * This is a source-level guard rather than a rendered-DOM assertion because React
 * Testing Library is still listed as 待建立 in frontend-tech-stack.md. It is here because
 * the violation it checks for was introduced by a commit ("nest tasks under
 * workspaces"), so the invariant needs something that fails on re-introduction rather
 * than a line in a document.
 */
const tree = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'TaskTree.tsx'), 'utf8')

describe('rail hierarchy', () => {
  it('renders Task and Session levels', () => {
    expect(tree).toContain('TaskTreeTask')
    expect(tree).toContain('SessionTreeNode')
  })

  it('does not nest Tasks under a Workspace level', () => {
    // These were the containers of the fourth level.
    for (const dead of ['task-tree__workspace-list', 'task-tree__workspace-row', 'task-tree__workspace-tasks']) {
      expect(tree, dead).not.toContain(dead)
    }
  })

  it('presents the Workspace as a selector', () => {
    expect(tree).toContain('task-tree__workspace-select')
  })

  it('lets a deliberate collapse of the active Project stand', () => {
    // The auto-expand effect used to list `expandedProjects` among its dependencies, so collapsing
    // the active Project changed that set, re-ran the effect, and re-added the Project: the reader's
    // own action was the trigger that undid it. An effect must not depend on the state it writes.
    const effects = [...tree.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\}, \[([^\]]*)\]\)/gu)]
    const expansion = effects.filter((match) => (match[1] ?? '').includes('setExpandedProjects'))
    expect(expansion.length, 'found the auto-expand effect').toBe(1)
    const dependencies = (expansion[0]?.[2] ?? '').split(',').map((entry) => entry.trim())
    expect(dependencies, 'must not depend on the set it writes').not.toContain('expandedProjects')
    expect(dependencies, 'runs when the selection moves').toContain('selectedProjectId')

    // The guard that makes a repeat selection idempotent without re-reading the set it writes.
    expect(tree).toContain('autoExpandedRef')
  })

  it('guards every rename against the blur it causes', () => {
    // The Task row's rename is a copy of the Project row's. Both write with revision CAS, so both
    // need the one-submission guard: Enter commits, committing unmounts the input, the unmount fires
    // `onBlur`, and that second submit carries the revision the first one just consumed. A rename
    // site that skips `renameSubmission` reports a `REVISION_CONFLICT` it caused itself, 1ms after
    // succeeding -- see rename-submit.test.ts for the decision table.
    const sites = [...tree.matchAll(/requireRoute\('(?:PRJ-04|CORE-24)'\)/gu)]
    expect(sites.length, 'Project rename and Task rename').toBe(2)
    expect([...tree.matchAll(/renameSubmission\(\{/gu)].length, 'one guard per rename').toBe(sites.length)
    expect([...tree.matchAll(/onBlur=\{submitRename\}/gu)].length, 'blur reaches the guard').toBe(sites.length)
    // The guard is only sound if the flag survives re-renders, and only retryable if a rejected
    // attempt clears it.
    expect([...tree.matchAll(/submittedRef = useRef\(false\)/gu)].length).toBe(sites.length)
    expect([...tree.matchAll(/submittedRef\.current = false/gu)].length).toBeGreaterThanOrEqual(sites.length * 3)
  })

  it('does not derive a Workspace per Task', () => {
    // Bucketing Tasks by Workspace required a Task -> Session -> Root Agent chain, one query per
    // Task plus one per first Session, none of which resolve for a non-active Project.
    //
    // This used to ban `useQueries` outright. That banned a hook rather than the fault: a fan-out
    // over Projects is bounded by the Project count and is what the rail already issued when each
    // Project row owned its Task query, whereas a fan-out over Tasks grows without limit. The
    // assertions below name that distinction instead.
    expect(tree).not.toContain('useTaskWorkspaceMap')

    // Workspaces belong to the Project, so Tasks do not carry separate execution markers.
    expect(tree).not.toContain('task.workspace_ids')

    const fanOuts = [...tree.matchAll(/useQueries\(\{([\s\S]*?)\n {2}\}\)/gu)].map((match) => match[1] ?? '')
    for (const fanOut of fanOuts) {
      expect(fanOut, 'fans out over Projects').toContain('projects.map(')
      for (const perTask of ['tasks.map(', 'matchingTasks', 'task_id:']) {
        expect(fanOut, `fans out per Task via ${perTask}`).not.toContain(perTask)
      }
    }
  })
})
