'use strict';

const { Parser } = require('htmlparser2');

/**
 * Link preview metadata (`GET /magic-editor-x/link`): reads the title,
 * description, site name and preview image of an HTML page with htmlparser2's
 * callback parser. No DOM is built and nothing is executed.
 *
 * The rules follow open-graph-scraper 6.13, which did this before 2.30.2:
 * - title: `og:title`, `<title>`, `<meta name="title">`, the text of
 *   `.post-title`, `.entry-title`, a link in `h1[class*=title]` or that `h1`,
 *   then `dc.title`;
 * - description: `og:description`, `<meta name="description">`,
 *   `<meta itemprop="description">`, the text of `#description`, then
 *   `dc.description`;
 * - site name: `og:site_name`;
 * - image: `og:image:secure_url`, else `og:image`, else `og:image:url`; of
 *   several the GIF or the one with the largest declared width or height;
 *   without any, the first `<img>` with an absolute URL and an image extension.
 *
 * Twitter Card tags (`twitter:title`, `twitter:description`, `twitter:image`,
 * `twitter:image:src`) come right after the Open Graph tag of the same field.
 * A `<meta>` names its field in `property`, else in `name` (case-insensitive);
 * its value is `content`, else `value`. For a repeated single-value tag the
 * last one counts, as before. Text inside `<script>`, `<style>`, `<template>`,
 * `<noscript>` and `<svg>` is ignored. Text is decoded once and its white
 * space collapsed. Parsing stops at an element nesting depth of 512.
 */

/** Longest text kept per collected field while parsing (the response is cut further). */
const MAX_FIELD_CHARS = 4096;
/**
 * Deepest element nesting that is parsed. htmlparser2 keeps its open elements
 * in an array it shifts on every open and close tag, so a page of 2 MiB of
 * unclosed tags would cost quadratic time (seconds of blocked event loop).
 * Parsing stops at this depth and the metadata found until then is used; real
 * pages stay far below it.
 */
const MAX_DEPTH = 512;
/** At most this many Open Graph image candidates are compared (open-graph-scraper: 10). */
const MAX_IMAGES = 10;
/** Longest image URL returned (the editor's URL limit). */
const MAX_IMAGE_URL = 2048;
/** Image extensions open-graph-scraper accepted for the `<img>` fallback. */
const IMAGE_EXTENSIONS = new Set([
  'apng',
  'bmp',
  'gif',
  'ico',
  'cur',
  'jpg',
  'jpeg',
  'jfif',
  'pjpeg',
  'pjp',
  'png',
  'svg',
  'tif',
  'tiff',
  'webp',
]);
/** Elements whose text is never page text. */
const IGNORED_TEXT = new Set(['script', 'style', 'template', 'noscript', 'svg', 'math']);

/** `<meta>` keys (lower case) read as single values; the last one wins. */
const SINGLE_KEYS = new Map([
  ['og:title', 'ogTitle'],
  ['og:description', 'ogDescription'],
  ['og:site_name', 'ogSiteName'],
  ['twitter:title', 'twitterTitle'],
  ['twitter:description', 'twitterDescription'],
  ['dc.title', 'dcTitle'],
  ['dc.description', 'dcDescription'],
]);
/** `<meta>` keys (lower case) collected as lists, in document order. */
const LIST_KEYS = new Map([
  ['og:image', 'ogImage'],
  ['og:image:url', 'ogImageUrl'],
  ['og:image:secure_url', 'ogImageSecureUrl'],
  ['og:image:width', 'ogImageWidth'],
  ['og:image:height', 'ogImageHeight'],
  ['twitter:image', 'twitterImage'],
  ['twitter:image:src', 'twitterImageSrc'],
]);

/**
 * Collapses white space and trims.
 * @param {unknown} value - Text.
 * @returns {string} Clean text ('' for anything that is not a string).
 */
const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/**
 * First non-empty value.
 * @param {...unknown} values - Candidates in priority order.
 * @returns {string} The first clean, non-empty value or ''.
 */
const firstOf = (...values) => {
  for (const value of values) {
    const text = clean(value);
    if (text) return text;
  }
  return '';
};

/**
 * True when a `class` attribute contains the class `name`.
 * @param {string|undefined} classes - Attribute value.
 * @param {string} name - Class name.
 * @returns {boolean} Result.
 */
const hasClass = (classes, name) => typeof classes === 'string' && classes.split(/\s+/).includes(name);

/**
 * Orders Open Graph images like open-graph-scraper: a GIF first, then the
 * largest declared width or height.
 * @param {{ url: string, width?: string, height?: string }} a - Image.
 * @param {{ url: string, width?: string, height?: string }} b - Image.
 * @returns {number} Sort order.
 */
const compareImages = (a, b) => {
  const extension = (url) => (url.match(/\.(\w{2,5})$/)?.[1] || '').toLowerCase();
  const aGif = extension(a.url) === 'gif';
  const bGif = extension(b.url) === 'gif';
  if (aGif !== bGif) return aGif ? -1 : 1;
  const size = (image) => Math.max(Number(image.width) || 0, Number(image.height) || 0);
  return size(b) - size(a);
};

/**
 * Picks the Open Graph image URL (secure_url, else og:image, else og:image:url).
 * @param {Record<string, string[]>} lists - Collected list values.
 * @returns {string} Raw URL or ''.
 */
const pickOpenGraphImage = (lists) => {
  const nonEmpty = (list) => list.some((value) => clean(value));
  let urls = lists.ogImageSecureUrl;
  if (!nonEmpty(urls)) urls = lists.ogImage;
  if (!nonEmpty(urls)) urls = lists.ogImageUrl;
  const images = urls
    .map((url, index) => ({
      url: clean(url),
      width: lists.ogImageWidth[index],
      height: lists.ogImageHeight[index],
    }))
    .filter((image) => image.url)
    .slice(0, MAX_IMAGES)
    .sort(compareImages);
  return images.length > 0 ? images[0].url : '';
};

/**
 * True for an `<img src>` the fallback may use: an absolute http(s) URL whose
 * path ends in an image extension.
 * @param {string} src - Attribute value.
 * @returns {boolean} Result.
 */
const isFallbackImage = (src) => {
  let url;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const extension = url.pathname.split('.').pop() || '';
  return url.pathname.includes('.') && IMAGE_EXTENSIONS.has(extension.toLowerCase());
};

/**
 * Resolves an image URL against the page URL and keeps it only when it is a
 * plain http(s) URL without credentials and at most 2048 characters long.
 * `javascript:`, `data:`, `file:` and other schemes are dropped.
 * @param {string} raw - URL from the page (may be relative).
 * @param {URL|string} base - Final page URL (after redirects).
 * @returns {string} Absolute URL or ''.
 */
const safeImageUrl = (raw, base) => {
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw, base);
  } catch {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  if (url.username || url.password) return '';
  return url.href.length <= MAX_IMAGE_URL ? url.href : '';
};

/**
 * Parses an HTML page and returns its preview metadata.
 * @param {string} html - Untrusted HTML (the caller bounds its size; link previews read at most 2 MiB).
 * @param {URL|string} pageUrl - Final page URL; relative image URLs resolve against it.
 * @returns {{ title: string, description: string, siteName: string, imageUrl: string }}
 *   Clean values; '' where the page has none. `title` is '' when the page has no title at all
 *   (the caller falls back to the host name). `imageUrl` is absolute http(s) or ''.
 */
function extractLinkMetadata(html, pageUrl) {
  const single = {};
  const lists = {};
  for (const name of LIST_KEYS.values()) lists[name] = [];
  const firstMeta = { title: undefined, description: undefined, itempropDescription: undefined };
  const texts = { title: '', postTitle: '', entryTitle: '', h1Link: '', h1: '', description: '' };
  let fallbackImage = '';

  // Open elements, mirrored from the parser's open/close events (htmlparser2 only
  // emits a close event for an element it opened, implied closes included).
  const stack = [];
  // Ignored-text depth and the text captures that are open, by stack depth.
  let ignored = 0;
  const captures = [];
  let titleDone = false;
  let h1TitleDepth = 0;
  let stopped = false;

  const startCapture = (key) => {
    if (captures.some((capture) => capture.key === key)) return;
    captures.push({ key, depth: stack.length });
  };

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        stack.push(name);
        if (stack.length > MAX_DEPTH) {
          stopped = true;
          parser.pause();
          return;
        }
        if (IGNORED_TEXT.has(name)) {
          ignored += 1;
          return;
        }
        if (ignored > 0) return;
        if (name === 'meta') {
          const key = String(attribs.property || attribs.name || '').toLowerCase();
          const content = attribs.content || attribs.value;
          if (key && typeof content === 'string') {
            if (SINGLE_KEYS.has(key)) single[SINGLE_KEYS.get(key)] = content.slice(0, MAX_FIELD_CHARS);
            else if (LIST_KEYS.has(key)) {
              const list = lists[LIST_KEYS.get(key)];
              if (list.length < MAX_IMAGES * 4) list.push(content.slice(0, MAX_IMAGE_URL + 1));
            }
          }
          // open-graph-scraper read only the first of these elements (`$(selector).attr()`).
          const metaName = String(attribs.name || '').toLowerCase();
          if (metaName === 'title' && firstMeta.title === undefined) firstMeta.title = attribs.content || '';
          if (metaName === 'description' && firstMeta.description === undefined)
            firstMeta.description = attribs.content || '';
          if (
            String(attribs.itemprop || '').toLowerCase() === 'description' &&
            firstMeta.itempropDescription === undefined
          )
            firstMeta.itempropDescription = attribs.content || '';
          return;
        }
        if (name === 'title' && !titleDone) startCapture('title');
        if (
          name === 'img' &&
          !fallbackImage &&
          typeof attribs.src === 'string' &&
          isFallbackImage(attribs.src)
        )
          fallbackImage = attribs.src;
        if (hasClass(attribs.class, 'post-title')) startCapture('postTitle');
        if (hasClass(attribs.class, 'entry-title')) startCapture('entryTitle');
        if (attribs.id === 'description') startCapture('description');
        if (
          name === 'h1' &&
          String(attribs.class || '')
            .toLowerCase()
            .includes('title')
        ) {
          startCapture('h1');
          if (h1TitleDepth === 0) h1TitleDepth = stack.length;
        }
        if (name === 'a' && h1TitleDepth > 0) startCapture('h1Link');
      },
      ontext(text) {
        if (ignored > 0 || stopped) return;
        for (const capture of captures) {
          const current = texts[capture.key];
          if (current.length < MAX_FIELD_CHARS) texts[capture.key] = current + text.slice(0, MAX_FIELD_CHARS);
        }
      },
      onclosetag(name) {
        if (stopped) return;
        const depth = stack.length;
        stack.pop();
        if (IGNORED_TEXT.has(name)) {
          ignored = Math.max(0, ignored - 1);
          return;
        }
        for (let index = captures.length - 1; index >= 0; index -= 1) {
          if (captures[index].depth === depth) {
            if (captures[index].key === 'title') titleDone = clean(texts.title) !== '';
            captures.splice(index, 1);
          }
        }
        if (depth === h1TitleDepth) h1TitleDepth = 0;
      },
    },
    { decodeEntities: true }
  );
  parser.write(String(html));
  // A paused parser is dropped: `end()` would resume it.
  if (!stopped) parser.end();

  const imageRaw = firstOf(
    pickOpenGraphImage(lists),
    lists.twitterImage.find((value) => clean(value)),
    lists.twitterImageSrc.find((value) => clean(value)),
    fallbackImage
  );

  return {
    title: firstOf(
      single.ogTitle,
      single.twitterTitle,
      texts.title,
      firstMeta.title,
      texts.postTitle,
      texts.entryTitle,
      texts.h1Link,
      texts.h1,
      single.dcTitle
    ),
    description: firstOf(
      single.ogDescription,
      single.twitterDescription,
      firstMeta.description,
      firstMeta.itempropDescription,
      texts.description,
      single.dcDescription
    ),
    siteName: clean(single.ogSiteName),
    imageUrl: safeImageUrl(imageRaw, pageUrl),
  };
}

module.exports = { extractLinkMetadata };
