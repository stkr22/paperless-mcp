# stkr22 fork of baruchiro/paperless-mcp

This is a private-use fork. It is deployed in a Kubernetes cluster as `mcp-paperless` and
called by a local LLM agent (Hermes) over Streamable HTTP. Upstream is
<https://github.com/baruchiro/paperless-mcp>; `git remote add upstream` it and rebase when
upstream moves.

**The upstream contribution rules in `AGENTS.md`, `CLAUDE.md` and `CONTRIBUTING.md` do not
apply here**: no issue is needed first, no changeset, workflows may be edited, and new
environment variables and flags are fine when this file asks for them. The upstream
*code* conventions (strict TypeScript, Zod schemas, `withErrorHandling`, no `any`, no
comments that restate code) still apply.

Keep every change small and in its own module where possible, so rebasing on upstream
stays cheap.

## Why this fork exists

The agent could find a 184-page manual but never read it. `get_document_content` returns
the whole OCR text as one `JSON.stringify` line: 408,930 characters for that manual.

- The client (Hermes) spills any tool result over 50,000 characters to a file and tells
  the model to read it with `read_file` and `search_files`.
- Both tools are line-oriented. A 400 KB JSON string is one line, so `search_files`
  returns a match truncated to its first ~500 characters (the cover page), and
  `read_file` returns the same line. Nothing past the start of the text is reachable.
- Even without the spill, 400 KB is more than the model's context can hold.

So the server has to hand out the text in bounded windows, as plain text with real
newlines.

## The change to make

Rework `get_document_content` in `src/tools/documents.ts` (keep the tool name; the
client allowlist already names it). All parameters are optional except `id`:

| param           | meaning                                                                 |
| --------------- | ----------------------------------------------------------------------- |
| `id`            | document id                                                             |
| `query`         | case-insensitive substring; return passages around each match            |
| `context_chars` | characters either side of a match (default 1200)                         |
| `max_matches`   | cap on returned passages (default 10); overlapping windows are merged    |
| `offset`        | start of the slice, or with `query` skip matches before it (default 0)   |
| `limit`         | slice length in characters (default 20000, hard cap 40000)               |

Output rules:

- Plain text, **not JSON**. Real newlines, no escaping.
- Always under ~45,000 characters in total, so the client never spills it.
- First line is a header: title, id, total length, the range shown, and the next
  `offset` (or "end of document"). With `query`, also the number of matches found and
  how many are shown. A query with zero matches must say so explicitly, together with
  the total length, so a caller can tell "not in the text" from "tool failed".
- With `query`, label each passage with its character offset so the caller can fetch a
  larger slice around it with `offset`/`limit`.
- Matching should cope with OCR noise: fold case and accents, and treat any run of
  whitespace as one space. Do not add fuzzy matching.
- Tests drive the real handler with a stubbed `PaperlessAPI` (see `src/tools/*.test.ts`
  and `documentEnhancer.test.ts`). Cover: no query, query with hits, overlapping hits,
  zero hits, offset past the end, limit above the cap, text with and without newlines.
- Update the tool description: it is what the model reads. Say that the result is a window
  and how to page, and that zero matches means the term is not in the OCR text.

Other servers in this setup should return line-oriented text too, so prefer that over
`JSON.stringify` for any large text result you add.

## Deployment contract (do not break)

- Streamable HTTP on port 3000 at `/mcp`; the image entrypoint is
  `node build/index.js --http --port 3000`.
- The pod sets `PAPERLESS_URL` only. There is no server-side token: each client request
  carries `Authorization: Bearer <paperless-api-token>`, and the server uses that token
  against Paperless. Do not add a shared server token or `--no-auth`.
- The pod runs with a read-only root filesystem and no capabilities. The server must not
  write to disk.
- The cluster is arm64. `.github/workflows/image.yml` builds `linux/arm64` natively.

## Hardening (done in 2.5.0)

- The image runs as `USER node` from a digest-pinned `node:24-slim` (Dependabot refreshes
  the digest).
- `PAPERLESS_ALLOW_TOOLS` (comma-separated) registers only the named tools; unset exposes
  all, an unknown name stops startup.
- `.github/workflows/security.yml`: `npm audit` (production deps), Trivy on the built image (fixed HIGH/CRITICAL fail), and CodeQL.

## Agent-facing differences (2.6.0)

- Metadata list tools return slim items (`src/tools/utils/results.ts`): no `all`, `slug`,
  colours, owner or permission fields.
- `post_document` returns `task_id`, and `list_tasks` filters by it.
- `bulk_edit_custom_fields` is gone: Paperless has no such bulk object type. Remove it from
  `PAPERLESS_ALLOW_TOOLS` if it is listed there, or the server will not start.
- Requests to Paperless time out after 60 s (300 s for file transfers and mail processing).

## Setup differences from upstream

- Removed: `release.yml` (changesets and npm publish), `docker-publish.yml` (multi-arch
  push to upstream's tags), `stale.yml`, `FUNDING.yml`.
- Added: `image.yml` (arm64 image to `ghcr.io/stkr22/paperless-mcp`), `dependabot.yml`,
  `.devcontainer/`, this file.
- Releases: tag `vX.Y.Z` on main. Start from the upstream version this was forked at
  (2.3.0) and bump the minor for the content tool. `image.yml` then publishes `X.Y.Z`,
  `X.Y` and `latest`; every push to main publishes `main` and `sha-<commit>`.
- `npm test` runs the unit tests. `npm run test:e2e` needs the stack in
  `docker-compose.e2e.yml`, which a dev container cannot start; run it from the host.
