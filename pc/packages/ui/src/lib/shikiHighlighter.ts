import type {
  BundledLanguage,
  BundledTheme,
  HighlighterGeneric,
  ThemedToken,
} from "shiki/bundle/web";
import { bundledLanguages, bundledLanguagesInfo, createHighlighter } from "shiki/bundle/web";
import { logger } from "../logger.js";
import { uiMemoryDiagnosticsRegistry } from "./memoryDiagnostics.js";

// @pierre/diffs 会导入根入口 "shiki"；把兼容出口收敛到 Web bundle，避免再次输出完整语言表。
export * from "shiki/bundle/web";
export { createJavaScriptRegexEngine } from "shiki/engine/javascript";
export { createOnigurumaEngine } from "shiki/engine/oniguruma";

export interface TokenizedCode {
  tokens: ThemedToken[][];
  fg: string;
  bg: string;
}

type ExtraLanguage = "go" | "rust" | "toml";
type SupportedLanguage = BundledLanguage | ExtraLanguage;

const EXTRA_BUNDLED_LANGUAGES = new Set<ExtraLanguage>(["go", "rust", "toml"]);
const EXTRA_LANGUAGE_ALIASES = new Map<string, ExtraLanguage>([["rs", "rust"]]);
const bundledLanguageIds = new Set<string>([
  ...Object.keys(bundledLanguages),
  ...EXTRA_BUNDLED_LANGUAGES,
]);
const bundledLanguageAliases = new Map<string, SupportedLanguage>([
  ...bundledLanguagesInfo.flatMap((info) =>
    (info.aliases ?? []).map((alias) => [alias, info.id as SupportedLanguage] as const),
  ),
  ...EXTRA_LANGUAGE_ALIASES,
]);
const FALLBACK_CODE_LANGUAGE = "text" as BundledLanguage;
const PLAIN_TEXT_CODE_LANGUAGES = new Set([
  "",
  "text",
  "txt",
  "plain",
  "plaintext",
  "log",
  "output",
]);

export function shouldUseSyntaxHighlighting(language: string): boolean {
  const candidate = language.trim().toLowerCase();
  if (PLAIN_TEXT_CODE_LANGUAGES.has(candidate)) {
    return false;
  }

  return bundledLanguageIds.has(candidate) || bundledLanguageAliases.has(candidate);
}

function normalizeCodeLanguage(language: string): SupportedLanguage {
  const candidate = language.trim().toLowerCase();
  if (!candidate) {
    return FALLBACK_CODE_LANGUAGE;
  }

  const alias = bundledLanguageAliases.get(candidate);
  if (alias && bundledLanguageIds.has(alias)) {
    return alias;
  }

  if (bundledLanguageIds.has(candidate)) {
    return candidate as SupportedLanguage;
  }

  return FALLBACK_CODE_LANGUAGE;
}

export const MAX_TOKEN_CACHE_ENTRIES = 256;
export const MAX_TOKEN_CACHE_BYTES = 8 * 1024 * 1024;

interface CachedTokenEntry {
  value: TokenizedCode;
  bytes: number;
}

export function estimateTokenizedCodeBytes(tokenized: TokenizedCode): number {
  let bytes = 128 + (tokenized.fg.length + tokenized.bg.length) * 2;
  for (const line of tokenized.tokens) {
    bytes += 32;
    for (const token of line) {
      bytes += 64 + token.content.length * 2 + (token.color ? token.color.length * 2 : 0);
    }
  }
  return bytes;
}

export class ShikiTokensLruCache {
  private readonly entries = new Map<string, CachedTokenEntry>();
  private bytes = 0;

  constructor(
    private readonly maxEntries = MAX_TOKEN_CACHE_ENTRIES,
    private readonly maxBytes = MAX_TOKEN_CACHE_BYTES,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get totalBytes(): number {
    return this.bytes;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  keys(): IterableIterator<string> {
    return this.entries.keys();
  }

  get(key: string): TokenizedCode | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    // 真 LRU：命中时移到 Map 尾部（最近使用）
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: TokenizedCode): boolean {
    const entryBytes = estimateTokenizedCodeBytes(value);
    const existing = this.entries.get(key);
    if (existing) {
      this.bytes -= existing.bytes;
      this.entries.delete(key);
    }

    if (this.maxEntries <= 0 || entryBytes > this.maxBytes) {
      return false;
    }

    while (
      this.entries.size >= this.maxEntries ||
      (this.entries.size > 0 && this.bytes + entryBytes > this.maxBytes)
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const oldestEntry = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldestEntry) {
        this.bytes -= oldestEntry.bytes;
      }
    }

    this.entries.set(key, { value, bytes: entryBytes });
    this.bytes += entryBytes;
    return true;
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }
}

export function fnv1aHex(code: string): string {
  // 64-bit FNV-1a offset basis: 0xcbf29ce484222325, prime: 0x00000100_000001b3
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let i = 0; i < code.length; i += 1) {
    lo = (lo ^ code.charCodeAt(i)) >>> 0;
    const t0 = (lo & 0xffff) * 0x1b3;
    const t1 = (lo >>> 16) * 0x1b3 + (t0 >>> 16);
    const nextLo = (((t1 & 0xffff) << 16) | (t0 & 0xffff)) >>> 0;
    const nextHi = (Math.imul(hi, 0x1b3) + Math.imul(lo, 0x100) + (t1 >>> 16)) >>> 0;
    hi = nextHi;
    lo = nextLo;
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
}

const highlighterCache = new Map<
  string,
  Promise<HighlighterGeneric<BundledLanguage, BundledTheme>>
>();
const tokensCache = new ShikiTokensLruCache();
const subscribers = new Map<string, Set<(result: TokenizedCode) => void>>();
// 内存诊断计数器：记录有界 LRU 缓存条数与 highlighter 实例数。
uiMemoryDiagnosticsRegistry.register("shiki", () => ({
  tokensCache: tokensCache.size,
  highlighters: highlighterCache.size,
}));

const getResolvedCodeTheme = (theme?: BundledTheme): BundledTheme => {
  if (theme) {
    return theme;
  }

  if (typeof document !== "undefined" && document.documentElement.classList.contains("dark")) {
    return "github-dark";
  }

  return "github-light";
};

export const getCodeTokensCacheKey = (
  code: string,
  language: SupportedLanguage,
  theme: BundledTheme,
) => `${theme}:${language}:${code.length}:${fnv1aHex(code)}`;

// Web bundle 不含 Rust/Go/TOML；按需加载这三个 grammar，避免恢复完整 Shiki bundle。
const extraLanguageLoaders = {
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rs.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
};

const isExtraLanguage = (language: SupportedLanguage): language is ExtraLanguage =>
  EXTRA_BUNDLED_LANGUAGES.has(language as ExtraLanguage);

const createExtraLanguageHighlighter = async (
  language: ExtraLanguage,
  theme: BundledTheme,
): Promise<HighlighterGeneric<BundledLanguage, BundledTheme>> => {
  const highlighter = await createHighlighter({
    langs: ["text" as BundledLanguage],
    themes: [theme],
  });
  const languageModule = await extraLanguageLoaders[language]();
  await highlighter.loadLanguage(languageModule.default);
  return highlighter;
};

const getHighlighter = (
  language: SupportedLanguage,
  theme: BundledTheme,
): Promise<HighlighterGeneric<BundledLanguage, BundledTheme>> => {
  const cacheKey = `${theme}:${language}`;
  const cached = highlighterCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const highlighterPromise = isExtraLanguage(language)
    ? createExtraLanguageHighlighter(language, theme)
    : createHighlighter({
        langs: [language],
        themes: [theme],
      });

  highlighterCache.set(cacheKey, highlighterPromise);
  return highlighterPromise;
};

const createRawCodeTokens = (code: string): TokenizedCode => ({
  bg: "transparent",
  fg: "inherit",
  tokens: code.split("\n").map((line) =>
    line === ""
      ? []
      : [
          {
            color: "inherit",
            content: line,
          } as ThemedToken,
        ],
  ),
});

// 带缓存的异步高亮入口；React 组件只应在 effect 中调用。
export const highlightCode = (
  code: string,
  language: string,
  theme?: BundledTheme,
  // oxlint-disable-next-line eslint-plugin-promise(prefer-await-to-callbacks)
  callback?: (result: TokenizedCode) => void,
): TokenizedCode | null => {
  if (!shouldUseSyntaxHighlighting(language)) {
    // 文本/日志代码块没有语法高亮收益，却会在聊天流式渲染和历史恢复时进入
    // Shiki 的异步状态机。之前修掉了 render 阶段 setState，但这条纯文本路径仍可能把
    // CodeViewer 拖进 React #185；这里直接返回 raw tokens，避免启动高亮副作用。
    return createRawCodeTokens(code);
  }

  const resolvedTheme = getResolvedCodeTheme(theme);
  const resolvedLanguage = normalizeCodeLanguage(language);
  const tokensCacheKey = getCodeTokensCacheKey(code, resolvedLanguage, resolvedTheme);

  const cached = tokensCache.get(tokensCacheKey);
  if (cached) {
    // 缓存命中时也需要通知 effect，但不能同步触发 setState。
    // 历史消息恢复时大量代码块会在同一次提交后挂载；同步 callback 会把 cache-hit 变成嵌套更新，
    // 和 Streamdown 的重渲染叠在一起时容易触发 React #185。推迟到微任务后再交给幂等 setter。
    if (callback) {
      queueMicrotask(() => callback(cached));
    }
    return cached;
  }

  if (callback) {
    if (!subscribers.has(tokensCacheKey)) {
      subscribers.set(tokensCacheKey, new Set());
    }
    subscribers.get(tokensCacheKey)?.add(callback);
  }

  getHighlighter(resolvedLanguage, resolvedTheme)
    // oxlint-disable-next-line eslint-plugin-promise(prefer-await-to-then)
    .then((highlighter) => {
      const availableLangs = highlighter.getLoadedLanguages();
      const langToUse = availableLangs.includes(resolvedLanguage as BundledLanguage)
        ? (resolvedLanguage as BundledLanguage)
        : FALLBACK_CODE_LANGUAGE;

      const result = highlighter.codeToTokens(code, {
        lang: langToUse,
        theme: resolvedTheme,
      });

      const tokenized: TokenizedCode = {
        bg: "transparent",
        fg: result.fg ?? "inherit",
        tokens: result.tokens,
      };

      tokensCache.set(tokensCacheKey, tokenized);

      const subs = subscribers.get(tokensCacheKey);
      if (subs) {
        for (const sub of subs) {
          sub(tokenized);
        }
      }
      subscribers.delete(tokensCacheKey);
    })
    // oxlint-disable-next-line eslint-plugin-promise(prefer-await-to-then), eslint-plugin-promise(prefer-await-to-callbacks)
    .catch((error) => {
      // Shiki 加载或 tokenize 失败，组件会停留在无高亮的 rawTokens 状态。
      logger.error(
        `[ShikiHighlighter] 代码高亮失败: language=${resolvedLanguage}, theme=${resolvedTheme}`,
        error,
      );
      subscribers.delete(tokensCacheKey);
    });

  return null;
};
