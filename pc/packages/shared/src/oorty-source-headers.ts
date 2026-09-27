import { DEFAULT_OORTY_ENDPOINT_ORIGIN } from "./oortyEndpoint.js";

export const OORTY_SOURCE_HEADERS = {
  "User-Agent": "Oorty/unknown",
  "HTTP-Referer": DEFAULT_OORTY_ENDPOINT_ORIGIN,
  "X-Title": "Z Code@electron",
} as const;

export interface BuildOortySourceHeadersFromContextOptions {
  appVersion?: string;
  arch?: string;
  clientLanguage?: string;
  clientTimezone?: string;
  deviceMid?: string;
  endpointOrigin?: string;
  osVersion?: string;
  platform?: string;
  releaseChannel?: string;
  sourceTitle?: string;
}

export function normalizeOortySourceHeaderValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || !/^[\x20-\x7e]+$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function buildOortySourceHeadersFromContext(
  options: BuildOortySourceHeadersFromContextOptions = {},
): Record<string, string> {
  const appVersion = normalizeOortySourceHeaderValue(options.appVersion);
  const arch = normalizeOortySourceHeaderValue(options.arch);
  const clientLanguage = normalizeOortySourceHeaderValue(options.clientLanguage) ?? "unknown";
  const clientTimezone = normalizeOortySourceHeaderValue(options.clientTimezone) ?? "unknown";
  const deviceMid = normalizeOortySourceHeaderValue(options.deviceMid);
  const endpointOrigin =
    normalizeOortySourceHeaderValue(options.endpointOrigin) ?? DEFAULT_OORTY_ENDPOINT_ORIGIN;
  const osVersion = normalizeOortySourceHeaderValue(options.osVersion);
  const platform = normalizeOortySourceHeaderValue(options.platform);
  const releaseChannel = normalizeOortySourceHeaderValue(options.releaseChannel);
  const sourceTitle = normalizeOortySourceHeaderValue(options.sourceTitle) ?? "electron";

  return {
    ...OORTY_SOURCE_HEADERS,
    "HTTP-Referer": endpointOrigin,
    "User-Agent": `Oorty/${appVersion ?? "unknown"}`,
    ...(appVersion ? { "X-Oorty-App-Version": appVersion } : {}),
    "X-Title": `Z Code@${sourceTitle}`,
    ...(platform && arch ? { "X-Platform": `${platform}-${arch}` } : {}),
    ...(releaseChannel ? { "X-Release-Channel": releaseChannel } : {}),
    "X-Client-Language": clientLanguage,
    "X-Client-Timezone": clientTimezone,
    ...(platform ? { "X-Os-Category": normalizeOsCategory(platform) } : {}),
    ...(osVersion ? { "X-Os-Version": osVersion } : {}),
    ...(deviceMid ? { "X-Device-Mid": deviceMid } : {}),
  };
}

function normalizeOsCategory(platform: string): string {
  switch (platform) {
    case "darwin":
      return "macos";
    case "win32":
      return "windows";
    default:
      return "linux";
  }
}
