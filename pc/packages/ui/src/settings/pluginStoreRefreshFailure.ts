import type { OortyPluginMarketplaceSummary } from "@oorty/shared";

type MarketplaceRefreshFailure = NonNullable<OortyPluginMarketplaceSummary["refreshFailure"]>;

/**
 * 市场刷新失败的分类。
 *
 * agent 把底层错误原样透传（Node 的 `fetch` 在 DNS 失败时只给出 "fetch failed"，
 * ENOTFOUND 之类的 cause 不会进 message）。直接把它渲染给用户只会得到一句
 * 无法行动的 "fetch failed"，所以这里按 message 归类，让 UI 能给出可操作文案。
 */
export type MarketplaceRefreshFailureKind =
  /** 主机不可达：离线、DNS 解析失败、代理或防火墙拦截。自定义 GitHub 源此时仍可用。 */
  | "unreachable"
  /** 端点可达但返回了非 2xx。 */
  | "http"
  /** 本地市场 manifest 损坏或与声明 id 不一致，属于内容问题而不是网络问题。 */
  | "invalid"
  | "unknown";

const UNREACHABLE_PATTERNS = [
  "fetch failed",
  "enotfound",
  "eai_again",
  "econnrefused",
  "econnreset",
  "etimedout",
  "ehostunreach",
  "enetunreach",
  "epipe",
  "getaddrinfo",
  "socket hang up",
  "unable to verify",
  "self signed",
  "self-signed",
  "certificate",
  "proxy",
];

/** 离线/不可达时列出的下一步：DNS、代理、离线环境都能对上，而不是让用户猜。 */
export function classifyMarketplaceRefreshFailure(
  failure: MarketplaceRefreshFailure | undefined,
): MarketplaceRefreshFailureKind {
  if (!failure) return "unknown";
  const message = `${failure.code} ${failure.message}`.toLowerCase();
  if (UNREACHABLE_PATTERNS.some((pattern) => message.includes(pattern))) return "unreachable";
  if (message.includes("failed to fetch marketplace")) return "http";
  if (failure.code === "plugin_marketplace_invalid") return "invalid";
  return "unknown";
}

/** 目录拉不到时是否仍应展示本地缓存目录，而不是"目录为空"。 */
export function isMarketplaceCatalogUnreachable(
  failure: MarketplaceRefreshFailure | undefined,
): boolean {
  const kind = classifyMarketplaceRefreshFailure(failure);
  return kind === "unreachable" || kind === "unknown";
}

/** 取首个处于不可达状态的公开市场，用于在浏览面提示而不是只藏在齿轮弹窗里。 */
export function findUnreachableMarketplace(
  marketplaces: readonly OortyPluginMarketplaceSummary[],
): OortyPluginMarketplaceSummary | undefined {
  return marketplaces.find((marketplace) => marketplace.refreshFailure && isMarketplaceCatalogUnreachable(marketplace.refreshFailure));
}