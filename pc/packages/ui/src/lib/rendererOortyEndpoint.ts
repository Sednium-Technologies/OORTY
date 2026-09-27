import {
  buildRuntimeOortyEndpointUrls,
  OORTY_ENV,
  type RuntimeOortyEndpointEnv,
} from "@oorty/shared";

interface RendererImportMetaEnv {
  VITE_OORTY_BASE_URL?: string;
  VITE_OORTY_ENDPOINT_ORIGIN?: string;
}

function readRendererImportMetaEnv(): RendererImportMetaEnv {
  return ((import.meta as ImportMeta & { env?: RendererImportMetaEnv }).env ??
    {}) as RendererImportMetaEnv;
}

function createRendererOortyEndpointEnv(
  env: RendererImportMetaEnv = readRendererImportMetaEnv(),
): RuntimeOortyEndpointEnv {
  return {
    OORTY_ENV,
    // UI 侧的 oorty-plan 占位 provider 以前只看 OORTY_ENV，
    // 没有消费 Vite 注入的 base url，导致自定义测试域名时 renderer 和 host/service 可能不一致。
    OORTY_BASE_URL: env.VITE_OORTY_BASE_URL,
    OORTY_ENDPOINT_ORIGIN: env.VITE_OORTY_ENDPOINT_ORIGIN,
  };
}

export const RENDERER_OORTY_ENDPOINT_URLS = buildRuntimeOortyEndpointUrls(
  createRendererOortyEndpointEnv(),
);
