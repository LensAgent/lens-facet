import { describe, expect, it } from 'vitest'
import { dedupeName, deriveFolderName } from './folder-naming.js'

/**
 * A path comes from the Executor host's OS, not the browser's, so both separators must work
 * regardless of where the UI runs. The name is used twice: to label a Workspace row, where the path
 * itself moves to a hover, and to name a Project created from a chosen folder.
 */
describe('deriveFolderName', () => {
  it('takes the last segment of a POSIX path', () => {
    expect(deriveFolderName('/Users/gharunner/Documents/repo/actions-runner-acceptance')).toBe('actions-runner-acceptance')
  })

  it('takes the last segment of a Windows path', () => {
    expect(deriveFolderName('C:\\Users\\Xiao Qing\\CodingProjects\\Foxel')).toBe('Foxel')
  })

  it('ignores trailing separators', () => {
    expect(deriveFolderName('/Users/gharunner/repo/')).toBe('repo')
    expect(deriveFolderName('/Users/gharunner/repo///')).toBe('repo')
    expect(deriveFolderName('C:\\projects\\Foxel\\')).toBe('Foxel')
  })

  it('falls back to the path when a root has no last segment', () => {
    // `/` normalizes to an empty string, which would have labelled the row with nothing and named
    // a Project ''.
    expect(deriveFolderName('/')).toBe('/')
    expect(deriveFolderName('//')).toBe('//')
  })

  it('keeps a bare folder name unchanged', () => {
    expect(deriveFolderName('Foxel')).toBe('Foxel')
  })
})

describe('dedupeName', () => {
  it('leaves an unused name alone', () => {
    expect(dedupeName('repo', ['other'])).toBe('repo')
  })

  it('suffixes until the name is free', () => {
    expect(dedupeName('repo', ['repo'])).toBe('repo (2)')
    expect(dedupeName('repo', ['repo', 'repo (2)'])).toBe('repo (3)')
  })
})
