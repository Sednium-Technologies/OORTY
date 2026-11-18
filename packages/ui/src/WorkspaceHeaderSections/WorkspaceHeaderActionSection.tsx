import { useState } from "react";
import { Cpu, Sparkles, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { OortyGGUFDialog } from "@/OortyGGUFDialog.js";
import { OortyAntigravityDialog } from "@/OortyAntigravityDialog.js";
import { OortyLANSyncDialog } from "@/OortyLANSyncDialog.js";
import { WorkspaceEditorButtonGroup } from "@/WorkspaceEditorButtonGroup.js";
import { WorkspaceSidePaneToggleButton } from "@/WorkspaceSidePaneToggleButton.js";
import { WorkspaceTerminalToggleButton } from "@/WorkspaceTerminalToggleButton.js";
import { cn } from "@/components/lib/utils.js";
import type { WorkspaceHeaderActionSectionProps } from "@/WorkspaceHeaderSections/shared.js";
import { WorkspaceHelpMenuButton } from "@/WorkspaceHelpMenuButton.js";
import { ConversationShareMenu } from "@/ConversationShareMenu.js";
import { DesktopWindowControls } from "@/DesktopWindowControls.js";

export type { WorkspaceHeaderActionSectionProps } from "@/WorkspaceHeaderSections/shared.js";

export function WorkspaceHeaderActionSection({
  variant = "task",
  activeTaskId,
  user,
  readOnlyReason,
  workspaceAbsPath,
  workspaceIdentity,
  remoteTarget,
  isDesktop,
  isTerminalOpen,
  isSidePaneOpen,
  onToggleTerminal,
  onToggleSidePane,
  toggleSidePaneShortcutLabel,
  onSelectedEditorChange,
  simplifyForNarrowRemote = false,
  hideHelpMenu = false,
  showWindowControls = false,
  useWindowsCaptionSpacing = false,
}: WorkspaceHeaderActionSectionProps) {
  const [ggufOpen, setGgufOpen] = useState(false);
  const [antigravityOpen, setAntigravityOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);

  return (
    <div
      className={cn(
        "flex shrink-0 items-center [app-region:no-drag]",
        useWindowsCaptionSpacing ? "-my-2 h-12 gap-0" : "gap-0.5",
      )}
    >
      {/* Oorty Native Services: GGUF, Antigravity, Mobile Sync */}
      <ControlHintTooltip title="Local GGUF Engine" side="bottom" align="center">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setGgufOpen(true)}
          className="h-8 px-2 text-neutral-600 dark:text-neutral-400 hover:text-[#EC5E27] gap-1"
        >
          <Cpu className="w-4 h-4 text-[#EC5E27]" />
          <span className="text-xs hidden md:inline">GGUF</span>
        </Button>
      </ControlHintTooltip>

      <ControlHintTooltip title="Google Antigravity & Quota" side="bottom" align="center">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setAntigravityOpen(true)}
          className="h-8 px-2 text-neutral-600 dark:text-neutral-400 hover:text-[#EC5E27] gap-1"
        >
          <Sparkles className="w-4 h-4 text-[#EC5E27]" />
          <span className="text-xs hidden md:inline">Antigravity</span>
        </Button>
      </ControlHintTooltip>

      <ControlHintTooltip title="Mobile Sync & Remote Control" side="bottom" align="center">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSyncOpen(true)}
          className="h-8 px-2 text-neutral-600 dark:text-neutral-400 hover:text-[#EC5E27] gap-1"
        >
          <Smartphone className="w-4 h-4 text-[#EC5E27]" />
          <span className="text-xs hidden md:inline">Sync</span>
        </Button>
      </ControlHintTooltip>

      <OortyGGUFDialog open={ggufOpen} onOpenChange={setGgufOpen} />
      <OortyAntigravityDialog open={antigravityOpen} onOpenChange={setAntigravityOpen} />
      <OortyLANSyncDialog open={syncOpen} onOpenChange={setSyncOpen} />

      {variant === "task" ? (
        <WorkspaceEditorButtonGroup
          disabledReason={readOnlyReason}
          workspaceAbsPath={workspaceAbsPath}
          workspaceIdentity={workspaceIdentity}
          remoteTarget={remoteTarget}
          onSelectedEditorChange={onSelectedEditorChange}
        />
      ) : null}
      {activeTaskId && user && isDesktop !== false ? (
        <ConversationShareMenu
          taskId={activeTaskId}
          useWindowsCaptionSpacing={useWindowsCaptionSpacing}
        />
      ) : null}
      {!simplifyForNarrowRemote ? (
        <>
          {!hideHelpMenu ? <WorkspaceHelpMenuButton isDesktop={Boolean(isDesktop)} /> : null}
          {/* 远程控制移动端头部空间过窄，终端入口在这里会和核心操作争抢宽度。*/}
          <WorkspaceTerminalToggleButton
            isTerminalOpen={isTerminalOpen}
            onToggleTerminal={onToggleTerminal}
            disabledReason={readOnlyReason}
            useWindowsCaptionSpacing={useWindowsCaptionSpacing}
          />
        </>
      ) : null}
      {/* 远程控制移动端只保留图标，避免 diff 数字把按钮撑宽导致标题拥挤。 */}
      {!isSidePaneOpen ? (
        <WorkspaceSidePaneToggleButton
          isSidePaneOpen={isSidePaneOpen}
          onToggleSidePane={onToggleSidePane}
          shortcutLabel={toggleSidePaneShortcutLabel}
          useWindowsCaptionSpacing={useWindowsCaptionSpacing}
        />
      ) : null}
      {showWindowControls && !isSidePaneOpen ? <DesktopWindowControls /> : null}
    </div>
  );
}
