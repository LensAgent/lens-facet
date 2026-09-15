import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Absolute path to the built Facet assets.
 *
 * The Facet's API client is built with no base URL, so every request it makes is same-origin: whatever
 * serves these files has to serve the Lens Core API from the same origin, or nothing in the UI can reach
 * the backend. A path is exported rather than a server because the choice of who serves it belongs to the
 * host -- Core's `webRoot`, or a launcher's own gateway.
 */
export const assetsRoot = dirname(fileURLToPath(import.meta.url))
export default assetsRoot
