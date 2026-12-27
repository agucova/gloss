# Gloss backend

Schema, functions and HTTP routes, hosted on [Convex](https://convex.dev).

| Path          | What it holds                                                 |
| ------------- | ------------------------------------------------------------- |
| `schema.ts`   | Tables and indexes                                            |
| `*.ts`        | Public and internal functions, one file per area              |
| `http.ts`     | Better-Auth routes, CLI sign-in and the CLI's REST endpoints  |
| `lib/`        | Shared helpers: auth, visibility, cascades, rate limits, URLs |
| `betterAuth/` | Local install of the Better-Auth component                    |
| `seed.ts`     | Sample data for development                                   |
| `*.test.ts`   | Unit tests, run with `bun run test:convex`                    |

`_generated/` is written by `convex dev` and committed so tests and type checks
run without a deployment.

After upgrading `better-auth`, regenerate its schema with the CLI of the same
minor version, then restore the `userId` index on `passkey`, which the generator
leaves out:

```bash
cd convex/betterAuth && bunx auth@1.7 generate --output schema.ts
```
