# AI provenance and labelling

Magic Editor X 2.30 can record, per field, how AI contributed to a text, and can show that to readers, search engines and AI agents. It is a mechanism you configure. It does not decide whether a text has to be labelled.

> **Not legal advice.** The summary of the law and the guidance below only explains why the mechanism works the way it does. Whether Article 50 of the EU AI Act (or another rule) applies to your publication, whether a text needs a label and which wording you use are your decisions. If you are unsure, ask your legal counsel. The sources were checked on 2026-12-09. The guidance is new and may change, so read the current versions.

What it does:

- Each Magic Editor X field can carry a **provenance record**: written by people, AI-assisted or AI-generated, plus whether the text was **editorially reviewed**, and the date of that review.
- Accepted AI and agent changes mark the field **AI-assisted** automatically. Nothing automatic ever lowers a mark.
- If you turn it on, your site shows a **visible label** in the HTML, Markdown and plain-text outputs. The digest and the MAW document also get a **machine-readable form**.

What it does not do:

- It does not detect AI text. It records what happened in the editor and through the plugin's own AI and agent tools. Text pasted from another tool is not marked until an editor records it.
- It does not mark images, audio or video. Article 50(2) and the media parts of Article 50(4) are about those, and they need marking in the media files (for example C2PA or IPTC metadata). That is outside a text editor.
- It does not store who reviewed a text. The record has no names, emails or user IDs.
- It does not publish who holds editorial responsibility for your site. That belongs in your imprint or legal notice (see [Guidelines, paragraph 138](#sources)).

## What the sources say

Short summary with references. Read the sources themselves before you decide anything.

- **AI Act, Article 50(4), second subparagraph:** "Deployers of an AI system that generates or manipulates text which is published with the purpose of informing the public on matters of public interest shall disclose that the text has been artificially generated or manipulated." The obligation does not apply "where the AI-generated content has undergone a process of human review or editorial control and where a natural or legal person holds editorial responsibility for the publication of the content". The same subparagraph also has an exception for law enforcement.
- **Article 50(5):** the information has to be given "in a clear and distinguishable manner at the latest at the time of the first interaction or exposure" and has to "conform to the applicable accessibility requirements".
- **Article 113:** the Regulation applies from 2 August 2026, apart from the provisions listed there with other dates. Article 50 is not one of them.
- **Commission Guidelines on Article 50, C(2026) 7702 final, 5 November 2026:**
  - Paragraph 134 describes human review as a person deliberately examining the substance of the text, with fact-checking as a minimum. Editorial control means a responsible editorial entity that can approve, change or reject the text.
  - Paragraph 135: spell-checking, grammar correction, automated review and cursory approval are not enough.
  - Paragraph 136: if AI changes the text after the editorial sign-off, the result counts as AI-generated or manipulated again. Any substantive AI intervention after the review "will therefore cause the exception to become void".
  - Paragraph 138: the person or company with editorial responsibility should be named, with contact details, in an easy-to-find place.
  - Paragraph 90 explains "standard editing" (small edits for readability, grammar and format that do not create new content). It does so for the providers' exception in Article 50(2), not for Article 50(4).
- **Code of Practice on Transparency of AI-Generated Content (final, 10 June 2026; voluntary):**
  - Section 2 covers deployers. Signatories disclose with the EU "AI" icon of its Annex 1 or an equivalent icon or label.
  - For published text, Section 2, Sub-measure 1.2.2 (f) says signatories place the icon or label "above or at the top of the text, near the headline of the text, or in the colophon at the beginning of the text". The placement has to be "clear, consistent, and distinguishable", and "Signatories may label only that part of the text which is AI-generated or manipulated."
  - Measure 1.1 encourages a second layer that says whether the text was "modified" or "generated".
- **IPTC Digital Source Type** (NewsCodes vocabulary, released 2024-10-23, CC BY 4.0):
  - `compositeWithTrainedAlgorithmicMedia` is "Edited using Generative AI".
  - `trainedAlgorithmicMedia` is "Created using Generative AI".
  - The definitions talk about "digital media". IPTC has no separate term set for text.
- **schema.org `digitalSourceType`** (V30.1, 2026-09-16): a property of `CreativeWork`, so also of `Article` and `NewsArticle`. Its values are the `IPTCDigitalSourceEnumeration` members, for example `CompositeWithTrainedAlgorithmicMediaDigitalSource` and `TrainedAlgorithmicMediaDigitalSource`.

How Magic Editor X uses this:

- Every AI change resets the review, as paragraph 136 describes.
- The default label position is the start of the text, as the Code describes for published text.
- The default texts tell AI assistance apart from AI generation, in line with the Code's "modified"/"generated" layer.
- The machine-readable form uses the IPTC terms with a caveat: there is no adopted vocabulary for AI involvement in text.

## Turn it on

```js
// config/plugins.js
module.exports = {
  'magic-editor-x': {
    config: {
      provenance: {
        enabled: true, // record in the editor; machine-readable output in ?mex=digest and ?mex=agent
        label: {
          enabled: true, // visible label in ?mex=html, ?mex=markdown, ?mex=text (and so the digest and MAW fallback)
          position: 'start', // or 'end'
          text: {
            aiAssisted: { de: 'Mit KI-Unterstützung erstellt.', en: 'Created with AI assistance.' },
            aiAssistedReviewed: {
              de: 'Mit KI erstellt, redaktionell geprüft',
              en: 'Created with AI, reviewed by our editors',
            },
            aiGenerated: 'Generated with AI.',
            aiGeneratedReviewed: 'Generated with AI and reviewed by the editorial team.',
          },
        },
      },
    },
  },
};
```

| Option                      | Default   | Meaning                                                                                                                                                                                                                                                                                                                                               |
| --------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provenance.enabled`        | `false`   | Editors see More tools > **AI labelling**. Accepted AI and agent changes mark the field. The digest and the MAW document carry `provenance`, and their schema.org data carries `digitalSourceType`. If this is off, nothing is recorded and every output stays as it was.                                                                             |
| `provenance.label.enabled`  | `false`   | Visible label in HTML, Markdown and plain text. Requires `provenance.enabled`.                                                                                                                                                                                                                                                                        |
| `provenance.label.position` | `'start'` | `'start'` puts the label before the first block. `'end'` puts it after the last block.                                                                                                                                                                                                                                                                |
| `provenance.label.text`     | `{}`      | Your wording per case: `aiAssisted`, `aiAssistedReviewed`, `aiGenerated`, `aiGeneratedReviewed`. Each one is a string or an object keyed by locale. The lookup tries the exact locale (`de-AT`), then the language (`de`), then `en`, then the default. Plain text of at most 200 characters: line breaks become spaces, and markup is shown as text. |

Default texts: "Created with AI assistance.", "Created with AI assistance and reviewed by the editorial team.", "Generated with AI.", "Generated with AI and reviewed by the editorial team." Text written by people never gets a label.

Restart Strapi after a change.

## In the editor

More tools > **AI labelling** (in the Review group) shows the current state, for example "AI-assisted, not reviewed". It opens one dialog:

1. **Origin of the text:**
   - **Written by people**.
   - **AI-assisted**: written by people with accepted AI suggestions.
   - **AI-generated**: largely produced by AI.
2. **Editorially reviewed** (only for AI-assisted and AI-generated): tick it once a person has checked the substance and the facts. It is saved with today's date.
3. **What readers see:** a preview of your site's label in the entry's locale, or a note that your site shows none.

**Apply** changes the field like an edit. **Save** the entry to keep the change. If you lower the label (for example from AI-generated to written by people), the dialog warns you first.

Editors who can edit the field can change the record. Editors who can only read it see the dialog but cannot apply anything.

## Automatic marks

These actions make the field at least **AI-assisted** and reset the review:

- Inline AI ("Ask AI", Improve, Shorten, ...) and AI for blocks, when you accept the result.
- AI for this field: "Replace field content" and "Insert as paragraph".
- AI alternative text that you use for an image.
- Accepting an AI review or an agent (MCP) suggestion in the Suggestions panel.
- An agent edit through the MCP tool `mex_edit_field`. The plugin marks the record as made by `agent`.

The editor sees a notice ("Marked as AI-assisted", or "the review was reset"). An AI-generated mark stays AI-generated.

These actions do not mark the field:

- Grammar checks (LanguageTool). They correct spelling and grammar and do not write text.
- Content created by other tools, including Strapi's own AI translation of a locale. If you use AI from outside Magic Editor X, record it in the dialog.

**Never lowered silently:**

- No automatic action lowers the origin.
- A save keeps the stored record if the write has no record or has an older one. Older is compared by `updatedAt`. This covers an API client that sends only `blocks`, or a second browser tab with an old copy of the entry.
- Only an explicit decision lowers the origin: a choice in the dialog, or an API client that sends a newer record on purpose.
- Every decision is stamped later than the record it starts from, so a record whose time is ahead of your clock (another device, an API client) cannot block later decisions.

## What is stored

The record is saved inside the field value, next to `blocks`:

```json
{
  "time": 1796806800000,
  "version": "2.31.7",
  "blocks": [],
  "provenance": {
    "origin": "ai-assisted",
    "editoriallyReviewed": true,
    "reviewedAt": "2026-12-09",
    "updatedAt": "2026-12-09T09:00:00.000Z",
    "updatedBy": "editor"
  }
}
```

| Key                   | Meaning                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `origin`              | `human`, `ai-assisted` or `ai-generated`.                                                                         |
| `editoriallyReviewed` | `true` after an editor ticked **Editorially reviewed**. Reset by every later AI change.                           |
| `reviewedAt`          | Date of the review (`YYYY-MM-DD`, the editor's local date). Only while reviewed.                                  |
| `updatedAt`           | When the record last changed (ISO time, UTC). The save guard compares it.                                         |
| `updatedBy`           | `editor` (a choice in the dialog), `ai` (an accepted AI result) or `agent` (an MCP agent). Never a name or an ID. |

The record is per field. A field holds one record for all its blocks: if one paragraph comes from AI, the field is AI-assisted. The Code of Practice allows labelling only the AI part, so you can put AI-generated text in its own field if you want a separate label. A label per block is not available in this release.

## What readers and agents get

If `provenance.label.enabled` is on, AI-assisted and AI-generated values get the label as their first paragraph (or last paragraph, with `position: 'end'`):

```html
<p class="mex-provenance" data-mex-provenance="ai-assisted">Mit KI erstellt, redaktionell geprüft</p>
<p class="mex-paragraph">Harbour tours start at nine.</p>
```

```text
*Mit KI erstellt, redaktionell geprüft*

Harbour tours start at nine.
```

- `?mex=text` gets the label as its first line.
- The digest's `markdown` and `text`, the MAW `fallback`, the teaser fallback and the WebMCP `read-article` parts include the label, because they are built from those outputs.
- Block texts, outline and word counts leave the label out.
- The digest's `approxTokens` counts the Markdown as delivered, so the label is included there.

Style the label with the `.mex-provenance` class. The Code of Practice's Annex 1 publishes an EU "AI" icon that anyone may use. You can add it with CSS or in your own template.

If `provenance.enabled` is on, the digest (`?mex=digest`) and the MAW document (`?mex=agent`) carry:

```json
"provenance": {
  "origin": "ai-assisted",
  "editoriallyReviewed": true,
  "reviewedAt": "2026-12-09",
  "digitalSourceType": "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia",
  "label": "Mit KI erstellt, redaktionell geprüft"
}
```

Their schema.org article node gets `"digitalSourceType": "https://schema.org/CompositeWithTrainedAlgorithmicMediaDigitalSource"`. For AI-generated text it gets `TrainedAlgorithmicMediaDigitalSource`. Text written by people gets neither: schema.org has no member for "human edits".

- **Not a standard for text:** the `provenance` key is a Magic Editor X extension of MAW 1.0. It is optional and described in `schema/maw-1.0.schema.json`. The IPTC and schema.org terms are the closest adopted vocabulary, but IPTC defines them for media, and no search engine or AI provider has said that it reads them on articles.
- **Other outputs:** `?mex=json` returns the value as stored, with the record but without a label. `?mex=blocks` is unchanged. The WebMCP answers carry the same `provenance` object next to the advertising disclosure.
- **Off means byte-identical:** a value without a record, and every output while `provenance.enabled` is off, stays exactly as before. The golden-output tests check this.
- **Agent preview:** More tools > **Agent preview** shows the label and the data as agents get them, including unsaved changes.

## Your own front end

If you render the stored value yourself, use the helpers from `magic-editor-x/render`:

```js
import { describeProvenance, provenanceOfValue, renderHtml } from 'magic-editor-x/render';

const provenance = describeProvenance(provenanceOfValue(article.body), {
  label: true, // false: data only, no visible label
  locale: article.locale,
  position: 'start',
  text: { aiAssistedReviewed: { de: 'Mit KI erstellt, redaktionell geprüft' } },
});
const html = renderHtml(article.body, { provenance });
```

The same `provenance` option works for `renderMarkdown`, `renderText`, `renderDigest` and `renderAgentic`. `provenanceLabel(record, { text, locale })` returns only the label text (or `null`), for example for a badge next to the headline. Types: `MagicEditorXProvenance` and `MagicEditorXProvenanceDescription` in `magic-editor-x/render`.

## Limits

- The record says what happened in Magic Editor X. It cannot know about AI used elsewhere. Editors have to record that themselves.
- "Editorially reviewed" is the editor's own statement. The plugin does not check that the review met paragraph 134 of the Guidelines.
- One record per field, as described above.
- The label is plain text with a class. The EU icon, a second layer and any styling are up to your front end.
- Images, audio and video need their own marking in the files (outside this plugin).

## Sources

All checked on 2026-12-09.

- Regulation (EU) 2024/1689 (AI Act), Articles 50 and 113: <https://eur-lex.europa.eu/eli/reg/2024/1689/oj>
- European Commission, Guidelines on the implementation of the transparency obligations for certain AI systems under Article 50 of Regulation (EU) 2024/1689, C(2026) 7702 final, 5 November 2026: <https://digital-strategy.ec.europa.eu/en/library/guidelines-transparency-obligations-providers-and-deployers-ai-systems>
- European Commission, Code of Practice on Transparency of AI-Generated Content (final version, 10 June 2026): <https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content>
- European Commission, FAQ "Transparency obligations under Article 50 of the AI Act": <https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act>
- IPTC NewsCodes, Digital Source Type (released 2024-10-23): <https://cv.iptc.org/newscodes/digitalsourcetype/>
- schema.org `digitalSourceType` and `IPTCDigitalSourceEnumeration` (V30.1, 2026-09-16): <https://schema.org/digitalSourceType>, <https://schema.org/IPTCDigitalSourceEnumeration>
