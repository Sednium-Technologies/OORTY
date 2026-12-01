import { redactFeedbackText } from "./feedbackPrivacy.js";

export const SEDNIUM_BRAND = {
  productName: "Oorty",
  organizationName: "Sednium Technologies",
  appId: "com.sednium.oorty",
  previewAppId: "com.sednium.oorty.preview",
  primaryUriScheme: "oorty",
  legacyUriSchemes: ["zcode"] as const,
  primaryDataDir: ".oorty",
  legacyDataDir: ".zcode",
  migratedSentinelFile: ".migrated-from-zcode",
  defaultEndpointOrigin: "https://oorty.sednium.com",
  defaultGitHubRepo: "Sednium-Technologies/OORTY",
  supportEmail: "support@sednium.com",
  websiteUrl: "https://sednium.com",
  githubIssuesUrl: "https://github.com/Sednium-Technologies/OORTY/issues/new/choose",
  githubDiscussionsUrl: "https://github.com/Sednium-Technologies/OORTY/discussions",
} as const;

export type OortyDeepLinkScheme =
  | typeof SEDNIUM_BRAND.primaryUriScheme
  | (typeof SEDNIUM_BRAND.legacyUriSchemes)[number];

export interface ParsedOortyDeepLink {
  scheme: OortyDeepLinkScheme;
  isLegacyScheme: boolean;
  route: string;
  params: Record<string, string>;
  url: URL;
}

const ACCEPTED_SCHEMES = new Set<string>([
  SEDNIUM_BRAND.primaryUriScheme,
  ...SEDNIUM_BRAND.legacyUriSchemes,
]);

export function parseOortyDeepLink(rawUrl: string): ParsedOortyDeepLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const scheme = parsed.protocol.slice(0, -1).toLowerCase();
  if (!ACCEPTED_SCHEMES.has(scheme)) {
    return null;
  }

  const host = parsed.hostname.replace(/^\/+|\/+$/g, "");
  const pathname = parsed.pathname.replace(/^\/+|\/+$/g, "");
  const route = host ? (pathname ? `${host}/${pathname}` : host) : pathname;
  const params: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    params[key] = value;
  });

  return {
    scheme: scheme as OortyDeepLinkScheme,
    isLegacyScheme: scheme !== SEDNIUM_BRAND.primaryUriScheme,
    route,
    params,
    url: parsed,
  };
}

export function formatOortyDeepLink(
  route: string,
  params?: Record<string, string | undefined>,
): string {
  const normalizedRoute = route.trim().replace(/^\/+|\/+$/g, "");
  const url = new URL(`${SEDNIUM_BRAND.primaryUriScheme}://${normalizedRoute}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
  }
  return url.toString();
}

const STANDALONE_SECRET_PATTERNS: readonly [RegExp, string][] = [
  [/\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g, "sk-[REDACTED]"],
  [/\bgh[pousr]_[A-Za-z0-9_]{16,}\b/g, "[REDACTED_GITHUB_TOKEN]"],
  [/\bgithub_pat_[A-Za-z0-9_]{16,}\b/g, "[REDACTED_GITHUB_TOKEN]"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED_TOKEN]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]"],
];

export function redactBrandDiagnosticsText(text: string): string {
  let result = redactFeedbackText(text, { diagnostic: false });
  for (const [pattern, replacement] of STANDALONE_SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}\n\n...[truncated]`;
}

export function buildGitHubIssueUrl(options: {
  repoSlug?: string;
  title: string;
  body?: string;
  diagnostics?: string;
  labels?: readonly string[];
  template?: string;
}): string {
  const repoSlug = options.repoSlug?.trim() || SEDNIUM_BRAND.defaultGitHubRepo;
  const url = new URL(`https://github.com/${repoSlug}/issues/new`);
  const redactedTitle = redactBrandDiagnosticsText(options.title.trim()).slice(0, 200);
  if (redactedTitle) {
    url.searchParams.set("title", redactedTitle);
  }
  if (options.template?.trim()) {
    url.searchParams.set("template", options.template.trim());
  }
  if (options.labels && options.labels.length > 0) {
    url.searchParams.set("labels", options.labels.join(","));
  }

  const sections: string[] = [];
  if (options.body?.trim()) {
    sections.push(redactBrandDiagnosticsText(options.body.trim()));
  }
  if (options.diagnostics?.trim()) {
    sections.push(`### Diagnostics\n\`\`\`\n${redactBrandDiagnosticsText(options.diagnostics.trim())}\n\`\`\``);
  }
  if (sections.length > 0) {
    url.searchParams.set("body", truncateText(sections.join("\n\n"), 5500));
  }
  return url.toString();
}

export function buildSupportMailtoUrl(options: {
  email?: string;
  subject: string;
  body?: string;
  diagnostics?: string;
}): string {
  const email = options.email?.trim() || SEDNIUM_BRAND.supportEmail;
  const subject = redactBrandDiagnosticsText(options.subject.trim()).slice(0, 200);
  const sections: string[] = [];
  if (options.body?.trim()) {
    sections.push(redactBrandDiagnosticsText(options.body.trim()));
  }
  if (options.diagnostics?.trim()) {
    sections.push(`Diagnostics:\n${redactBrandDiagnosticsText(options.diagnostics.trim())}`);
  }
  const params = new URLSearchParams();
  if (subject) {
    params.set("subject", subject);
  }
  if (sections.length > 0) {
    params.set("body", truncateText(sections.join("\n\n"), 4000));
  }
  const query = params.toString();
  return query ? `mailto:${email}?${query}` : `mailto:${email}`;
}
