# Webstudio HTTP Client

Function-call client for Webstudio HTTP and TRPC APIs.

This package owns network details for Builder/project calls so callers do not
need route URLs, TRPC procedure paths, auth header names, staged upload
details, or response validation details.

## Choosing a transport

Use the shared tRPC client for internal JSON queries and mutations. Do not add
new calls to internal JSON REST endpoints.

REST is reserved for raw or streamed file content and for existing public or
external HTTP contracts that must remain compatible. Keep existing REST
consumers working unless a migration is in scope; do not expand them. Any new
REST endpoint needs a documented protocol constraint and an owner for its
compatibility contract.

The page-copy flow uses tRPC (`build.*` procedures) for source capabilities,
source grants, destination checks, asset/folder catalog controls, asset
relinking, and page/folder/template commit. Existing REST handlers remain for
external/older-deployment compatibility. Raw page-copy asset byte reads, staged
uploads, and credentialless cross-origin grant content endpoints remain REST
because they carry file bytes or credentialless cross-origin responses.

- parsing Builder project URLs
- project bundle load/import helpers and sync bundle normalization
- staged uploads, asset uploads, and import-with-assets orchestration
- project API read/write helpers
- API compatibility headers and error messages

CLI command names, help text, manuals, and command-specific output formatting
belong in the CLI package, not here.
