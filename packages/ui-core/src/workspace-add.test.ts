import { describe, expect, it } from 'vitest'
import { workspaceAddition } from './workspace-add.js'

const ws = (name: string, ...paths: string[]) => ({ name, paths })

/**
 * A Workspace name is unique per Project. Sending a name that already exists produced a SQLite
 * constraint violation, which surfaced as INTERNAL_ERROR 500 marked retryable -- a request the
 * caller was told to repeat, which could never succeed.
 */
describe('workspaceAddition', () => {
  it('names a new Workspace after its folder', () => {
    expect(workspaceAddition('/repo/macos-skill', [])).toEqual({ kind: 'create', name: 'macos-skill' })
  })

  it('recognises a folder that is already a Workspace', () => {
    const existing = [ws('macos-skill', '/repo/macos-skill')]
    expect(workspaceAddition('/repo/macos-skill', existing)).toEqual({ kind: 'duplicate', name: 'macos-skill' })
  })

  it('suffixes a distinct folder that shares a basename', () => {
    // `/a/build` and `/b/build` are different Workspaces whose folder names collide.
    const existing = [ws('build', '/a/build')]
    expect(workspaceAddition('/b/build', existing)).toEqual({ kind: 'create', name: 'build (2)' })
  })

  it('keeps suffixing past an existing suffix', () => {
    const existing = [ws('build', '/a/build'), ws('build (2)', '/b/build')]
    expect(workspaceAddition('/c/build', existing)).toEqual({ kind: 'create', name: 'build (3)' })
  })

  it('matches a duplicate on any of a Workspace\'s paths', () => {
    const existing = [ws('multi', '/first', '/second')]
    expect(workspaceAddition('/second', existing)).toEqual({ kind: 'duplicate', name: 'multi' })
  })
})
