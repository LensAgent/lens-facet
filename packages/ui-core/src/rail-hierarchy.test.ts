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

  it('does not derive a Workspace per Task', () => {
    // Bucketing Tasks by Workspace required a Task -> Session -> Root Agent chain, one query per
    // Task plus one per first Session, none of which resolve for a non-active Project.
    //
    // This used to ban `useQueries` outright. That banned a hook rather than the fault: a fan-out
    // over Projects is bounded by the Project count and is what the rail already issued when each
    // Project row owned its Task query, whereas a fan-out over Tasks grows without limit. The
    // assertions below name that distinction instead.
    expect(tree).not.toContain('useTaskWorkspaceMap')

    // The per-Task Workspace marker must read the Task payload, never a request.
    expect(tree).toContain('task.workspace_ids')

    const fanOuts = [...tree.matchAll(/useQueries\(\{([\s\S]*?)\n {2}\}\)/gu)].map((match) => match[1] ?? '')
    for (const fanOut of fanOuts) {
      expect(fanOut, 'fans out over Projects').toContain('projects.map(')
      for (const perTask of ['tasks.map(', 'matchingTasks', 'task_id:']) {
        expect(fanOut, `fans out per Task via ${perTask}`).not.toContain(perTask)
      }
    }
  })
})
