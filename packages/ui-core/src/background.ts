import { useEffect, useSyncExternalStore } from 'react'

type BackgroundError = 'invalid' | 'size' | 'dimensions' | 'unsupported' | 'storage'
interface BackgroundState {
  readonly image: Blob | null
  readonly busy: boolean
  readonly error: BackgroundError | null
}

const maxFileBytes = 8 * 1024 * 1024
const maxPixels = 8_000_000
const listeners = new Set<() => void>()
const initialState: BackgroundState = { image: null, busy: true, error: null }
let state = initialState
let initialization: Promise<void> | undefined

function update(patch: Partial<BackgroundState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function initialize(): Promise<void> {
  initialization ??= transaction<unknown>('readonly', store => store.get('background')).then(value => {
    if (value !== undefined && !(value instanceof Blob)) throw new Error('Invalid stored image')
    update({ image: value ?? null, busy: false, error: null })
  }).catch(() => update({ busy: false, error: 'storage' }))
  return initialization
}

export function useBackground(): BackgroundState {
  const current = useSyncExternalStore(subscribe, () => state, () => initialState)
  useEffect(() => { void initialize() }, [])
  return current
}

export async function chooseBackground(file: File): Promise<void> {
  await initialize()
  if (state.busy) return
  update({ busy: true, error: null })
  let image: Blob
  try {
    image = await normalizePng(file)
  } catch (error) {
    update({ busy: false, error: error instanceof InvalidBackground ? error.reason : 'invalid' })
    return
  }
  try {
    await transaction('readwrite', store => store.put(image, 'background'))
    update({ image, busy: false })
  } catch {
    update({ busy: false, error: 'storage' })
  }
}

export async function clearBackground(): Promise<void> {
  await initialize()
  if (state.busy) return
  update({ busy: true, error: null })
  try {
    await transaction('readwrite', store => store.delete('background'))
    update({ image: null, busy: false })
  } catch {
    update({ busy: false, error: 'storage' })
  }
}

class InvalidBackground extends Error {
  constructor(readonly reason: BackgroundError) { super(reason) }
}

async function normalizePng(file: File): Promise<Blob> {
  if (file.size > maxFileBytes) throw new InvalidBackground('size')
  const header = new Uint8Array(await file.slice(0, 24).arrayBuffer())
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  if (header.length < 24 || !signature.every((value, index) => header[index] === value)
    || header[8] !== 0 || header[9] !== 0 || header[10] !== 0 || header[11] !== 13
    || String.fromCharCode(...header.slice(12, 16)) !== 'IHDR') throw new InvalidBackground('invalid')
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width < 1 || height < 1 || width > 4096 || height > 4096 || width * height > maxPixels) throw new InvalidBackground('dimensions')
  if (typeof createImageBitmap !== 'function' || typeof URL.createObjectURL !== 'function') throw new InvalidBackground('unsupported')
  const bitmap = await createImageBitmap(file)
  try {
    if (bitmap.width !== width || bitmap.height !== height) throw new InvalidBackground('invalid')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new InvalidBackground('unsupported')
    context.drawImage(bitmap, 0, 0)
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (image === null) throw new InvalidBackground('invalid')
    return image
  } finally {
    bitmap.close()
  }
}

async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return }
    const request = indexedDB.open('lens-facet-appearance', 1)
    let blocked = false
    request.onupgradeneeded = () => { request.result.createObjectStore('images') }
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result) }
    request.onerror = () => reject(request.error)
    request.onblocked = () => { blocked = true; reject(new Error('IndexedDB blocked')) }
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction('images', mode)
      const request = operation(tx.objectStore('images'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? request.error)
      tx.onerror = () => reject(tx.error ?? request.error)
    })
  } finally {
    database.close()
  }
}
