import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
} from "react";
import {
  SEDNIUM_BRAND,
  type FeedbackTicketModule,
  type FeedbackTicketSeverity,
  type FeedbackTicketType,
} from "@oorty/shared";
import { toast } from "@/components/ui/toast.js";
import { FeedbackErrorTip } from "@/feedback/feedbackBadges.js";
import {
  persistFeedbackContactPreference,
  readFeedbackContactPreference,
} from "@/feedback/feedbackContactPreference.js";
import {
  FeedbackScreenshotPicker,
  readScreenshotDraft,
  type ScreenshotAttachmentDraft,
} from "@/feedback/FeedbackScreenshotPicker.js";
import {
  ContactSection,
  DescriptionSection,
  LogUploadToggle,
  Section,
  SubmitFooter,
} from "@/feedback/FeedbackSubmitSections.js";
import { ScrollFadeViewport } from "@/components/ui/scroll-fade-viewport.js";
import {
  readCurrentAgentModelContext,
  type FeedbackAgentModelContext,
} from "@/feedback/feedbackSubmitModelContext.js";
import { getErrorMessage } from "@/lib/errorMessage.js";
import { logger } from "@/logger.js";
import type { FeedbackSubmitDraft } from "@/feedback/feedbackStore.js";
import {
  cancelFeedbackCreateSubmissionJob,
  getFeedbackSubmissionJob,
  type FeedbackSubmissionJob,
  type FeedbackSubmissionProgressState,
} from "@/feedback/feedbackSubmissionJob.js";
import {
  DEFAULT_FEEDBACK_MODULE,
  DEFAULT_FEEDBACK_SEVERITY,
  DEFAULT_FEEDBACK_TYPE,
} from "@/feedback/feedbackSubmitSubmission.js";
import { buildFeedbackTitle } from "@/feedback/feedbackSubmitDescription.js";
import { buildIssueReport, type IFeedbackService } from "@oorty/services";
import type { IPlatformService } from "@oorty/shared";
import { useOortyIntl } from "@/i18n/IntlProvider.js";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { selectWorkspaceOortyState, useOortySessionStore } from "@/store/oortySessionStore.js";

export { SubmitProgressView } from "@/feedback/FeedbackSubmitProgressView.js";
export { readCurrentAgentModelContext } from "@/feedback/feedbackSubmitModelContext.js";

const DESCRIPTION_MAX = 4000;
const CONTACT_MAX = 200;
const MAX_SCREENSHOT_ATTACHMENTS = 5;

type SubmitProgressState = FeedbackSubmissionProgressState;

export function FeedbackSubmitForm({
  feedbackService,
  platform,
  initialDraft,
  submissionJobId,
  onSubmitted: _onSubmitted,
  onViewTickets,
  onCancel,
}: {
  feedbackService: IFeedbackService;
  platform: IPlatformService;
  initialDraft?: FeedbackSubmitDraft | null;
  submissionJobId?: string | null;
  onSubmitted: (ticketId: string) => void;
  onViewTickets: () => void;
  onCancel: () => void;
}) {
  const { intl, locale } = useOortyIntl();
  const formatMessage = useCallback(
    (id: string, values?: Record<string, string>) => intl.formatMessage({ id }, values),
    [intl],
  );
  const appliedDraftRef = useRef<FeedbackSubmitDraft | null>(null);
  const mountedRef = useRef(true);
  const activeSubmissionJobRef = useRef<FeedbackSubmissionJob | null>(null);
  const modelContext = useActiveFeedbackModelContext();
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState(() => readFeedbackContactPreference());
  const [screenshots, setScreenshots] = useState<ScreenshotAttachmentDraft[]>([]);
  const [includeLogs, setIncludeLogs] = useState(false);
  const [ticketType, setTicketType] = useState<FeedbackTicketType>(DEFAULT_FEEDBACK_TYPE);
  const [ticketSeverity, setTicketSeverity] =
    useState<FeedbackTicketSeverity>(DEFAULT_FEEDBACK_SEVERITY);
  const [ticketModule, setTicketModule] = useState<FeedbackTicketModule>(DEFAULT_FEEDBACK_MODULE);
  const [submitting, setSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState<SubmitProgressState | null>(null);
  const [submissionJob, setSubmissionJob] = useState<FeedbackSubmissionJob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applySubmitDraft = useCallback((draft: FeedbackSubmitDraft) => {
    appliedDraftRef.current = draft;
    setDescription(draft.description ?? draft.title ?? "");
    if (draft.contact !== undefined) {
      setContact(draft.contact);
    }
    setTicketType(draft.type ?? DEFAULT_FEEDBACK_TYPE);
    setTicketSeverity(draft.severity ?? DEFAULT_FEEDBACK_SEVERITY);
    setTicketModule(draft.module ?? DEFAULT_FEEDBACK_MODULE);
    setIncludeLogs(draft.includeLogs ?? false);
    setScreenshots(
      (draft.screenshots ?? []).map((item, index) => ({
        id: `draft-${Date.now()}-${index}`,
        filename: item.filename,
        contentType: item.contentType,
        dataBase64: item.dataBase64,
        size: item.size,
      })),
    );
    setError(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const activeJob = activeSubmissionJobRef.current;
      const activeState = activeJob?.getState();
      if (activeJob && activeState?.status === "running" && !activeState.ticketId) {
        void cancelFeedbackCreateSubmissionJob(activeJob);
      }
    };
  }, []);

  useEffect(() => {
    if (!submissionJob) return;
    const subscription = submissionJob.subscribe((jobState) => {
      setSubmitProgress(jobState.progress);
      setSubmitting(jobState.status === "running" || jobState.status === "paused-log");
      if (jobState.status === "error") {
        setError(jobState.error ?? formatMessage("feedback.submission.failedLabel"));
      }
    });
    return () => subscription.dispose();
  }, [formatMessage, submissionJob]);

  useEffect(() => {
    if (submissionJob) return;
    if (!submissionJobId) return;
    // 后台提交必须由用户点击的 card 通过 jobId 精确绑定。
    // 新建问题上报不再猜测“最后一个活动 job”，避免旧上传状态锁住新表单。
    const selectedJob = getFeedbackSubmissionJob(submissionJobId);
    if (!selectedJob) return;
    logger.debug("[FeedbackSubmitForm] 恢复后台反馈任务", {
      jobId: selectedJob.id,
      hasFormDraft: Boolean(selectedJob.formDraft),
      screenshotCount: selectedJob.formDraft.screenshots?.length ?? 0,
    });
    // 恢复 job 进度时必须同时恢复该 job 的原始表单，否则问题描述为空。
    // 表单快照随 job 保存，确保并发提交时点击不同 card 能看到各自的内容。
    applySubmitDraft(selectedJob.formDraft);
    activeSubmissionJobRef.current = selectedJob;
    setSubmissionJob(selectedJob);
  }, [applySubmitDraft, submissionJob, submissionJobId]);

  useEffect(() => {
    if (!initialDraft || appliedDraftRef.current === initialDraft) return;
    applySubmitDraft(initialDraft);
  }, [applySubmitDraft, initialDraft]);

  const appendScreenshotFiles = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((file) => file.type.startsWith("image/"));
      if (imageFiles.length === 0) return;

      setError(null);
      try {
        const remaining = Math.max(MAX_SCREENSHOT_ATTACHMENTS - screenshots.length, 0);
        const next = await Promise.all(
          imageFiles.slice(0, remaining).map((file) => readScreenshotDraft(file)),
        );
        if (next.length > 0) {
          setScreenshots((current) => [...current, ...next].slice(0, MAX_SCREENSHOT_ATTACHMENTS));
        }
        if (imageFiles.length > remaining) {
          setError(
            formatMessage("feedback.submit.screenshotLimit", {
              count: String(MAX_SCREENSHOT_ATTACHMENTS),
            }),
          );
        }
      } catch (readError) {
        setError(getErrorMessage(readError));
      }
    },
    [formatMessage, screenshots.length],
  );

  const handleFormPaste = useCallback(
    (event: ReactClipboardEvent<HTMLDivElement>) => {
      if (isTextInputFocused(event.currentTarget.ownerDocument)) return;

      const files = Array.from(event.clipboardData.files).filter((file) =>
        file.type.startsWith("image/"),
      );
      if (files.length === 0) return;

      event.preventDefault();
      void appendScreenshotFiles(files);
    },
    [appendScreenshotFiles],
  );

  const handleCancel = useCallback(() => {
    const activeJob = activeSubmissionJobRef.current;
    const activeState = activeJob?.getState();
    if (submitting && activeJob && activeState?.status === "running" && !activeState.ticketId) {
      void cancelFeedbackCreateSubmissionJob(activeJob, { onCancelError: setError });
      return;
    }
    onCancel();
  }, [onCancel, submitting]);

  const buildRedactedReport = useCallback(async () => {
    const trimmedDescription = description.trim();
    const trimmedContact = contact.trim();
    persistFeedbackContactPreference(trimmedContact);
    const device = await feedbackService.getDeviceSnapshot().catch(() => undefined);
    const title = buildFeedbackTitle(trimmedDescription, intl.formatMessage);
    return buildIssueReport({
      title,
      description: trimmedDescription,
      diagnostics: {
        type: ticketType,
        severity: ticketSeverity,
        module: ticketModule,
        locale,
        model: modelContext.display || modelContext.model || undefined,
        includeLogs,
        screenshotCount: screenshots.length,
        device,
      },
      labels: [ticketType],
    });
  }, [
    contact,
    description,
    feedbackService,
    includeLogs,
    intl.formatMessage,
    locale,
    modelContext,
    screenshots.length,
    ticketModule,
    ticketSeverity,
    ticketType,
  ]);

  const handleOpenSupportEmail = useCallback(async () => {
    const report = await buildRedactedReport();
    platform.openExternal(report.supportMailtoUrl);
  }, [buildRedactedReport, platform]);

  const handleSubmit = useCallback(async () => {
    const trimmedDescription = description.trim();
    if (!trimmedDescription) {
      setError(formatMessage("feedback.submit.missingDescription"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const report = await buildRedactedReport();
      platform.openExternal(report.githubIssueUrl);
      toast(formatMessage("feedback.submission.submittedToast"), { durationMs: 3000 });
      if (mountedRef.current) {
        onCancel();
      }
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }, [buildRedactedReport, description, formatMessage, onCancel, platform]);

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-popover text-foreground"
      onPaste={handleFormPaste}
    >
      <ScrollFadeViewport className="px-6 pb-4 pt-3">
        <div className="mx-auto flex max-w-[720px] flex-col gap-3">
          <DescriptionSection
            value={description}
            max={DESCRIPTION_MAX}
            onChange={setDescription}
            formatMessage={formatMessage}
          />
          <Section
            title={formatMessage("feedback.submit.simple.screenshotTitle")}
            right={
              <span className="text-ui-xs tabular-nums text-foreground-subtle">
                {screenshots.length}/{MAX_SCREENSHOT_ATTACHMENTS}
              </span>
            }
          >
            <FeedbackScreenshotPicker
              screenshots={screenshots}
              screenshotHint={formatMessage("feedback.submit.simple.screenshotHint")}
              screenshotPrivacyHint={formatMessage("feedback.submit.simple.screenshotPrivacyHint")}
              addScreenshotLabel={formatMessage("feedback.submit.addScreenshot")}
              removeScreenshotLabel={formatMessage("feedback.submit.removeScreenshot")}
              onChange={setScreenshots}
              onAddFiles={(files) => {
                void appendScreenshotFiles(files);
              }}
            />
          </Section>
          <ContactSection
            value={contact}
            max={CONTACT_MAX}
            onChange={setContact}
            formatMessage={formatMessage}
          />
          <LogUploadToggle
            checked={includeLogs}
            onCheckedChange={setIncludeLogs}
            label={formatMessage("feedback.submit.simple.logsLabel")}
            hint={formatMessage("feedback.submit.simple.logsHint")}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-ui-xs text-foreground-subtle">
            <span>GitHub Issues: {SEDNIUM_BRAND.defaultGitHubRepo}</span>
            <button
              type="button"
              onClick={() => void handleOpenSupportEmail()}
              className="text-primary underline underline-offset-2 hover:opacity-80"
            >
              {SEDNIUM_BRAND.supportEmail}
            </button>
          </div>
          {error ? <FeedbackErrorTip message={error} /> : null}
        </div>
      </ScrollFadeViewport>
      <SubmitFooter
        submitting={submitting}
        submitProgress={submitProgress}
        submitDisabled={submitting || !description.trim()}
        onViewTickets={onViewTickets}
        onCancel={handleCancel}
        onSubmit={handleSubmit}
        formatMessage={formatMessage}
      />
    </div>
  );
}

function isTextInputFocused(ownerDocument: Document) {
  const activeElement = ownerDocument.activeElement;
  const view = ownerDocument.defaultView;
  if (!activeElement || !view) return false;
  return (
    activeElement instanceof view.HTMLInputElement ||
    activeElement instanceof view.HTMLTextAreaElement
  );
}

function useActiveFeedbackModelContext(): FeedbackAgentModelContext {
  const activeWorkspacePath = useTabStore((state) => state.activeWorkspacePath);
  const activeWorkspaceIdentity = useTabStore(
    (state) => state.activeWorkspaceIdentity ?? undefined,
  );
  const workspaceOortyState = useOortySessionStore((state) =>
    activeWorkspacePath
      ? selectWorkspaceOortyState(state, activeWorkspacePath, activeWorkspaceIdentity)
      : null,
  );
  return useMemo(
    () => readCurrentAgentModelContext(workspaceOortyState?.configOptions),
    [workspaceOortyState?.configOptions],
  );
}
