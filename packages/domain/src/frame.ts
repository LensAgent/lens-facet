export function scheduleFrame(callback: FrameRequestCallback): number {
  if (typeof globalThis.requestAnimationFrame === 'function') return globalThis.requestAnimationFrame(callback)
  return Number(globalThis.setTimeout(() => callback(performance.now()), 16))
}

export function cancelFrame(frame: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(frame)
  else globalThis.clearTimeout(frame)
}
