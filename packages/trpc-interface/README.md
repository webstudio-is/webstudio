# trpc-interface

- `trpc-interface` can implement various TRPC server routers.

- it can act as a proxy for TRPC services implemented in any other apps (those services must have the same API interface).

## API transport policy

Use tRPC for internal JSON APIs used by the Builder, CLI, dashboard, and other
Webstudio services. Define typed procedures in the appropriate router and call
them through the shared tRPC client.

Do not add new REST/Remix routes for internal JSON queries or mutations. Keep
REST only when the HTTP contract is required:

- Raw or streamed file bodies, such as asset content and staged uploads.
- Existing public or external contracts that explicitly require HTTP/REST,
  including published runtime APIs and standard protocol endpoints such as
  OAuth callbacks and webhooks.

Keep existing REST contracts working for compatibility, but do not add new
internal callers to JSON REST endpoints. Migrate those operations to tRPC when
they are changed. Any new exception must state its consumer and protocol
requirement in the code review.
