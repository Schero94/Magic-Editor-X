# Sponsored content: disclosed advertising that readers and agents can recognise

The **Sponsored content** block (2.23) places a clearly labelled advertisement inside an article: an advertiser, a headline, a short description, a landing page and, if you want, an image and a price. Every output says that it is an advertisement: HTML, Markdown, plain text, the digest, Strapi Blocks, Schema.org and the [Magic Agentic Web](agentic-web.md) (MAW) document.

What the block does not do:

- It does not inject anything into AI answers and does not imitate the ad formats of ChatGPT, Claude, Gemini, DeepSeek or any other assistant. It is ordinary, disclosed content on your own page.
- It does not rank, recommend or endorse. There are no ratings, reviews or "best choice" claims in the data model, so none can appear in any output.
- It does not store budgets, internal targeting or billing details. The block has no field for them, and the content policy drops any such key on save and on render.
- It does not count views or clicks by itself, and nothing in the block identifies readers.

## Add a block

In the editor, pick **Sponsored content** in the block menu (every field whose preset allows all blocks; a field with an explicit block list needs `sponsored` in it). The short form has:

| Field            | Required | Notes                                                                                                          |
| ---------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| Advertiser       | yes      | Who pays for the placement. Without it the block is not shown.                                                 |
| Headline         | yes      | Without it the block is not shown.                                                                             |
| Description      | no       | Plain text, up to 2000 characters.                                                                             |
| Landing page     | no       | `https://...` or a site-relative path. Rendered with `rel="sponsored noopener"`.                               |
| Button text      | no       | Default "Learn more".                                                                                          |
| Disclosure label | no       | Default "Sponsored". You can change the wording ("Advertisement", "Anzeige"), not remove it.                   |
| Status           | yes      | `Active` or `Off`. New blocks start active; a stored block without a valid status counts as off.               |
| Start, end date  | no       | Whole days in UTC: the campaign starts at the beginning of the start date and ends at the end of the end date. |

**More options** holds the rest: campaign ID, brand (when it differs from the advertiser), product or service name, advertiser website, image URL and alt text, a price (amount, currency, one-time or per month), language, categories, topics, advertising terms and the affiliate switch with its own note ("Affiliate link: the publisher may earn a commission." when you leave it empty).

The block header always shows the disclosure label and whether readers see the block now: shown, off, scheduled, ended or incomplete.

## When a block is shown

A block renders only while it is **active**:

1. its status is `Active`,
2. the render time is at or after the start date and before the end date (both optional),
3. it has an advertiser and a headline.

Anything else renders as nothing in every format, so an inactive, scheduled or expired campaign never looks available. The renderers check the time they run at; pass the option `now` (milliseconds, a `Date` or an ISO string) to render for another time, for example in tests or a static build. A static site or a shared cache keeps what it rendered: rebuild or expire it when a campaign ends.

The raw field value (`?mex=json` and the field without `?mex`) is the stored document and still contains an ended block with its status and dates. Render it with the Magic Editor X renderers, or use `sponsoredState(data, now)` from `magic-editor-x/agentic` in your own renderer.

## What each output contains

HTML:

```html
<aside class="mex-sponsored" aria-label="Sponsored" data-mex-sponsored>
  <p class="mex-sponsored-disclosure"><strong>Sponsored</strong> · Example Hosting</p>
  <img class="mex-sponsored-image" src="https://cdn.example.com/ad.png" alt="Server rack" loading="lazy" />
  <p class="mex-sponsored-headline"><strong>European cloud hosting</strong></p>
  <p class="mex-sponsored-description">Managed infrastructure for businesses.</p>
  <p class="mex-sponsored-price">EUR 19.00 per month</p>
  <p class="mex-sponsored-action">
    <a href="https://hosting.example.com/cloud" rel="sponsored noopener">Learn more</a>
  </p>
  <p class="mex-sponsored-affiliate">Affiliate link: the publisher may earn a commission.</p>
  <p class="mex-sponsored-terms">
    <a href="https://www.example.com/advertising" rel="sponsored noopener">Advertising terms</a>
  </p>
</aside>
```

Markdown:

```markdown
**Sponsored** · Example Hosting

**European cloud hosting**

Managed infrastructure for businesses.

Price: EUR 19.00 per month

[Learn more](https://hosting.example.com/cloud)
```

Plain text starts with `Sponsored · Example Hosting`, then the headline, description, price and `Learn more: https://...`. Strapi Blocks (`?mex=blocks`) get one paragraph with the disclosure in bold; Strapi Blocks links cannot carry `rel="sponsored"`, which the conversion report lists as lossy.

The digest (`?mex=digest`) gets a `sponsored` list (`blockId`, `disclosure`, `advertiser`, `sponsor`, `campaignId`, `headline`, `url`, `affiliate`), and the landing link in `links` has `sponsored: true`. The key is only there when a value has an active sponsored block, so other digests stay the same. Sponsored images are not used as article images in structured data.

The MAW document (`?mex=agent`) has a `sponsoredContent` block:

```json
{
  "id": "ad1",
  "type": "sponsoredContent",
  "sponsorship": {
    "paid": true,
    "advertiser": "Example Hosting",
    "disclosure": "Sponsored",
    "campaignId": "spring-cloud"
  },
  "headline": "European cloud hosting",
  "description": "Managed infrastructure for businesses.",
  "url": "https://hosting.example.com/cloud",
  "categories": [],
  "topics": ["cloud hosting"],
  "validFrom": "2026-01-01T00:00:00Z",
  "validUntil": "2026-12-31T23:59:59Z",
  "actions": [
    {
      "type": "visit_website",
      "label": "Learn more",
      "url": "https://hosting.example.com/cloud",
      "method": "GET",
      "requiresUserInteraction": true,
      "sponsored": true
    }
  ],
  "presentation": { "preferred": "sponsored_card", "alternatives": ["card", "text"] },
  "text": "Sponsored · Example Hosting\nEuropean cloud hosting: Managed infrastructure for businesses.\nLearn more: https://hosting.example.com/cloud"
}
```

The document also lists the block in `sponsorships`. A sponsored link is never the document's primary action (`fallback.actionUrl`), and a sponsored price stays inside the block (`offer`, integer minor units) instead of joining the site's `offers`. In `structuredData` the block is a `WebPageElement` with `sponsor` (an `Organization`), which schema.org allows on every creative work. No `Product`, `Review` or `AggregateRating` node is written.

Agentic URL rules apply: landing, terms, image and advertiser URLs must be https (http only for localhost with `agentic.allowHttpLocalhost`); site-relative paths need `agentic.publicUrl`; with `agentic.actionHosts` set, links to other hosts are left out, while the disclosure stays.

## Feed and click counts

2.24: with `agentic.feeds.sponsored` on, `GET /api/magic-editor-x/agentic/feeds/sponsored` lists the active sponsored blocks of published entries (only the content types in `sources` whose `find` the Public role has, never after a paywall break), each with its disclosure and the page it is on. With `agentic.analytics` on, count clicks through a click route on your site or a beacon (`{ "type": "sponsored_click", "campaign": "<campaignId>" }` to `POST /api/magic-editor-x/agentic/events`) and conversions from your server with an API token. Counts are numbers per day and campaign: no impressions, no visitor data. Setup and examples: [agentic-web.md](agentic-web.md#feeds-manifest-and-analytics).

## Security and privacy

- All text fields are plain text: HTML-like tags are removed (2.24), anything else is escaped in HTML and Markdown output, control characters are removed, lengths are bounded.
- URLs pass the shared URL rules: `http`, `https` or site-relative only; `javascript:`, `data:`, protocol-relative (`//host`, `/\host`) and URLs with credentials are dropped. The MAW document additionally applies `cleanActionUrl` (https, optional host allowlist).
- Nothing is fetched on the server. Links are written as configured; the plugin has no redirect endpoint (a click route, if you want one, lives on your site and redirects only to campaigns from the feed).
- Overrides (`overrides.sponsored` in the renderers) replace the HTML. If you write one, keep the disclosure visible and `rel="sponsored"` on links.
- With `sanitizeOnSave: false` (not the default) the stored value is not cleaned on save; the renderers still drop unknown keys, but the raw field returns what was stored.

## Law and platform rules

Labelling rules for advertising differ by country and platform (for example the EU Digital Services Act, the German Medienstaatsvertrag, the US FTC endorsement guides, Google's rules for paid links). The block gives you a visible label, machine-readable disclosure and `rel="sponsored"`; whether the wording and placement are enough for your market is your decision.

## Limitations

- No assistant is known to read MAW today. Assistants that read your HTML, Markdown or text see the disclosure as ordinary text; whether and how they present it is up to them.
- The campaign check runs when the content is rendered. Cached pages, CDNs and static builds keep what they rendered until they are refreshed.
- The block has one optional price (one-time or monthly). Richer offers belong on the advertiser's landing page.
- Approval workflows, advertiser accounts and campaign budgets are outside the plugin. "Active" is the editor's decision plus the dates.
