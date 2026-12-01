import {
  SEDNIUM_BRAND,
  buildGitHubIssueUrl,
  buildSupportMailtoUrl,
  redactBrandDiagnosticsText,
} from "@oorty/shared";

export interface IssueReportInput {
  title: string;
  description?: string;
  errorMessage?: string;
  componentStack?: string;
  diagnostics?: Record<string, unknown>;
  repoSlug?: string;
  supportEmail?: string;
  labels?: readonly string[];
}

export interface IssueReportResult {
  redactedTitle: string;
  redactedBody: string;
  redactedDiagnostics: string;
  githubIssueUrl: string;
  supportMailtoUrl: string;
}

export function redactDiagnosticSecrets(text: string): string {
  return redactBrandDiagnosticsText(text);
}

function formatDiagnosticsBlock(input: IssueReportInput): string {
  const lines: string[] = [];
  if (input.errorMessage?.trim()) {
    lines.push(`Error: ${input.errorMessage.trim()}`);
  }
  if (input.diagnostics && Object.keys(input.diagnostics).length > 0) {
    lines.push(JSON.stringify(input.diagnostics, null, 2));
  }
  if (input.componentStack?.trim()) {
    lines.push(`Component Stack:\n${input.componentStack.trim()}`);
  }
  return redactDiagnosticSecrets(lines.join("\n\n"));
}

export function buildIssueReport(input: IssueReportInput): IssueReportResult {
  const redactedTitle = redactDiagnosticSecrets(input.title.trim()) || "Oorty Issue Report";
  const redactedBody = redactDiagnosticSecrets(input.description?.trim() ?? "");
  const redactedDiagnostics = formatDiagnosticsBlock(input);

  const githubIssueUrl = buildGitHubIssueUrl({
    repoSlug: input.repoSlug ?? SEDNIUM_BRAND.defaultGitHubRepo,
    title: redactedTitle,
    body: redactedBody,
    diagnostics: redactedDiagnostics,
    labels: input.labels,
  });

  const supportMailtoUrl = buildSupportMailtoUrl({
    email: input.supportEmail ?? SEDNIUM_BRAND.supportEmail,
    subject: redactedTitle,
    body: redactedBody,
    diagnostics: redactedDiagnostics,
  });

  return {
    redactedTitle,
    redactedBody,
    redactedDiagnostics,
    githubIssueUrl,
    supportMailtoUrl,
  };
}
