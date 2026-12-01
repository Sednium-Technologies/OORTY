import { join } from "node:path";
import {
  BUILTIN_WORKFLOW_COMMAND_NAME,
  expandBuiltinWorkflowCommandPrompt,
} from "./builtin-workflow-command.js";
import {
  BUILTIN_SWARM_COMMAND_NAME,
  expandBuiltinSwarmCommandPrompt,
} from "./builtin-swarm-command.js";
import { BUILTIN_ZEN_COMMAND_NAME, expandBuiltinZenCommandPrompt } from "./builtin-zen-command.js";

const BUILTIN_PROMPT_COMMAND_PATTERN = /^\/([^\s]+)(?:\s+([\s\S]*))?$/;
const BUILTIN_MODE_MENTION_PATTERN = /(?:^|\s)\/(swarm|zen-mode)(?=\s|$|[.,!?;:])/iu;
const NEGATED_MODE_MENTION_PATTERN = /\b(?:not|never|avoid|without|don'?t)\b[^.!?\n]*$/iu;
const INIT_COMMAND_NAME = "init";

interface ResolveOortyBuiltinPromptCommandOptions {
  /**
   * 动态工作流开关：只有显式 false 才禁止展开 `/workflow`。
   * TUI 使用默认开启策略；headless 按本次 `--enable-workflow` 显式传入 true/false，默认 false。
   * 关闭时返回 undefined；`workflow` 是保留名，自定义命令解析也不会展开它，原文作为普通 prompt
   * 交给模型。这与命令目录隐藏该入口的规则一致。
   */
  dynamicWorkflowEnabled?: boolean;
  workingDirectory?: string;
}

export function resolveOortyBuiltinPromptCommand(
  input: string,
  options: ResolveOortyBuiltinPromptCommandOptions = {},
): string | undefined {
  const invocation = parseBuiltinPromptCommandInvocation(input);
  if (!invocation) {
    if (input.trim().startsWith("/")) return undefined;
    const mention = BUILTIN_MODE_MENTION_PATTERN.exec(input);
    if (!mention?.[1] || typeof mention.index !== "number") return undefined;
    const precedingText = input.slice(Math.max(0, mention.index - 24), mention.index);
    if (NEGATED_MODE_MENTION_PATTERN.test(precedingText)) return undefined;
    const modeName = mention[1].toLowerCase();
    const expanded =
      modeName === BUILTIN_SWARM_COMMAND_NAME
        ? expandBuiltinSwarmCommandPrompt(input.trim())
        : expandBuiltinZenCommandPrompt(input.trim());
    return [
      `The user referred to Oorty's built-in /${modeName} mode inside their message.`,
      "Treat that mention as an instruction to run this mode for the whole request.",
      "",
      expanded,
    ].join("\n");
  }

  if (invocation.name === INIT_COMMAND_NAME) {
    const workingDirectory = options.workingDirectory ?? process.cwd();
    return buildInitAgentsPrompt({
      args: invocation.args,
      targetPath: join(workingDirectory, "AGENTS.md"),
      workingDirectory,
    });
  }

  if (invocation.name === BUILTIN_ZEN_COMMAND_NAME) {
    return expandBuiltinZenCommandPrompt(invocation.args);
  }

  if (invocation.name === BUILTIN_SWARM_COMMAND_NAME) {
    return expandBuiltinSwarmCommandPrompt(invocation.args);
  }

  if (invocation.name === BUILTIN_WORKFLOW_COMMAND_NAME) {
    if (options.dynamicWorkflowEnabled === false) {
      return undefined;
    }
    return expandBuiltinWorkflowCommandPrompt(invocation.args);
  }

  return undefined;
}

function parseBuiltinPromptCommandInvocation(input: string): { args: string; name: string } | null {
  const match = BUILTIN_PROMPT_COMMAND_PATTERN.exec(input.trim());
  if (!match?.[1]) {
    return null;
  }
  return {
    args: match[2]?.trim() ?? "",
    name: match[1].toLowerCase(),
  };
}

function buildInitAgentsPrompt(params: {
  args: string;
  targetPath: string;
  workingDirectory: string;
}): string {
  const additionalInstructions = params.args
    ? ["", "Additional user instructions supplied with /init:", "```text", params.args, "```"].join(
        "\n",
      )
    : "";

  return [
    "You are running Oorty's built-in /init command.",
    "",
    "Your task is to create or update a concise workspace instruction file for future Oorty agents.",
    "",
    "Target:",
    `- Workspace directory: ${params.workingDirectory}`,
    `- Instruction file: ${params.targetPath}`,
    `- Existing hidden instruction candidates: ${join(params.workingDirectory, ".zcode", "AGENTS.md")} and ${join(params.workingDirectory, ".agents", "AGENTS.md")}`,
    "- File name must be exactly AGENTS.md.",
    "- This command targets the current workspace only. Do not write ~/.zcode/AGENTS.md.",
    additionalInstructions,
    "",
    "Process:",
    "1. First check whether .zcode/AGENTS.md or .agents/AGENTS.md exists in the workspace. If either exists, tell the user they already have an instructions file, mention the path found, and stop without creating a new AGENTS.md.",
    "2. Inspect the repository before writing. Prefer Read, Glob, Grep, and safe Bash commands such as ls, find, git status, and package-manager script inspection.",
    "3. If AGENTS.md already exists, read it first and update it with Edit instead of replacing it wholesale.",
    "4. If AGENTS.md does not exist, create it at the workspace root.",
    "5. Keep the file practical and short enough for future agents to read quickly.",
    "6. Include only project-specific facts future Oorty agents would otherwise miss.",
    "7. Ask the user only if a repository-specific decision cannot be inferred and would materially change the file.",
    "",
    "Recommended AGENTS.md content:",
    "- Repository purpose and major directories.",
    "- Build, typecheck, lint, and focused test commands discovered from the repo.",
    "- Architecture boundaries and layer rules that matter for edits.",
    "- Coding conventions, import/path rules, logging rules, UI/design rules, and platform compatibility constraints if present.",
    "- Known gotchas for desktop app, web, remote, stdio, protocols, or agent runtime if this repo has them.",
    "- Any documentation files that agents should read before changing sensitive areas.",
    "",
    "After creating or editing AGENTS.md, summarize the main sections you wrote and mention the file path.",
  ].join("\n");
}
