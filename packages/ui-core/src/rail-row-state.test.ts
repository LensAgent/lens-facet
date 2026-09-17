import { describe, expect, it } from 'vitest'
import { railRowState } from './TaskTree.js'

/**
 * The rail draws two different things: the one row the reader is on, and the rows on the path down to
 * it. It used to fill all of them with the same colour, so an open Project, its open Task and the open
 * Session rendered as one solid block and none of them said which was current.
 *
 * A row is current only when nothing deeper is selected, which makes this a function of the level
 * below. Getting that backwards is invisible in a screenshot of a leaf selection -- it only shows when
 * a Task is opened with no Session, the case where two rows would both claim to be current.
 */
describe('rail row state', () => {
  it('marks the deepest selected row as current', () => {
    expect(railRowState(true, null)).toBe('current')
  })

  it('marks an ancestor of the selection as path, not current', () => {
    expect(railRowState(true, 'session_1')).toBe('path')
  })

  it('leaves a row off the selection alone', () => {
    expect(railRowState(false, null)).toBe('none')
    expect(railRowState(false, 'session_1')).toBe('none')
  })

  it('never reports two rows current for one selection', () => {
    // Project selected, Task selected, Session selected: exactly one row is current at each depth.
    const project = railRowState(true, 'task_1')
    const task = railRowState(true, 'session_1')
    const session = railRowState(true, null)
    expect([project, task, session].filter((state) => state === 'current')).toHaveLength(1)

    // Project and Task selected, no Session: the Task is current and the Project steps back.
    expect(railRowState(true, 'task_1')).toBe('path')
    expect(railRowState(true, null)).toBe('current')
  })
})
