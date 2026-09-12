import { describe, expect, it } from 'vitest'
import { moveWorkspace, orderWorkspaces } from './workspace-order.js'

const ws = (id: string) => ({ workspace_id: id })

/**
 * The saved order is a hint, not the truth: Workspaces have no server ordinal, so the list can
 * contain ids the order has never seen (added from another browser) and the order can name ids that
 * no longer exist (deleted elsewhere). Neither may drop or duplicate a row.
 */
describe('orderWorkspaces', () => {
  it('follows the saved order', () => {
    const result = orderWorkspaces([ws('a'), ws('b'), ws('c')], ['c', 'a', 'b'])
    expect(result.map((w) => w.workspace_id)).toEqual(['c', 'a', 'b'])
  })

  it('keeps the server order when nothing is saved', () => {
    const result = orderWorkspaces([ws('a'), ws('b')], [])
    expect(result.map((w) => w.workspace_id)).toEqual(['a', 'b'])
  })

  it('puts unseen Workspaces last, in server order', () => {
    const result = orderWorkspaces([ws('a'), ws('new1'), ws('b'), ws('new2')], ['b', 'a'])
    expect(result.map((w) => w.workspace_id)).toEqual(['b', 'a', 'new1', 'new2'])
  })

  it('ignores saved ids that no longer exist', () => {
    const result = orderWorkspaces([ws('a'), ws('b')], ['deleted', 'b', 'gone', 'a'])
    expect(result.map((w) => w.workspace_id)).toEqual(['b', 'a'])
  })

  it('never drops or duplicates a row', () => {
    const input = [ws('a'), ws('b'), ws('c'), ws('d')]
    for (const order of [[], ['d'], ['d', 'a'], ['x', 'c', 'y'], ['d', 'c', 'b', 'a']]) {
      const ids = orderWorkspaces(input, order).map((w) => w.workspace_id)
      expect(new Set(ids), JSON.stringify(order)).toEqual(new Set(['a', 'b', 'c', 'd']))
      expect(ids, JSON.stringify(order)).toHaveLength(4)
    }
  })
})

describe('default order', () => {
  it('is the server order until the reader changes it', () => {
    // The Server returns `is_default DESC, name, id`. With the row now labelled by folder rather
    // than by Workspace name, that order is no longer self-evident -- the default Workspace is
    // named "Default" but shows its folder -- so an empty saved order must still be a faithful
    // pass-through rather than a re-sort of its own.
    const server = [ws('default-ws'), ws('alpha'), ws('beta')]
    expect(orderWorkspaces(server, []).map((w) => w.workspace_id)).toEqual(['default-ws', 'alpha', 'beta'])
  })
})

describe('moveWorkspace', () => {
  it('moves one position in each direction', () => {
    expect(moveWorkspace(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveWorkspace(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
  })

  it('refuses to move past either end', () => {
    expect(moveWorkspace(['a', 'b'], 'a', -1)).toEqual(['a', 'b'])
    expect(moveWorkspace(['a', 'b'], 'b', 1)).toEqual(['a', 'b'])
  })

  it('ignores an id that is not in the list', () => {
    expect(moveWorkspace(['a', 'b'], 'missing', 1)).toEqual(['a', 'b'])
  })
})
