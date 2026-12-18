import type { TerminalPage } from '@lens/contracts-types'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import './terminal.css'

export async function openDisplay(host: HTMLElement, page: TerminalPage, signal: AbortSignal) {
  const initial = page.resizes[0] ?? page
  const family = page.font.replace(/["\\\r\n]/gu, '').trim()
  const fontFamily = family && family !== 'GNU Unifont' ? `"${family}", "GNU Unifont", monospace` : '"GNU Unifont", monospace'
  const fontSize = page.font_size * 96 / 72
  // Measure after the bundled font loads so cells remain aligned in full-screen applications.
  await document.fonts?.load(`${fontSize}px ${fontFamily}`).catch(() => {})
  signal.throwIfAborted()
  const terminal = new Terminal({
    fontFamily, fontSize, cols: initial.columns, rows: initial.rows, scrollback: 2000,
    convertEol: !page.tty, disableStdin: true, linkHandler: { activate() {} }
  })
  signal.addEventListener('abort', () => {
    terminal.dispose()
    host.replaceChildren()
  }, { once: true })
  terminal.open(host)
  return async (data: TerminalPage, bytes: Uint8Array) => {
    let position = 0
    const write = async (end: number) => {
      if (end > position) await new Promise<void>(done => terminal.write(bytes.subarray(position, end), done))
      signal.throwIfAborted()
      position = end
    }
    for (const resize of data.resizes) {
      await write(resize.offset - data.offset)
      terminal.resize(resize.columns, resize.rows)
    }
    await write(bytes.length)
  }
}
