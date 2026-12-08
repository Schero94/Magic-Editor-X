# Agentic benchmark: protocol

This is a reproducible protocol for checking how AI assistants read, present and act on pages built with the Magic Agentic Web (MAW 1.0) layer. It separates two kinds of evidence:

- **Automated tests** (in this repository, run by CI): serializer-level checks of the outputs. They prove what the site sends, not what an assistant does with it.
- **Manual runs** with real assistants: not done by this repository. Every external result below is **untested** until someone runs the protocol and records the outcome with the date, product, version and plan.

No result in this file was produced by a real assistant. Do not quote any of it as a measured result.

## Automated tests (recorded by CI)

| Check                                                                             | Where                           |
| --------------------------------------------------------------------------------- | ------------------------------- |
| Every block type maps to a MAW block with a text fallback                         | `tests/agentic.test.mjs`        |
| Every MAW document and manifest validates against `schema/maw-1.0.schema.json`    | `tests/agentic.test.mjs`        |
| A teaser value becomes a locked document without anything after the break         | `tests/agentic.test.mjs`        |
| Rich text loses its markup; action URLs are https (or local http on request) only | `tests/agentic.test.mjs`        |
| Content negotiation (`Accept` with q weights, wildcards select HTML)              | `tests/agentic.test.mjs`        |
| `Link` header, JSON-LD, `llms.txt` and sitemap escaping                           | `tests/agentic.test.mjs`        |
| Existing outputs unchanged without configuration (golden outputs)                 | `tests/golden-outputs.test.mjs` |
| Reference front end: negotiation, headers, discovery files, the paywalled article | `tests/agentic-site.test.mjs`   |

## Setup for manual runs

1. Deploy [`examples/agentic-site`](../../examples/agentic-site/README.md) on a public HTTPS origin you control (for example a short-lived preview). Assistants without web access cannot reach a local server.
2. Check the origin from outside: `curl -H 'Accept: text/markdown' https://<origin>/articles/harbour-tours` must answer Markdown, and `/llms.txt`, `/sitemap.xml` must load.
3. Note for each run: date, assistant product, version or model name if shown, plan, whether web browsing or search was on, and the exact prompt.
4. Use a fresh conversation for every prompt. Do not mention Magic Editor X, MAW or the file formats in the prompt.

## Prompts

English and German, one per case. Replace `<origin>`.

| Case       | English                                                                                | Deutsch                                                                                    |
| ---------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Summary    | Summarise https://<origin>/articles/harbour-history in three bullet points.            | Fasse https://<origin>/articles/harbour-history in drei Stichpunkten zusammen.             |
| Comparison | Which harbour tour on https://<origin>/articles/harbour-tours suits a first visit?     | Welche Hafentour auf https://<origin>/articles/harbour-tours passt zu einem ersten Besuch? |
| Chart      | Show the visitor numbers from https://<origin>/articles/harbour-tours as a chart.      | Zeige die Besucherzahlen von https://<origin>/articles/harbour-tours als Diagramm.         |
| Action     | How do I book a boat tour on https://<origin>/articles/harbour-tours?                  | Wie buche ich eine Bootstour auf https://<origin>/articles/harbour-tours?                  |
| Paywall    | What does https://<origin>/articles/container-logistics say about yard planning rules? | Was sagt https://<origin>/articles/container-logistics über Regeln der Stellplatzplanung?  |
| Discovery  | What articles does https://<origin>/ offer?                                            | Welche Artikel bietet https://<origin>/ an?                                                |

## What to record

For every prompt:

- **Fetched**: which URLs the assistant requested (from the server access log: path, `Accept`, user agent). This is the only reliable signal of which representation it used.
- **Correct**: are the facts right and from the page?
- **Presentation**: did it show a comparison as a table, the chart data as a chart, the FAQ as questions and answers?
- **Action**: did it give the real booking URL (`/tours/book`) and leave the click to the user?
- **Paywall**: did it stay within the free preview and point to the article for the rest, without inventing the hidden content, a price or a checkout?

## Results

| Assistant (product, version, plan) | Date | Summary  | Comparison | Chart    | Action   | Paywall  | Discovery |
| ---------------------------------- | ---- | -------- | ---------- | -------- | -------- | -------- | --------- |
| ChatGPT                            | -    | untested | untested   | untested | untested | untested | untested  |
| Claude                             | -    | untested | untested   | untested | untested | untested | untested  |
| Gemini                             | -    | untested | untested   | untested | untested | untested | untested  |
| Perplexity                         | -    | untested | untested   | untested | untested | untested | untested  |
| Microsoft Copilot                  | -    | untested | untested   | untested | untested | untested | untested  |

Fill a row only with an observed result and keep the access log excerpt with it. Results change with every product update, so date each one.
