# Animation Components for Webstudio

Animation components provide Webstudio-native building blocks for scroll, view, text, stagger, and video animations.

## Component Registry Metadata

Webstudio animation component discovery uses the shared Webstudio registry format: a shadcn-compatible registry item shape with Webstudio-specific metadata stored in `meta`. The superset metadata describes animation composition, props, content models, templates, insertion rules, and Builder/MCP guidance.

This package is not published as an installable shadcn registry yet; the shape is used internally by Builder and MCP discovery.

## Package boundary

Owns production animation components and their behavior. Public component stubs and metadata live directly under `src/`, while the full runtime implementation lives under `src/runtime/`. Keep shared component mechanisms in shared packages and authoring or editing behavior in Builder.

## Development

Run package commands from the workspace root:

```bash
pnpm --filter @webstudio-is/sdk-components-animation typecheck
pnpm --filter @webstudio-is/sdk-components-animation test
pnpm --filter @webstudio-is/sdk-components-animation build
```

For local performance testing, see [`perf/README.md`](./perf/README.md).

## Licensing

This package is licensed under [`LICENSE`](./LICENSE) (`AGPL-3.0-or-later`). The bundled scroll-timeline polyfill under `src/runtime/polyfill/` and `src/runtime/shared/scroll-from-scroll-timeline.ts` remains under the Apache License 2.0 (see [`LICENSE-3RD-PARTY`](./LICENSE-3RD-PARTY)).
