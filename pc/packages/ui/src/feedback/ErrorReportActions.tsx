import { SEDNIUM_BRAND, buildGitHubIssueUrl, buildSupportMailtoUrl } from "@oorty/shared";
import { Button } from "@/components/ui/button.js";

function buildBoundaryIssueUrls(error: Error, componentStack: string, fallbackSummary: string) {
  const summary = error.message.trim() || fallbackSummary;
  const diagnostics = [
    `Error: ${error.name}: ${summary}`,
    error.stack ? `Stack:\n${error.stack}` : "",
    componentStack.trim() ? `Component Stack:\n${componentStack.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    githubIssueUrl: buildGitHubIssueUrl({
      title: `[Crash] ${summary}`,
      diagnostics,
      labels: ["bug"],
    }),
    supportMailtoUrl: buildSupportMailtoUrl({
      subject: `[Oorty Error] ${summary}`,
      diagnostics,
    }),
  };
}

function openExternalReportUrl(url: string) {
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function ErrorReportActions({
  error,
  componentStack,
  fallbackSummary,
  reportIssueLabel,
  emailSupportLabel,
  size,
  compact = false,
}: {
  error: Error;
  componentStack: string;
  fallbackSummary: string;
  reportIssueLabel: string;
  emailSupportLabel?: string;
  size?: "sm";
  compact?: boolean;
}) {
  const reportUrls = buildBoundaryIssueUrls(error, componentStack, fallbackSummary);

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={compact ? "ghost" : "outline"}
        onClick={() => openExternalReportUrl(reportUrls.githubIssueUrl)}
      >
        {reportIssueLabel}
      </Button>
      {!compact && emailSupportLabel ? (
        <Button
          type="button"
          size={size}
          variant="ghost"
          onClick={() => openExternalReportUrl(reportUrls.supportMailtoUrl)}
        >
          {emailSupportLabel}
        </Button>
      ) : null}
    </>
  );
}

export const SEDNIUM_SUPPORT_EMAIL = SEDNIUM_BRAND.supportEmail;
