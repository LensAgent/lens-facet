export interface DirectoryEntry {
  readonly name: string
  readonly directory: boolean
}

export interface DirectoryListing {
  readonly entries: readonly DirectoryEntry[]
  readonly partial: string
  readonly nextOffset: number
  readonly eof: boolean
  readonly sizeBytes: number
  readonly totalEntries: number
  readonly directoryDigest: string | null
}

export function appendDirectoryPage(value: unknown, previous: DirectoryListing | null, windowsPath: boolean, snapshotPaging: boolean): DirectoryListing | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const page = value as Readonly<Record<string, unknown>>
  const offset = previous?.nextOffset ?? 0
  if (previous?.eof === true || page.kind !== 'directory' || typeof page.content !== 'string'
    || page.offset !== offset || typeof page.next_offset !== 'number' || !Number.isSafeInteger(page.next_offset)
    || typeof page.size_bytes !== 'number' || !Number.isSafeInteger(page.size_bytes) || page.size_bytes < 0
    || typeof page.total_entries !== 'number' || !Number.isSafeInteger(page.total_entries) || page.total_entries < 0
    || snapshotPaging && (typeof page.directory_digest !== 'string' || !/^[0-9a-f]{64}$/u.test(page.directory_digest))
    || typeof page.eof !== 'boolean' || page.next_offset !== offset + new TextEncoder().encode(page.content).length
    || page.next_offset > page.size_bytes || page.eof !== (page.next_offset === page.size_bytes)
    || !page.eof && page.next_offset === offset
    || previous !== null && (page.size_bytes !== previous.sizeBytes || page.total_entries !== previous.totalEntries
      || snapshotPaging && page.directory_digest !== previous.directoryDigest)) return null

  const parts = `${previous?.partial ?? ''}${page.content}`.split(snapshotPaging ? '\0' : '\n')
  const partial = parts.pop() ?? ''
  if (page.eof && partial.length > 0) return null
  const entries = [...(previous?.entries ?? [])]
  const seen = new Set(entries.map(entry => entry.name))
  for (const part of parts) {
    const directory = part.endsWith('/')
    const name = directory ? part.slice(0, -1) : part
    if (name.length === 0 || name === '.' || name === '..' || name.includes('/') || name.includes('\0')
      || windowsPath && name.includes('\\') || seen.has(name)) return null
    entries.push({ name, directory })
    seen.add(name)
  }
  if (entries.length > page.total_entries || page.eof && entries.length !== page.total_entries) return null
  return { entries, partial, nextOffset: page.next_offset, eof: page.eof, sizeBytes: page.size_bytes, totalEntries: page.total_entries,
    directoryDigest: snapshotPaging && typeof page.directory_digest === 'string' ? page.directory_digest : null }
}
