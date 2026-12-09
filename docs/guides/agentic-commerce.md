# Paywall offers: tell readers and agents how to read on

A paywalled article ends its free preview with `…` and a link to the article. With an **offer** the teaser also says what the reader can do: subscribe for EUR 4.99 a month, buy this article, register for free. The same offer appears in every output: HTML, Markdown, text, the digest, Schema.org and the [Magic Agentic Web](agentic-web.md) document.

Offers are links. Magic Editor X does not take payments, call a payment provider or grant access. Who reads the full text is still decided on the server by `paywall.roles`, `paywall.apiTokens` and `paywall.isEntitled` (see [Paywall](../../README.md#paywall-and-crawler-teasers)).

## Define an offer

```js
// config/plugins.js
module.exports = () => ({
  'magic-editor-x': {
    config: {
      paywall: {
        roles: ['subscriber'],
        continueUrl: '/{locale}/articles/{slug}',
        offers: [
          {
            id: 'monthly-pass',
            title: 'Monthly pass',
            description: 'All articles, cancel any time.',
            billingModel: 'subscription',
            billingInterval: { unit: 'month', count: 1 },
            price: { amount: '4.99', currency: 'EUR' },
            url: '/subscribe?plan=monthly',
            termsUrl: '/terms',
            tax: { included: true },
          },
          {
            id: 'free-account',
            title: 'Free account',
            billingModel: 'free_registration',
            url: '/register',
          },
        ],
      },
      agentic: { publicUrl: 'https://www.example.com' },
    },
  },
});
```

| Key                                  | Required                          | Meaning                                                                                                                                    |
| ------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                 | yes                               | Lower-case letters, digits and dashes (1 to 64). Break blocks and fields refer to it.                                                      |
| `title`                              | yes                               | Plain text, up to 300 characters.                                                                                                          |
| `billingModel`                       | yes                               | `one_time`, `subscription`, `free_registration`, `external_access` or `custom`.                                                            |
| `price`                              | for `one_time` and `subscription` | `{ amount: '4.99', currency: 'EUR' }` (decimal string) or `{ amountMinor: 499, currency: 'EUR' }`. Stored and sent as integer minor units. |
| `billingInterval`                    | for `subscription`                | `{ unit: 'day' \| 'week' \| 'month' \| 'year', count: 1 to 36 }`.                                                                          |
| `url`                                | all but `custom`                  | Checkout, subscription or registration page: a site-relative path or an https URL.                                                         |
| `description`                        | no                                | Plain text, up to 2000 characters.                                                                                                         |
| `termsUrl`                           | no                                | Terms of the offer.                                                                                                                        |
| `tax`                                | no                                | `{ included: true }` adds "incl. tax", `false` "plus tax"; `note` replaces both.                                                           |
| `availability`                       | no                                | `available` (default), `limited`, `preorder`, `sold_out`, `discontinued`. Sold out and discontinued offers are not shown.                  |
| `validFrom`, `validUntil`            | no                                | ISO dates. Before `validFrom` and from `validUntil` on the offer is not shown.                                                             |
| `publisher`, `brand`, `sku`, `image` | no                                | Extra facts for Schema.org and the MAW document.                                                                                           |
| `actionLabel`                        | no                                | Text of the link. Default per billing model: "Buy access", "Subscribe", "Register for free", "Get access", "See the offer".                |

Strapi refuses to start with an invalid offer and names the offer index and field (`paywall.offers.0.price.amount: invalid`), never the value.

### Prices

- Amounts are integers in the currency's minor unit; the number of digits comes from the runtime's ISO 4217 data (`Intl`): EUR and USD 2, JPY 0, BHD 3. `'4.999'` EUR is refused, never rounded.
- Text is locale-neutral: `EUR 4.99 per month`. Front ends that want `4,99 €` use `formatPriceLocalized(price, 'de-DE')` from `magic-editor-x/agentic`.
- Nothing is invented: without a price there is no price line, without a URL no link, and an unknown, scheduled or expired offer leaves the teaser as it was (marker and continue link only).

## Choose the offer of an article

1. **Per break block**: `data.offer` of the Paywall break (`{ "type": "paywall", "data": { "_mex": 1, "offer": "monthly-pass" } }`). Since 2.27 the block has an **Offer shown to readers** select in the editor (where `paywall.offers` has offers); scheduled, expired, sold-out and unknown offers are marked there.
2. **Per field**: the field option `paywallOffer` (`"options": { "paywall": "break", "paywallOffer": "monthly-pass" }` in the content-type schema). In the Content-Type Builder (2.27): Advanced settings > Paywall and free preview > **Default offer**. It covers values without an offer on their break and fallback cuts (`blocks`, `words`).

## What callers get

A caller without access gets the teaser with `paywall.offer` (the public form of the offer: id, title, description, price with `amountMinor`, `decimal` and `text`, billing model and interval, availability, dates, URLs, `actionLabel`, `summary`, `text`). Entitled callers get the full value and no offer.

| Output                        | The offer                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML (`?mex=html`, renderers) | `<div class="mex-offer">` inside `div.mex-teaser`: title, price line, description, `<a rel="nofollow">` to the offer and to the terms, then the continue link.                                                                                                                                                    |
| Markdown                      | `**Monthly pass**: EUR 4.99 per month (incl. tax)`, the description, `[Subscribe](/subscribe?plan=monthly) · [Terms](/terms)`, then the continue link.                                                                                                                                                            |
| Text                          | The same lines as plain text.                                                                                                                                                                                                                                                                                     |
| Digest                        | `paywall.offer`.                                                                                                                                                                                                                                                                                                  |
| MAW document                  | `offers[0]` with absolute URLs, `access.type` (`subscription_required`, `payment_required`, `registration_required` or `access_required`), the first action (`subscribe`, `open_checkout`, `register`, `visit_website` or `learn_more`, with `offerId`), and an `offers` node on the Article in `structuredData`. |
| Schema.org                    | `Offer` with `price`, `priceCurrency`, `availability`, `priceValidUntil`, `seller`; subscriptions add a `UnitPriceSpecification` with `referenceQuantity` (`MON`, `ANN`, ...).                                                                                                                                    |

Relative URLs become absolute with `agentic.publicUrl` in the MAW document; without it the offer has no `url` there and no action (HTML and Markdown keep the relative link). `agentic.actionHosts` limits absolute offer URLs to listed hosts.

## Sponsored prices

A [Sponsored content](sponsored-content.md) block (2.23) can show one advertiser price (one-time or per month). It uses the same money rules (decimal string in, integer minor units out, the currency's own precision) and the same text (`EUR 19.00 per month`), but it is the advertiser's offer, not yours: it stays inside the block's `offer` in the MAW document and never joins the document's `offers` or `access`. It is shown only while the campaign is active.

## Offer feed and conversions

2.24: with `agentic.feeds.offers.enabled`, `GET /api/magic-editor-x/agentic/feeds/offers` lists the offers that are available now (MAW offers, absolute URLs, paginated, cacheable). With `agentic.analytics` on, count offer clicks (`{ "type": "offer_click", "offer": "<id>" }` to `POST /api/magic-editor-x/agentic/events`) and report a completed payment from your payment webhook with an API token (`POST /api/magic-editor-x/agentic/conversions`, `{ "type": "payment_completed", "offer": "<id>" }`). The counters are numbers per day and offer; an agent reading the feed is never counted as a purchase. See [agentic-web.md](agentic-web.md#feeds-manifest-and-analytics).

## Payments stay with your provider

- Link to your checkout page (Stripe Checkout, Paddle, a shop, a membership plugin). The checkout and its webhooks live in your own code.
- Grant access only from a server-side, verified source, for example a webhook that sets the user's role to one in `paywall.roles`, or an `isEntitled` hook that checks your database. Never from a query parameter, a redirect "success" page or anything else a client can send.
- Offer links are `GET` links that need a person to click them. No output asks an AI agent to buy, and no request to Strapi has side effects because of an offer.

## Security

- Offer text is plain text: markup is escaped in HTML and Markdown.
- URLs: site-relative paths, or https (http only for localhost with `agentic.allowHttpLocalhost`), no credentials, no protocol-relative `//host` URLs, at most 2048 characters, optionally limited to `agentic.actionHosts`.
- Teasers are built after the access decision, so an offer never comes with the gated part. `tests/paywall-host` checks REST, every `?mex=` format, the digest, the MAW document and GraphQL for callers with and without access.

## Limitations

- Offers live in `config/plugins.js` (they carry prices, terms and checkout URLs; the editor only picks one by id). Settings > Magic Editor X > AI & Agentic Web shows which offers are active, scheduled or expired.
- One offer per teaser.
- No assistant is known to act on offers in the MAW document or `Offer` markup on paywalled articles; see [agentic-benchmark.md](agentic-benchmark.md).
