const OORTY_PROCESS_PREFIX = "oorty";
const MAX_PROCESS_NAME_SEGMENT_LENGTH = 24;

function sanitizeProcessNameSegment(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!normalized) {
    return null;
  }

  return normalized.slice(0, MAX_PROCESS_NAME_SEGMENT_LENGTH);
}

function joinOortyProcessName(...segments: Array<string | null | undefined>): string {
  const sanitizedSegments = segments
    .map((segment) => sanitizeProcessNameSegment(segment))
    .filter((segment): segment is string => Boolean(segment));
  return [OORTY_PROCESS_PREFIX, ...sanitizedSegments].join("-");
}

function pickWorkspaceTag(workspacePath: string | null | undefined): string | undefined {
  const trimmedPath = workspacePath?.trim();
  if (!trimmedPath) {
    return undefined;
  }

  const parts = trimmedPath.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? trimmedPath;
}

export function formatOortyMainProcessName(): string {
  return joinOortyProcessName("main");
}

export function formatOortyGpuProcessName(): string {
  return joinOortyProcessName("gpu");
}

export function formatOortyHostProcessName(label?: string): string {
  return joinOortyProcessName("host", label);
}

export function formatOortyRendererProcessName(windowTitle?: string): string {
  const normalizedTitle = windowTitle?.trim();
  if (!normalizedTitle || normalizedTitle === "Oorty" || normalizedTitle === "Oorty") {
    return joinOortyProcessName("renderer", "main");
  }

  if (normalizedTitle === "Resource Manager") {
    return joinOortyProcessName("renderer", "resource-manager");
  }

  for (const remoteWindowPrefix of ["Oorty - ", "Oorty - "]) {
    if (normalizedTitle.startsWith(remoteWindowPrefix)) {
      return joinOortyProcessName(
        "renderer",
        "remote",
        normalizedTitle.slice(remoteWindowPrefix.length),
      );
    }
  }

  return joinOortyProcessName("renderer", normalizedTitle);
}

export function formatOortyAgentProcessName(provider: string, workspacePath?: string): string {
  return joinOortyProcessName("agent", provider, pickWorkspaceTag(workspacePath));
}

export function formatOortyUtilityProcessName(name?: string, type = "utility"): string {
  return joinOortyProcessName(type, name);
}
