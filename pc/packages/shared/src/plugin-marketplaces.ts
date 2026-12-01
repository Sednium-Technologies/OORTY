export interface DefaultPluginMarketplace {
  id: string;
  source: string;
  name: string;
  description: string;
  pluginCount: number;
  lastUpdated?: string;
}

export const OORTY_OFFICIAL_PLUGIN_MARKETPLACE_ID = "oorty-plugins-official";

/** Settings 三类资源发现共用；Bootstrap 单测与官方 definition 的 defaultEnabled 机械对照。 */
export const DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS: ReadonlySet<string> = new Set([
  "browser-use@oorty-plugins-official",
  "image-search@oorty-plugins-official",
  "documents@oorty-plugins-official",
  "pdf@oorty-plugins-official",
  "presentations@oorty-plugins-official",
  "spreadsheets@oorty-plugins-official",
  // node_repl 宿主：不进市场、不对用户露出，也不贡献任何 skill/command/subagent，但必须
  // 始终可用 —— node_repl 的注册门禁是「Browser Use 或 Computer Use 任一启用」，宿主自己
  // 不参与那个判断。Browser Use 默认开着，宿主若默认关就等于它上来就没有宿主。
  "node-repl-host@oorty-plugins-official",
  "skill-creator@oorty-plugins-official",
  "plugin-creator@oorty-plugins-official",
  "oorty-guide@oorty-plugins-official",
  // 电脑控制回退为默认关闭，故 computer-use 不在此名单内。
  // 该集合必须与 official-plugin-definitions.ts 里标了 defaultEnabled 的插件逐一对应，
  // bootstrap 的「Settings 默认启用集合与 CLI 的官方插件声明一致」单测机械对照两者。
]);

export const MCP_COMMUNITY_PLUGIN_MARKETPLACE_ID = "mcp-community-marketplace";
export const COMMUNITY_SKILLS_MARKETPLACE_ID = "community-skills-marketplace";
export const ANTIGRAVITY_SKILLS_MARKETPLACE_ID = COMMUNITY_SKILLS_MARKETPLACE_ID;

export const DEFAULT_PLUGIN_MARKETPLACES: DefaultPluginMarketplace[] = [
  {
    // 保留历史 canonical id 以兼容已安装插件；用户可见名称和说明属于 Oorty 免费市场。
    id: OORTY_OFFICIAL_PLUGIN_MARKETPLACE_ID,
    source: "https://oorty.sednium.com/oorty/official-plugin/marketplace.json",
    name: "Oorty Free Marketplace",
    description:
      "Free Oorty plugins and extensions. Third-party services may have their own usage costs.",
    pluginCount: 0,
  },
  {
    id: MCP_COMMUNITY_PLUGIN_MARKETPLACE_ID,
    source: "https://github.com/modelcontextprotocol/servers",
    name: "Model Context Protocol (MCP) Registry",
    description:
      "Community Model Context Protocol tools, databases, developer integrations, and servers.",
    pluginCount: 0,
  },
  {
    id: COMMUNITY_SKILLS_MARKETPLACE_ID,
    source: "https://github.com/Sednium-Technologies",
    name: "Sednium Community Skills",
    description:
      "Community skills, custom agents, and high-performance workflows for Oorty.",
    pluginCount: 0,
  },
];

// 商店「公开」分段市场列表
export const PUBLIC_STORE_MARKETPLACE_IDS = [
  OORTY_OFFICIAL_PLUGIN_MARKETPLACE_ID,
  MCP_COMMUNITY_PLUGIN_MARKETPLACE_ID,
  ANTIGRAVITY_SKILLS_MARKETPLACE_ID,
] as const;

export function isPublicStoreMarketplaceId(id: string): boolean {
  return (PUBLIC_STORE_MARKETPLACE_IDS as readonly string[]).includes(id);
}
