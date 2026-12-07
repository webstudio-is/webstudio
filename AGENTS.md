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
