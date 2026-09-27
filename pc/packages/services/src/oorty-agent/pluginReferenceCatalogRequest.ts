import {
  oortyProtocolMethods,
  oortyPluginsReferenceCatalogResultSchema,
  type OortyPluginsReferenceCatalogParams,
} from "@oorty/shared";
import type { OortyProtocolClient } from "#src/oorty-agent/oortyProtocolClient.js";

/** 旧协议严格校验响应；新展示字段走独立入口，只有 -32601 能证明旧 Agent 不支持。 */
export async function requestPluginReferenceCatalog(
  client: Pick<OortyProtocolClient, "request">,
  params: OortyPluginsReferenceCatalogParams,
) {
  try {
    return await client.request(
      oortyProtocolMethods.pluginsReferenceCatalogWithCategory,
      params,
      oortyPluginsReferenceCatalogResultSchema,
    );
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && error.code === -32601))
      throw error;
    return client.request(
      oortyProtocolMethods.pluginsReferenceCatalog,
      params,
      oortyPluginsReferenceCatalogResultSchema,
    );
  }
}
