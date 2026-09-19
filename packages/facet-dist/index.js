import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Absolute path to the built Facet assets.
 *
 * The Facet's API client is built with no base URL, so every request it makes is same-origin: whatever
 * serves these files has to serve the Lens Core API from the same origin, or nothing in the UI can reach
 * the backend.
 *
 * This package now ships its own host for that -- the `lens-facet` executable, which serves these assets
 * and reverse-proxies `/api` and `/health` to the configured Core. The path stays exported for anything
 * that would rather serve the assets itself.
 */
export const assetsRoot = dirname(fileURLToPath(import.meta.url))
export default assetsRoot
