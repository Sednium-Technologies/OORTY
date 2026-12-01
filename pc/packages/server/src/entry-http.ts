import { createLocalServices, getAppConfigDir } from "@oorty/services/node";
import {
  materializeBundledOortyBuiltinProviderConfig,
  readBundledOortyBuiltinProviderConfig,
} from "./bundledOortyBuiltinProviderConfig.js";
import { createHttpServer } from "./http.js";
import { ensureSyncDeviceId } from "./sync/deviceIdentity.js";

async function main(): Promise<void> {
  const oortyBuiltinProviderConfigFilePath = await materializeBundledOortyBuiltinProviderConfig({
    environmentConfigRoot: getAppConfigDir(),
    content: readBundledOortyBuiltinProviderConfig(),
  });
  const port = Number(process.env["PORT"]) || 3030;
  const host = process.env["OORTY_SERVER_HOST"]?.trim() || process.env["HOST"]?.trim() || undefined;
  const staticRoot = process.env["OORTY_WEB_STATIC_ROOT"]?.trim() || undefined;
  const authToken =
    process.env["OORTY_SERVER_AUTH_TOKEN"]?.trim() ||
    process.env["OORTY_SERVER_TOKEN"]?.trim() ||
    undefined;
  const deviceMid = ensureSyncDeviceId();
  const services = createLocalServices({
    oortyBuiltinProviderConfigFilePath,
    providerProvisioningTargetEnabled: Boolean(authToken),
    agentRuntimeContext: { getDeviceMid: () => deviceMid },
  });

  createHttpServer(services, port, {
    ...(host ? { host } : {}),
    ...(staticRoot ? { staticRoot, spaFallback: true } : {}),
    ...(authToken ? { authToken, authRequired: true } : {}),
  });
}

void main().catch((error: unknown) => {
  console.error("[oorty-server:http] startup failed", error);
  process.exitCode = 1;
});
