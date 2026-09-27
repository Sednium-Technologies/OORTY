import { z } from "zod";

/**
 * Oorty agent 提供方的单一真源。
 *
 * 类型 OortyProvider、运行时 schema oortyProviderSchema 都从这里派生,
 * 避免各处内联 z.enum([...]) 副本随新增/删除 provider 漂移。
 * 本模块只依赖 zod(叶子),可被 validation / oorty-protocol 等无环引用。
 */
const OORTY_PROVIDERS = ["glm"] as const;

export const oortyProviderSchema = z.enum(OORTY_PROVIDERS);

export type OortyProvider = (typeof OORTY_PROVIDERS)[number];
