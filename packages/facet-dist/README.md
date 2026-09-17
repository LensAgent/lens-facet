# @lensagent/facet-dist

Prebuilt Lens Facet assets. Nothing to build, no frontend toolchain required.

```js
import { assetsRoot } from '@lensagent/facet-dist'
```

Serve `assetsRoot` from the **same origin** as the Lens Core API. The Facet's client carries no base URL,
so a different origin leaves every request unreachable. Fall back to `index.html` for unknown paths so
client-side routes survive a reload.

Sourcemaps are deliberately excluded: they embed the original TypeScript, and this package is published
publicly while the source repository is not.
