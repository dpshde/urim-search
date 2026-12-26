export type WasmInput =
  | WebAssembly.Instance
  | WebAssembly.Module
  | Uint8Array
  | ArrayBuffer
  | Response
  | URL
  | string;

export type BinaryOrTextInput = Uint8Array | ArrayBuffer | Response | URL | string;

export interface SearchOptions {
  /** Active display translation ("BSB" or "KJV"). Default: "BSB". */
  translation?: "BSB" | "KJV" | (string & {});
  /** Maximum number of verse hits to return (1..50). Default: 10. */
  limit?: number;
  /** Disable book/chapter hint extraction. Default: false. */
  ignoreBookHint?: boolean;
}

export interface SearchHit {
  idx: number;
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
  score: number;
  pop: number;
}

export interface SearchResponse {
  ok: boolean;
  error?: string;
  packLoaded: boolean;
  bareBook: boolean;
  bookHint: string[] | null;
  chapterHint: number | null;
  snapped: string[];
  /** Zero-ML QPP-NQC confidence score (higher = stronger genuine Scripture match). */
  confidence: number;
  results: SearchHit[];
}

export interface TokenTrace {
  raw: string;
  stem: string;
  inCorpusVocab: boolean;
  inPackIndex: boolean;
  synonyms: string[];
}

export interface HitExplanation extends SearchHit {
  prominenceTier: number;
  docPrior: number;
  contextGuard: {
    badSpeaker: boolean;
    trapRisk: number;
  };
  matched: {
    bsb: string[];
    kjv: string[];
    packOrBridge: string[];
  };
}

export interface SearchExplanation {
  ok: boolean;
  query: string;
  normalized: string;
  rawTokens: string[];
  contentTokens: string[];
  evaluativeQuestion: boolean;
  bareBook: boolean;
  bookHint: string[] | null;
  chapterHint: number | null;
  verseHint: number | null;
  verseEndHint: number | null;
  snapped: string[];
  confidence: number;
  confidenceBand: "high" | "medium" | "low";
  tokens: TokenTrace[];
  results: HitExplanation[];
}

export interface EngineInfo {
  ok: boolean;
  version: string;
  verseCount: number;
  packLoaded: boolean;
  packVersion: number;
  hasContextGuard: boolean;
  vocabSize: number;
  postingCount: number;
  bundleVersion: string | null;
  packSha256: string | null;
  translations: string[];
}

export interface BookMeta {
  code: string;
  short: string;
  name: string;
  aliases: string[];
  testament: "OT" | "NT" | "DC";
  section: string;
  chapters: number;
  order: number;
}

export interface UrimEngine {
  query(text: string, options?: SearchOptions): SearchResponse;
  search(text: string, options?: SearchOptions): SearchResponse;
  explain(text: string, options?: SearchOptions): SearchExplanation;
  info(): EngineInfo;
  books(): BookMeta[];
  loadBundleText(bundleUtf8: string): EngineInfo;
  loadCorpus(
    tsvOrVerses:
      | string
      | Array<[string, string, string?]>
      | Array<{ ref: string; text?: string; bsb?: string; kjv?: string }>
      | { verses: Array<[string, string, string?]> }
  ): { ok: boolean; verseCount: number };
  loadPack(packJsonOrObj: string | Record<string, unknown>): { ok: boolean; v: number; n: number };
}

export interface CreateSearchOptions {
  wasm?: WasmInput;
  bundle?: BinaryOrTextInput;
}

export interface CreateSearchFromPackOptions {
  corpus?: Parameters<UrimEngine["loadCorpus"]>[0];
  pack?: BinaryOrTextInput | Record<string, unknown>;
  wasm?: WasmInput;
}

export function createSearch(options?: CreateSearchOptions): Promise<UrimEngine>;
export function createSearchFromPack(options?: CreateSearchFromPackOptions): Promise<UrimEngine>;
