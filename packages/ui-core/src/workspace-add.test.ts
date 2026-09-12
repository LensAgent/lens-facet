import { describe, expect, it } from 'vitest'
import { folderAddition, type WorkspaceLike } from './workspace-add.js'

const ws = (name: string, isDefault: boolean, ...paths: string[]): WorkspaceLike =>
  ({ workspace_id: `workspace_${name}`, name, is_default: isDefault, paths, revision: 3 })

/**
 * An Agent is bound to one Workspace and its file tools see only that Workspace's paths. A folder
 * placed in a Workspace of its own is therefore invisible to every Agent not bound to it, which is
 * how a Skill in one Workspace ended up unable to read data in another. Extending the default
 * Workspace keeps one working set that every Agent in the Project can see.
 */
describe('folderAddition', () => {
  it('appends the folder to the default Workspace', () => {
    const existing = [ws('Default', true, '/repo/data'), ws('other', false, '/repo/other')]
    const result = folderAddition('/repo/skills', existing)
    expect(result).toEqual({
      kind: 'extend',
      workspace: existing[0],
      paths: ['/repo/data', '/repo/skills'],
      folder: 'skills'
    })
  })

  it('appends last so the primary path never moves', () => {
    // The first path is what relative paths resolve against; reordering it would silently
    // repoint every instruction that uses one.
    const existing = [ws('Default', true, '/repo/data', '/repo/second')]
    const result = folderAddition('/repo/third', existing)
    expect(result.kind === 'extend' && result.paths[0]).toBe('/repo/data')
    expect(result.kind === 'extend' && result.paths.at(-1)).toBe('/repo/third')
  })

  it('reports a folder that is already present, in any Workspace', () => {
    const existing = [ws('Default', true, '/repo/data'), ws('other', false, '/repo/skills')]
    expect(folderAddition('/repo/skills', existing)).toEqual({ kind: 'duplicate', name: 'other' })
    expect(folderAddition('/repo/data', existing)).toEqual({ kind: 'duplicate', name: 'Default' })
  })

  it('reports when there is no default Workspace to extend', () => {
    expect(folderAddition('/repo/x', [ws('only', false, '/repo/y')])).toEqual({ kind: 'no-default' })
  })
})
