import { UnstyledButton } from '@mantine/core'
import { Children, useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

export type ResizeDirection = 'horizontal' | 'vertical'

interface ResizableSizeOptions {
  readonly direction: ResizeDirection
  readonly initialSize: number
  readonly minSize: number
  readonly maxSize: number
  readonly storageKey: string
}

export interface ResizableSizeController {
  readonly size: number
  readonly minSize: number
  readonly maxSize: number
  readonly onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void
  readonly onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void
  readonly onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void
  readonly onPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => void
  readonly onLostPointerCapture: (event: ReactPointerEvent<HTMLButtonElement>) => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void
  readonly onDoubleClick: () => void
}

interface ResizeHandleProps extends ResizableSizeController {
  readonly direction: ResizeDirection
  readonly className?: string
  readonly label?: string
}

export function useResizableSize({
  direction,
  initialSize,
  minSize,
  maxSize,
  storageKey
}: ResizableSizeOptions): ResizableSizeController {
  const bounds = { min: Math.min(minSize, maxSize), max: Math.max(minSize, maxSize) }
  const [size, setSize] = useState(() => readStoredSize(storageKey, initialSize, bounds.min, bounds.max))
  const sizeRef = useRef(size)
  const dragRef = useRef<{ readonly pointerId: number; readonly startPoint: number; readonly startSize: number; readonly captureTarget: HTMLButtonElement } | null>(null)

  const clampSize = useCallback((value: number): number => Math.round(Math.min(bounds.max, Math.max(bounds.min, value))), [bounds.max, bounds.min])
  const updateSize = useCallback((value: number, persist: boolean): void => {
    const next = clampSize(value)
    sizeRef.current = next
    setSize(next)
    if (persist) writeStoredSize(storageKey, next)
  }, [clampSize, storageKey])

  const finishDrag = useCallback((pointerId: number): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== pointerId) return
    dragRef.current = null
    if (drag.captureTarget.hasPointerCapture(pointerId)) drag.captureTarget.releasePointerCapture(pointerId)
    writeStoredSize(storageKey, sizeRef.current)
    document.body.classList.remove('is-resizing-panel')
    document.body.classList.remove(`is-resizing-panel-${direction}`)
  }, [direction, storageKey])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return
    dragRef.current = {
      pointerId: event.pointerId,
      startPoint: direction === 'horizontal' ? event.clientX : event.clientY,
      startSize: sizeRef.current,
      captureTarget: event.currentTarget
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // The document listeners below still support environments without pointer capture.
    }
    document.body.classList.add('is-resizing-panel')
    document.body.classList.add(`is-resizing-panel-${direction}`)
  }, [direction])

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    const point = direction === 'horizontal' ? event.clientX : event.clientY
    updateSize(drag.startSize + point - drag.startPoint, false)
  }, [direction, updateSize])

  const finishPointer = useCallback((event: ReactPointerEvent<HTMLButtonElement>): void => {
    finishDrag(event.pointerId)
  }, [finishDrag])

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    const decrease = direction === 'horizontal' ? event.key === 'ArrowLeft' : event.key === 'ArrowUp'
    const increase = direction === 'horizontal' ? event.key === 'ArrowRight' : event.key === 'ArrowDown'
    if (event.key === 'Home') {
      event.preventDefault()
      updateSize(bounds.min, true)
    } else if (event.key === 'End') {
      event.preventDefault()
      updateSize(bounds.max, true)
    } else if (decrease || increase) {
      event.preventDefault()
      updateSize(sizeRef.current + (increase ? 8 : -8), true)
    }
  }, [bounds.max, bounds.min, direction, updateSize])

  const onDoubleClick = useCallback((): void => updateSize(initialSize, true), [initialSize, updateSize])

  useEffect(() => {
    const onDocumentPointerMove = (event: PointerEvent): void => {
      const drag = dragRef.current
      if (drag === null || drag.pointerId !== event.pointerId) return
      const point = direction === 'horizontal' ? event.clientX : event.clientY
      updateSize(drag.startSize + point - drag.startPoint, false)
    }
    const onDocumentPointerEnd = (event: PointerEvent): void => finishDrag(event.pointerId)
    window.addEventListener('pointermove', onDocumentPointerMove)
    window.addEventListener('pointerup', onDocumentPointerEnd)
    window.addEventListener('pointercancel', onDocumentPointerEnd)
    return () => {
      window.removeEventListener('pointermove', onDocumentPointerMove)
      window.removeEventListener('pointerup', onDocumentPointerEnd)
      window.removeEventListener('pointercancel', onDocumentPointerEnd)
      if (dragRef.current !== null) finishDrag(dragRef.current.pointerId)
      document.body.classList.remove('is-resizing-panel')
      document.body.classList.remove('is-resizing-panel-horizontal', 'is-resizing-panel-vertical')
    }
  }, [direction, finishDrag, updateSize])

  return {
    size,
    minSize: bounds.min,
    maxSize: bounds.max,
    onPointerDown,
    onPointerMove,
    onPointerUp: finishPointer,
    onPointerCancel: finishPointer,
    onLostPointerCapture: finishPointer,
    onKeyDown,
    onDoubleClick
  }
}

export function ResizeHandle({ direction, className, label = 'Resize panel', ...controller }: ResizeHandleProps) {
  const classes = ['resizable-split__handle', `resizable-split__handle--${direction}`, className].filter(Boolean).join(' ')
  return (
    <UnstyledButton
      aria-label={label}
      aria-orientation={direction}
      aria-valuemax={controller.maxSize}
      aria-valuemin={controller.minSize}
      aria-valuenow={controller.size}
      className={classes}
      onDoubleClick={controller.onDoubleClick}
      onKeyDown={controller.onKeyDown}
      onLostPointerCapture={controller.onLostPointerCapture}
      onPointerCancel={controller.onPointerCancel}
      onPointerDown={controller.onPointerDown}
      onPointerMove={controller.onPointerMove}
      onPointerUp={controller.onPointerUp}
      role="separator"
      title={label}
      type="button"
    >
      <span aria-hidden="true" className="resizable-split__handle-line" />
    </UnstyledButton>
  )
}

export function ResizableSplit({
  children,
  className,
  direction = 'horizontal',
  initialSize,
  minSize,
  maxSize,
  storageKey
}: {
  readonly children: ReactNode
  readonly className?: string
  readonly direction?: ResizeDirection
  readonly initialSize: number
  readonly minSize: number
  readonly maxSize: number
  readonly storageKey: string
}) {
  const controller = useResizableSize({ direction, initialSize, minSize, maxSize, storageKey })
  const panes = Children.toArray(children)
  if (panes.length !== 2) return <>{children}</>
  const classes = ['resizable-split', `resizable-split--${direction}`, className].filter(Boolean).join(' ')
  const style = {
    '--resizable-first-size': `${controller.size}px`,
    '--resizable-min-size': `${controller.minSize}px`
  } as CSSProperties

  return (
    <div className={classes} style={style}>
      {panes[0]}
      <ResizeHandle direction={direction} {...controller} />
      {panes[1]}
    </div>
  )
}

function readStoredSize(storageKey: string, fallback: number, minSize: number, maxSize: number): number {
  if (typeof window === 'undefined') return clamp(fallback, minSize, maxSize)
  try {
    const raw = window.localStorage.getItem(`lens-facet.resize.${storageKey}`)
    if (raw === null) return clamp(fallback, minSize, maxSize)
    const stored = Number(raw)
    return Number.isFinite(stored) ? clamp(stored, minSize, maxSize) : clamp(fallback, minSize, maxSize)
  } catch {
    return clamp(fallback, minSize, maxSize)
  }
}

function writeStoredSize(storageKey: string, size: number): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`lens-facet.resize.${storageKey}`, String(size))
  } catch {
    // Layout persistence is optional when storage is unavailable.
  }
}

function clamp(value: number, minSize: number, maxSize: number): number {
  return Math.round(Math.min(maxSize, Math.max(minSize, value)))
}
