#!/usr/bin/env node
import { configPath, loadConfig } from './config.js'
import { startHost, type FacetHost } from './server.js'

// Before anything writes a line. A detached host outlives the program that started it and must not
// depend on that program's stdio pipes: once the read end of an inherited stdout pipe closes, the
// next write raises EPIPE asynchronously as a stream `error` event, which try/catch around the write
// never sees and whose default handling would end a healthy process.
process.stdout.on('error', () => undefined)

const config = await loadConfig(configPath(process.cwd(), process.env.LENS_FACET_CONFIG))
const host = await startHost(config)
announce(`lens-facet listening at ${host.url} (proxying /api and /health to ${config.core.baseUrl})\n`)
listenForShutdown(host)

function listenForShutdown(started: FacetHost): void {
  let closing = false
  const close = (): void => {
    if (closing) return
    closing = true
    void started.close().finally(() => process.exit(0))
  }
  // The graceful stop a manager is expected to use is the control route, not a signal. The signal
  // handlers stay for an interactive terminal and for anything that does send one.
  void started.shutdownRequested.then(close)
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}

function announce(line: string): void {
  try {
    process.stdout.write(line)
  } catch {
    // Nothing to report to, and nothing about the runtime is wrong.
  }
}
