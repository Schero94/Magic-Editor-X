/**
 * Types of `magic-editor-x/webmcp` (2.28): WebMCP tools for the article a reader has open.
 * Browser only. WebMCP is a Draft Community Group Report (https://webmachinelearning.github.io/webmcp/);
 * the browser types of `document.modelContext` come from `webmcp-types`, not from this package.
 */

/// <reference lib="dom" />

import type { MawDocument } from './agentic.js';

/** The WebMCP draft this module follows. */
export const WEBMCP_SPEC: Readonly<{ url: string; status: string; checked: string }>;

/** Tool names (before the optional `prefix`). */
export const WEBMCP_TOOLS: Readonly<{
  readArticle: 'read-article';
  listOffers: 'list-offers';
  listLinks: 'list-links';
  showLink: 'show-link';
  searchArticles: 'search-articles';
  listSections: 'list-sections';
}>;
export type WebMcpToolKey = keyof typeof WEBMCP_TOOLS;

/** Default tool titles (browsers show them in their own UI). */
export const DEFAULT_WEBMCP_TITLES: Readonly<Record<WebMcpToolKey, string>>;

/** Notes written into tool answers (plain text). */
export interface WebMcpLabels {
  /** On every answer of a page with paid placements. */
  sponsoredNote: string;
  /** On `read-article` of a paywalled article (the answer is its free preview). */
  previewNote: string;
  /** On `list-offers`. */
  offersNote: string;
  /** On `show-link` when the link was focused. */
  shownNote: string;
  /** On `show-link` when the link is not on the page. */
  notShownNote: string;
}
export const DEFAULT_WEBMCP_LABELS: Readonly<WebMcpLabels>;

/** Default characters per part of `read-article`. */
export const DEFAULT_PART_SIZE: 1200;

/** Annotations of the tools (only names the WebMCP draft defines). */
export interface WebMcpToolAnnotations {
  readOnlyHint: boolean;
  untrustedContentHint: boolean;
  consequentialHint: false;
}

/** A problem the agent can act on; tools answer with it instead of throwing. */
export interface WebMcpToolError {
  error: {
    code: 'invalid_input' | 'unknown_link' | 'cancelled' | 'failed' | 'unavailable';
    message: string;
  };
}

/** The sponsorship disclosure that every answer of a page with paid placements carries. */
export interface WebMcpSponsorshipDisclosure {
  /** On every answer of a page with paid placements; single paid items carry `sponsored: true`. */
  advertising?: {
    note: string;
    placements: Array<{ disclosure: string; advertiser: string; affiliate?: true }>;
  };
  /** 2.30: on every answer of an article whose MAW document carries the publisher's AI provenance. */
  provenance?: {
    origin: 'human' | 'ai-assisted' | 'ai-generated';
    editoriallyReviewed: boolean;
    reviewedAt?: string;
    /** The visible label, when the site shows one. */
    label?: string;
  };
}

/** A tool definition (a WebMCP `ModelContextTool`), ready for `document.modelContext.registerTool()`. */
export interface WebMcpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: object;
  annotations: WebMcpToolAnnotations;
  execute(
    input: Record<string, unknown> | undefined,
    options?: { signal?: AbortSignal }
  ): Promise<Record<string, unknown>>;
}

/** Options of both kinds of tools. */
export interface WebMcpCommonOptions {
  /** Prepended to every tool name (up to 15 of `A-Z a-z 0-9 _ . -`), for pages with several tool sets. */
  prefix?: string;
  /** Tool titles in the page's language. */
  titles?: Partial<Record<WebMcpToolKey, string>>;
  /** Notes in the page's language. */
  labels?: Partial<WebMcpLabels>;
  /** Sets `untrustedContentHint` on the read tools (pages with user-generated content). */
  untrustedContent?: boolean;
  /** The DOM document (default: the global `document`). */
  root?: Document;
}

/** Options of the article tools. */
export interface WebMcpToolOptions extends WebMcpCommonOptions {
  /** Characters per part of `read-article` (300 to 20,000, default 1,200). */
  partSize?: number;
  /** Default format of `read-article` (default `markdown`). */
  format?: 'markdown' | 'text';
  /** Turns single tools off; `read-article` is always there. */
  tools?: { listOffers?: boolean; listLinks?: boolean; showLink?: boolean };
}

/** Options of a registration. */
export interface WebMcpRegisterOptions {
  /** Aborting it unregisters the tools (single-page app navigation, unmount). */
  signal?: AbortSignal;
  /** https origins (or http on a local host) of cross-origin frames that may see the tools; default none. */
  exposedTo?: string[];
}

export interface RegisterWebMcpToolsOptions extends WebMcpToolOptions, WebMcpRegisterOptions {
  /** The MAW 1.0 document the page rendered for this reader. */
  document: MawDocument | Record<string, unknown>;
}

export type WebMcpStatus = 'registered' | 'unsupported' | 'not-allowed' | 'aborted' | 'invalid' | 'failed';

/** Result of a registration; the functions never throw. */
export interface WebMcpRegistration {
  status: WebMcpStatus;
  /** Names of the registered tools (empty unless `registered`). */
  tools: string[];
  /** With `invalid`: what was wrong. */
  problem?: 'document' | 'options' | 'exposedTo' | 'no_tools';
  /** With `failed` or `not-allowed`: the name of the browser's error. */
  error?: string;
}

/** An endpoint of a site tool: a same-origin `{ url }`, or a function that returns the items. */
export type WebMcpSiteEndpoint =
  | { url: string }
  | ((params: { q?: string; limit?: number; signal?: AbortSignal }) => unknown | Promise<unknown>);

export interface WebMcpSiteOptions extends WebMcpCommonOptions, WebMcpRegisterOptions {
  /** `search-articles`: `{ url }` gets `?q=<query>&limit=<n>`; the answer is `{ items: [...] }` or a list. */
  search?: WebMcpSiteEndpoint;
  /** `list-sections`: the answer is `{ items: [...] }` or a list. */
  sections?: WebMcpSiteEndpoint;
  /** Extra hosts whose links results may contain (default: the page's origin only). */
  hosts?: string[];
  /** `fetch` implementation (default: the global one). */
  fetch?: typeof fetch;
}

/** Whether WebMCP can be used in a document. */
export function webMcpAvailability(root?: Document): 'available' | 'not-allowed' | 'unsupported';
/**
 * Reads a MAW document embedded as `<script type="application/json">` (default `#mex-agentic`).
 * The value is parsed, not validated: the tool builders check it.
 */
export function readAgenticDocument(
  target?: string | Element,
  root?: Document
): Record<string, unknown> | null;
/** Splits text into parts at paragraph, line or word boundaries. */
export function splitParts(text: string, size?: number): string[];
/** Checks an input against a tool's flat input schema; a message, or null when valid. */
export function checkToolInput(schema: object, input: unknown): string | null;
/** The article tools of a MAW document, without registering them; null for an invalid document or option. */
export function webMcpArticleTools(doc: unknown, options?: WebMcpToolOptions): WebMcpToolDefinition[] | null;
/** Registers the article tools (`read-article`, `list-offers`, `list-links`, `show-link`). */
export function registerWebMcpTools(options: RegisterWebMcpToolsOptions): Promise<WebMcpRegistration>;
/** The site tools as definitions, without registering them; null for an invalid option. */
export function webMcpSiteTools(options?: WebMcpSiteOptions): WebMcpToolDefinition[] | null;
/** Registers the site tools (`search-articles`, `list-sections`). */
export function registerSiteTools(options?: WebMcpSiteOptions): Promise<WebMcpRegistration>;
