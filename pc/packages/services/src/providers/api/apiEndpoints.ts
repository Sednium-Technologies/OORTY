import { buildRuntimeOortyApiUrl, resolveZaiBusinessBaseUrl } from "@oorty/shared";

export const OORTY_CLIENT_SCENES_URL = buildRuntimeOortyApiUrl(
  process.env,
  "/api/v1/client/scenes",
);

export const ZAI_API_HOST = resolveZaiBusinessBaseUrl(process.env);
