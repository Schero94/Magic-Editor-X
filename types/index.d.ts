/**
 * Types of a stored Magic Editor X field value (`magic-editor-x/types`).
 *
 * They match the JSON Schema `magic-editor-x/schema` and the server's
 * sanitising policy. Strings marked `InlineHtml` contain inline HTML limited to
 * b, strong, i, em, u, s, mark, code, a, br, span, sub and sup; render them
 * with `magic-editor-x/render` or your own sanitiser, never as trusted HTML.
 */

/** Inline HTML (see the file header). */
export type InlineHtml = string;
/** http(s), mailto, tel or site-relative URL; '' when the stored URL was not allowed. */
export type Url = string;

export interface MagicEditorXTunes {
  alignmentTune?: { alignment: 'left' | 'center' | 'right' | 'justify' };
  textVariant?: '' | 'call-out' | 'citation' | 'details';
  indentTune?: { indentLevel: number };
  /** 2.21: Magic Agentic Web hints (descriptive; the receiving assistant decides). */
  agenticTune?: {
    presentation?:
      | 'table'
      | 'comparison'
      | 'chart'
      | 'pricing_table'
      | 'timeline'
      | 'list'
      | 'gallery'
      | 'card'
      | 'action_link'
      | 'text';
    action?:
      | 'learn_more'
      | 'visit_website'
      | 'buy'
      | 'book'
      | 'download'
      | 'contact'
      | 'use_tool'
      | 'subscribe'
      | 'register';
  };
}

export type ListCounterType = 'numeric' | 'lower-roman' | 'upper-roman' | 'lower-alpha' | 'upper-alpha';

export interface ListItem {
  content: InlineHtml;
  meta?: { checked?: boolean; start?: number; counterType?: ListCounterType };
  items: Array<ListItem | InlineHtml>;
}

export interface ParagraphData {
  text: InlineHtml;
}
export interface HeaderData {
  text: InlineHtml;
  level: 1 | 2 | 3 | 4 | 5 | 6;
}
export interface QuoteData {
  text: InlineHtml;
  caption: InlineHtml;
  alignment: 'left' | 'center';
}
export interface ListData {
  style: 'ordered' | 'unordered' | 'checklist';
  items: Array<ListItem | InlineHtml>;
  meta?: { start?: number; counterType?: ListCounterType };
}
export interface ChecklistData {
  items: Array<{ text: InlineHtml; checked: boolean }>;
}
export interface WarningData {
  title: InlineHtml;
  message: InlineHtml;
}
export interface AlertData {
  type: 'primary' | 'secondary' | 'info' | 'success' | 'warning' | 'danger' | 'light' | 'dark';
  align: 'left' | 'center' | 'right';
  message: InlineHtml;
}
export interface ToggleData {
  text: InlineHtml;
  status: 'open' | 'closed';
  fk?: string;
  /** Number of blocks right after the toggle that form its content. */
  items: number;
}
export interface CodeData {
  code: string;
}
export interface CodeFlaskData {
  code: string;
  language: string;
  showlinenumbers?: boolean;
  /** File name label shown above the code (plain text, max 200 characters; 2.4). */
  filename?: string;
}
export interface RawData {
  /** Raw HTML, sanitised or emptied according to the server's `rawHtml` option. */
  html: string;
}
/** A merged table cell (2.4): anchor (top left) cell and size. */
export interface TableMerge {
  row: number;
  col: number;
  rowspan: number;
  colspan: number;
}
export type TableAlign = 'left' | 'center' | 'right';
export interface TableData {
  /** The first row is a header row. */
  withHeadings: boolean;
  stretched: boolean;
  /** Rows of cells. With `merges` the grid is rectangular and covered cells are ''. */
  content: InlineHtml[][];
  /** 2.4: the first column is a header column (only stored when true). */
  headerColumn?: boolean;
  /** 2.4: alignment per column (null = not set). */
  align?: Array<TableAlign | null>;
  /** 2.4: merged cells (inside the grid, never overlapping, never from the header row into the body). */
  merges?: TableMerge[];
  /** 2.4: caption (only stored when not empty). */
  caption?: InlineHtml;
}
export interface MediaFormat {
  url: Url;
  width?: number;
  height?: number;
  [key: string]: unknown;
}
export interface ImageFile {
  url: Url;
  /** Media Library file id. */
  id?: number | string;
  documentId?: string;
  alt?: string;
  mime?: string;
  name?: string;
  hash?: string;
  ext?: string;
  width?: number;
  height?: number;
  size?: number;
  formats?: Record<string, MediaFormat>;
}
/**
 * Focal point of an image in 0..1 (two decimals) from the top left corner.
 * Media Library formats are resized, not cropped, so it applies to every format.
 */
export interface FocalPoint {
  x: number;
  y: number;
}
export interface ImageData {
  file: ImageFile;
  caption: InlineHtml;
  withBorder: boolean;
  withBackground: boolean;
  stretched: boolean;
  /** True when the image is decorative (rendered with an empty alt). */
  decorative?: boolean;
  focalPoint?: FocalPoint;
}
export interface SimpleImageData {
  url: Url;
  caption: InlineHtml;
  withBorder: boolean;
  withBackground: boolean;
  stretched: boolean;
  /** Alternative text. */
  alt?: string;
  /** True when the image is decorative (rendered with an empty alt). */
  decorative?: boolean;
}
export interface GalleryImage {
  /** Media Library image; `alt` is the alternative text of this image. */
  file: ImageFile;
  caption: InlineHtml;
  /** True when the image is decorative (rendered with an empty alt). */
  decorative?: boolean;
  focalPoint?: FocalPoint;
}
export interface GalleryData {
  /** At most 50 images. */
  images: GalleryImage[];
  /** Layout hint for frontends. */
  layout: 'grid' | 'carousel';
  /** Columns of the grid layout (1 to 6, hint). */
  columns: number;
  caption: InlineHtml;
  /**
   * Built-in block marker (2.3 writes 1). Tells the built-in block apart from a
   * custom block created before 2.3 under the same name, whose data is kept as is.
   */
  _mex: number;
}
/** Media Library file of a video, audio or text track. */
export interface MediaFile {
  url: Url;
  id?: number | string;
  documentId?: string;
  mime?: string;
  name?: string;
  hash?: string;
  ext?: string;
  width?: number;
  height?: number;
  size?: number;
}
/** WebVTT text track from the Media Library. */
export interface MediaTrack {
  file: MediaFile;
  kind: 'captions' | 'subtitles' | 'descriptions' | 'chapters';
  /** BCP 47 language tag or ''. */
  srclang: string;
  label: string;
  /** At most one track per block is the default. */
  default?: boolean;
}
export interface VideoData {
  /** Media Library video (`video/*`). */
  file: MediaFile;
  /** Media Library image shown before playback. */
  poster?: ImageFile;
  title: string;
  caption: InlineHtml;
  loop: boolean;
  muted: boolean;
  /** At most 8 tracks. */
  tracks: MediaTrack[];
  /**
   * Built-in block marker (2.3 writes 1). Tells the built-in block apart from a
   * custom block created before 2.3 under the same name, whose data is kept as is.
   */
  _mex: number;
}
export interface AudioData {
  /** Media Library audio (`audio/*`). */
  file: MediaFile;
  title: string;
  caption: InlineHtml;
  loop: boolean;
  /** At most 8 tracks. */
  tracks: MediaTrack[];
  /**
   * Built-in block marker (2.3 writes 1). Tells the built-in block apart from a
   * custom block created before 2.3 under the same name, whose data is kept as is.
   */
  _mex: number;
}
export interface LinkToolData {
  link: Url;
  meta: { title: string; description: string; site_name?: string; image?: { url: Url } };
}
export interface AttachesData {
  file: {
    url: Url;
    /** Media Library file id (2.5). */
    id?: number | string;
    documentId?: string;
    name?: string;
    extension?: string;
    size?: number;
    title?: string;
  };
  title: string;
}
export interface EmbedData {
  service: string;
  source: Url;
  embed: Url;
  width?: number;
  height?: number;
  caption: InlineHtml;
}
export interface PersonalityData {
  name: string;
  description: string;
  link: Url;
  photo: Url;
}
export interface ButtonData {
  text: string;
  link: Url;
  style: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
  openInNewTab: boolean;
}
export type DelimiterData = Record<string, never>;
/** Paywall break (2.20): the free preview ends here. No settings; the built-in marker only. */
export interface PaywallData {
  _mex: number;
  /** 2.21: id of the offer shown to callers without access (config `paywall.offers`). */
  offer?: string;
}
/**
 * Sponsored content (2.23): a disclosed advertisement. Rendered only while `status` is `active` and
 * the render time is inside `startsAt`/`endsAt`; every output starts with the disclosure. Budgets,
 * targeting and billing are not part of the block.
 */
export interface SponsoredData {
  _mex: number;
  /** Public campaign id ('' for none). */
  campaignId: string;
  /** Who pays for the placement (required to render). */
  advertiser: string;
  advertiserUrl: Url;
  /** Brand shown when it differs from the advertiser ('' for none). */
  sponsor: string;
  /** Disclosure label ('' renders "Sponsored"). */
  disclosure: string;
  /** Public headline (required to render). */
  headline: string;
  description: string;
  /** Product or service name ('' for none). */
  product: string;
  /** Landing page; rendered with rel="sponsored". */
  url: Url;
  /** Call to action ('' renders "Learn more"). */
  cta: string;
  image?: { url: Url; alt: string };
  /** Optional public price (decimal string, rendered in integer minor units). */
  offer?: {
    amount: string;
    currency: string;
    billingModel: 'one_time' | 'subscription';
    interval?: 'day' | 'week' | 'month' | 'year';
  };
  language: string;
  categories: string[];
  topics: string[];
  /** ISO 8601 start ('' for none). */
  startsAt: string;
  /** ISO 8601 end ('' for none). */
  endsAt: string;
  status: 'active' | 'inactive';
  affiliate: boolean;
  affiliateDisclosure: string;
  termsUrl: Url;
}
/** Table of contents: entries are built from the headings when the content is rendered. */
export interface TocData {
  /** Plain-text title ('' for none). */
  title: string;
  /** Lowest heading level listed (1 to 6, at most `maxLevel`). */
  minLevel: number;
  /** Highest heading level listed (1 to 6). */
  maxLevel: number;
  style: 'ordered' | 'unordered';
  /**
   * Built-in block marker (2.3 writes 1). Tells the built-in block apart from a
   * custom block created before 2.3 under the same name, whose data is kept as is.
   */
  _mex: number;
}

/**
 * Synced block (2.3): a reference to shared content (a Settings > Templates
 * source of kind `synced`). Only the reference is stored; `?mex=` output,
 * GraphQL `…Rendered`/`…Resolved` and the renderers (`options.synced`) expand it.
 */
export interface SyncedData {
  /** documentId of the source ('' when invalid). */
  ref: string;
  /**
   * Built-in block marker (2.3 writes 1). Tells the built-in block apart from a
   * custom block created before 2.3 under the same name, whose data is kept as is.
   */
  _mex: number;
}

/**
 * Math block (2.4): only the TeX source is stored. Renderers output MathML with
 * the `math` render option (for example `renderMath` from `magic-editor-x/math`),
 * else the source between `\\[ \\]` delimiters. Inline math is stored in inline
 * HTML as `<span data-mex-math="true">TeX</span>`; footnotes as
 * `<sup data-mex-footnote="id" data-mex-note="note HTML">n</sup>`.
 */
export interface MathData {
  /** TeX source (at most 10000 characters). */
  tex: string;
  /** Display style (default true); false renders the formula in text style. */
  display: boolean;
  /** Built-in block marker (2.4 writes 1); a custom block named `math` from before 2.4 has none. */
  _mex: number;
}

/**
 * Component block (2.6): a Content-Type Builder component with scalar
 * attributes (string, text, richtext, email, enumeration, date, datetime,
 * time, integer, biginteger, float, decimal, boolean). Values are plain text,
 * numbers and booleans, checked against the current component schema on save.
 * Renderers output nothing unless the site passes `componentBlocks[uid]`.
 */
export interface ComponentData {
  /** Component uid (`category.name`); '' when invalid. */
  uid: string;
  /** Attribute values; attributes without a value are left out. */
  values: Record<string, string | number | boolean>;
  /** Built-in block marker (2.6 writes 1; also the shape version). */
  _mex: number;
}

/** Item of a column (2.6). Ids are unique inside the block and stay the same while it is edited. */
export interface ColumnItem {
  /** Item id (`/^[A-Za-z0-9_-]{1,32}$/`). */
  id: string;
  /** Item kind. Consecutive `list` items of one style render as one list. */
  type: 'paragraph' | 'heading' | 'list';
  /** Inline HTML. */
  text: string;
  /** Heading level 1-6 (heading items only, default 3). */
  level?: number;
  /** List style (list items only). */
  style?: 'unordered' | 'ordered';
}

/** One column (2.6). */
export interface Column {
  /** Column id (`/^[A-Za-z0-9_-]{1,32}$/`). */
  id: string;
  /** At most 50 items. */
  items: ColumnItem[];
}

/** Columns block (2.6): 2 to 4 columns of simple items, no nested blocks. */
export interface ColumnsData {
  /** Columns in reading order (2-4). */
  columns: Column[];
  /** Width preset; omitted = equal. `wide-center` needs 3 columns; 4 columns are always equal. */
  layout?: 'wide-left' | 'wide-center' | 'wide-right';
  /** Space between the columns; omitted = medium. */
  gap?: 'small' | 'large';
  /** Vertical alignment; omitted = top. */
  valign?: 'center' | 'bottom';
  /** Built-in block marker (2.6 writes 1); a custom block named `columns` from before 2.6 has none. */
  _mex: number;
}

/** Data per built-in block type. */
export interface BlockDataMap {
  paragraph: ParagraphData;
  header: HeaderData;
  quote: QuoteData;
  list: ListData;
  checklist: ChecklistData;
  warning: WarningData;
  alert: AlertData;
  toggle: ToggleData;
  code: CodeData;
  codeFlask: CodeFlaskData;
  raw: RawData;
  table: TableData;
  image: ImageData;
  simpleImage: SimpleImageData;
  gallery: GalleryData;
  video: VideoData;
  audio: AudioData;
  linkTool: LinkToolData;
  attaches: AttachesData;
  embed: EmbedData;
  personality: PersonalityData;
  button: ButtonData;
  delimiter: DelimiterData;
  paywall: PaywallData;
  sponsored: SponsoredData;
  toc: TocData;
  synced: SyncedData;
  math: MathData;
  component: ComponentData;
  columns: ColumnsData;
}

export type BuiltInBlockType = keyof BlockDataMap;

/** A built-in block, discriminated by `type`. */
export type BuiltInBlock = {
  [T in BuiltInBlockType]: { id: string; type: T; data: BlockDataMap[T]; tunes?: MagicEditorXTunes };
}[BuiltInBlockType];

/** A custom block defined in Settings > Magic Editor X > Custom blocks. */
export interface CustomBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  tunes?: MagicEditorXTunes;
}

export type MagicEditorXBlock = BuiltInBlock | CustomBlock;

/** Stored value of a Magic Editor X field (`null` when empty). */
export interface MagicEditorXData {
  time: number;
  blocks: MagicEditorXBlock[];
  version: string;
  /**
   * Since 2.4: stable identity of a value inside a repeatable component or dynamic zone
   * (16-32 URL-safe characters, set by the server on save). Renderers ignore it.
   */
  fieldKey?: string;
  /** Since 2.30: how AI contributed to the text (only where `provenance.enabled` is on). */
  provenance?: {
    origin: 'human' | 'ai-assisted' | 'ai-generated';
    editoriallyReviewed: boolean;
    reviewedAt?: string;
    updatedAt?: string;
    updatedBy?: 'editor' | 'ai' | 'agent';
  };
}

export type MagicEditorXValue = MagicEditorXData | null;

export type {
  RenderOptions,
  InternalLinkRef,
  RenderBlock,
  HtmlHelpers,
  RenderNode,
  RenderElementNode,
  RenderTextNode,
  RenderRawNode,
  CodeRenderOptions,
  OverrideResult,
  renderHtml,
  renderTree,
  renderText,
  renderMarkdown,
} from './render.js';
