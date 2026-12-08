# AI-ready Magic Editor X: plan (2026-12-08)

Goal: AI agents and crawlers can read Magic Editor X content in clean, structured forms, and agents can work with it through MCP without bypassing Strapi's permissions, drafts or locales. Editors always see what an agent did.

## Starting point (2.15.2)

Already shipped and kept as the base:

- Renderers: `renderHtml`, `renderText`, `renderMarkdown` (CommonMark + GFM), `renderTree`, `renderStrapiBlocks`; stable heading anchors `mex-h-<blockId>`.
- Content API `?mex=html|text|markdown|json|blocks` and GraphQL `<field>Rendered` / `<field>Resolved` / `<field>Blocks`, with references resolved under the caller's permissions.
- Converters Markdown / HTML / Word / Strapi Blocks to Editor.js blocks, with round-trip tests.
- MCP (2.5): `mex_from_markdown`, `mex_from_html`, `mex_validate`, `mex_render`, preset schema resources and the `mex_content_guide` prompt, registered with Strapi's own MCP server. They only transform input; they never read or write entries.
- Suggestions (2.4/2.9) with an `origin` marker, version history, audit trail.

## What "AI-ready" needs in 2026 (research summary)

- **Markdown for agents.** Cloudflare's "Markdown for Agents" (February 2026) serves Markdown when a client sends `Accept: text/markdown` and adds an `x-markdown-tokens` estimate so agents can decide whether to chunk ([docs](https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/)). `llms.txt` lists a site's Markdown pages for LLMs. Both are site-level concerns of the host's frontend; the field plugin's job is to deliver clean Markdown and metadata through the API.
- **CMS MCP servers.** Sanity (remote MCP, GA), Contentful (remote and local MCP) and Strapi (built-in MCP server, GA since 5.49, admin-token auth, per-content-type tools) let agents manage content. Strapi's own tools treat a Magic Editor X field as raw JSON (`{}` schema), so agents must hand-write Editor.js JSON and cannot address single blocks.
- **Structured data.** schema.org JSON-LD from content: `wordCount`, `timeRequired`, images with descriptions; `FAQPage` only for real question/answer content. Google retired HowTo rich results in 2023, so no HowTo mapping.

## Phases (one pull request each)

1. **Agent-ready digest (`?mex=digest`, 2.16).** One opt-in object per field: Markdown, plain text, outline with stable anchors and Markdown slugs, stats (words, characters, reading minutes, approximate tokens), links, media with alt texts, FAQ pairs from question toggles, schema.org hints (`article` properties to merge, a `FAQPage` node). Same permission-safe resolution as the other `?mex=` formats; GraphQL `<field>Digest: JSON`; `renderDigest` in `magic-editor-x/render` for frontends and edge runtimes. No change without the parameter.
2. **MCP read, suggest and edit (2.17).** Tools on Strapi's MCP server, so agents use Strapi's admin tokens, RBAC and transport (no second server, no second auth system):
   - `mex_list_fields`: Magic Editor X fields of the types the token can read.
   - `mex_read_field`: one field as Markdown, per-block Markdown with block ids, digest or JSON, plus a `revision` hash.
   - `mex_suggest_edits`: block-level changes as suggestions (origin `agent:mcp`) that editors accept or reject in the field. Needs `suggestions.create`. Recommended default.
   - `mex_edit_field`: direct write to the draft, only with the new action `plugin::magic-editor-x.mcp.write`, Content Manager update on the type, locale and field, a matching `revision`, and nobody editing the entry at that moment. A version "Before agent edit" is stored first, the save goes through the Document Service (sanitiser, presets, audit trail), and nothing is ever published.
   - Rate limits per token owner, bounded input, fixed error texts, no content in logs, audit events `agent.suggest` / `agent.edit`.
3. **Show agent work in the admin (2.17).** Suggestions from agents carry an "Agent" badge; audit entries made through MCP read "AI agent (MCP)"; versions made before an agent edit carry their own label. Five locales, Design System only.
4. **Docs.** README "AI-ready content and MCP" section with client setup, a frontend guide for `llms.txt`, `.md` routes and `Accept: text/markdown`, Pages update.

## Non-goals and why

- A separate MCP server package or stdio bin: Strapi's built-in server already does Streamable HTTP, admin-token auth, per-session capability filtering and input limits; a second server would need its own credentials and would duplicate the permission model.
- Publishing from the edit tool: publishing stays a separate, explicit step with Strapi's own `publish_*` tools and their permission.
- Server-side `Accept: text/markdown` on the Content API: the Content API returns entries (JSON with many fields); a Markdown page is a frontend route. The guide shows how to build it from `?mex=digest`.

## Status

| Phase                      | Pull request | Notes                                                                                                                                                                                      |
| -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Digest                  | #72 (2.16.0) | Shipped.                                                                                                                                                                                   |
| 2. MCP read, suggest, edit | #73 (2.17.0) | Live JSON-RPC run on an isolated Strapi 5.64.0 host (results in the PR). Top-level fields only.                                                                                            |
| 3. Agent work in the admin | #74 (2.18.0) | Badge "AI agent", author "AI agent with the token of …", audit actor "<name> (AI agent)", history label "Before agent edit". Headless browser acceptance 1440/390/320, light and dark, de. |
| 4. Docs                    | this PR      | README section "AI agents and MCP", docs/guides/ai-ready.md, Pages card, llms.txt.                                                                                                         |

Open: fields inside components and dynamic zones for the MCP tools (needs field keys in the tool input), and a remote-MCP OAuth flow (Strapi's MCP server accepts admin tokens only).
