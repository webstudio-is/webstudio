# Webstudio agent instructions

## API transport

- Use tRPC for internal JSON APIs used by the Builder, CLI, dashboard, and
  Webstudio services. Define typed procedures in the appropriate router and
  call them through the shared tRPC client.
- Do not add new REST/Remix routes or new internal callers for JSON queries or
  mutations.
- REST is allowed for raw or streamed file bodies (for example asset content
  and staged uploads) and for established public or external HTTP contracts
  that require REST or a standard protocol such as OAuth callbacks or webhooks.
- Preserve existing REST contracts for compatibility, but do not expand them.
  Migrate internal JSON REST operations to tRPC when they are changed.
- The page-copy grant, capability, asset-relink, commit, and asset
  catalog/folder control calls use typed `build.*` tRPC procedures. Preserve
  existing REST compatibility handlers (`/rest/page-copy/grant`,
  `/rest/page-copy/destination`, `/rest/assets*`) without adding new internal
  JSON REST callers. Raw page-copy content/byte transfer (`/rest/page-copy/content`,
  `/rest/assets/uploads/*`, `/rest/assets/:assetId/content`) stays REST because
  it carries file bytes or credentialless cross-origin grant manifests.
- For any new REST exception, document the consumer and the HTTP requirement in
  the code review.

## Builder UI and MCP parity

- Strict invariant: no supported user-visible Builder UI capability may be
  unavailable through public Webstudio MCP.
- Every existing supported feature in scope and all new or changed features
  must be audited for MCP parity; any existing parity gap discovered during a
  branch audit must be closed or explicitly reported as a blocker before the
  branch is called complete.
- Parity covers every applicable user-visible operation and semantic behavior:
  read (including breakpoint cascade and hidden/visibility state), write,
  delete, reset, hide/show, search/usages, import/paste, interactive conflict
  or confirmation choices, and input validation/normalization.
- Pure UI presentation (layout, focus, hover previews, dialog chrome) is the
  only allowed exception—never underlying actions, user choices, or data
  outcomes.
- Implement shared domain mutations, queries, and conflict/validation guards in
  `packages/project-build/src/runtime/` (or shared CSS/SDK packages) and expose
  them through `registry.ts` and `mcp.ts` instead of keeping domain logic only
  in `apps/builder/`.

### Required parity verification checklist

Before finishing any PR that adds or changes a Builder UI capability:

1. Trace every user-visible UI handler to an actual registered public MCP tool,
   input/output Zod schema, `mcp.ts` override/wrapper, CLI wrapper (where
   public), and runtime execution branch. Never infer support from a generic
   tool name without reading its exact schema and runtime code.
2. Verify interactive UI choices (such as conflict resolution or guarded
   deletion) are exposed as explicit MCP parameters with `CONFLICT` errors when
   omitted, not silently defaulted or dropped.
3. Verify read/write fidelity for hidden/visibility flags, breakpoint scoping
   and cascade, orphan filtering, and input validation/normalization matches
   Builder UI.
4. Regenerate public contracts (`generate-runtime-operation-contracts`), run
   `pnpm check:generated-api` and `pnpm check:generated-docs`, and keep
   `packages/protocol/src/builder-api/operation-docs.ts`, `mcp.ts` guidance,
   `packages/cli/src/docs/api-use-cases.md`, and `docs/university/mcp.md` in
   sync.
5. Add automated tests exercising the registered public MCP/runtime paths for
   every new or changed capability and edge case.
