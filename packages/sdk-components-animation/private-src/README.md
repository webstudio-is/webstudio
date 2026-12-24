# sdk-components-animation (`private-src`)

Runtime implementation for `@webstudio-is/sdk-components-animation`.

## Development

This directory is part of the main Webstudio monorepo workspace (no separate repository or setup script is required). Edit files directly here and run package commands from the workspace root:

```bash
pnpm --filter @webstudio-is/sdk-components-animation typecheck
pnpm --filter @webstudio-is/sdk-components-animation test
pnpm --filter @webstudio-is/sdk-components-animation build
```

For local performance testing, see [`perf/README.md`](./perf/README.md).

## Licensing

This package is licensed under the repository root license (`AGPL-3.0-or-later`). The bundled scroll-timeline polyfill under `polyfill/` and `shared/scroll-from-scroll-timeline.ts` remains under the Apache License 2.0 (see [`LICENSE-scroll-timeline`](./LICENSE-scroll-timeline)).
