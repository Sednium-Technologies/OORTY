import type { TraceContext, TurnSteerInput, TurnSteerResult } from "@oorty/contracts";
import type { RuntimeTaskMessageSink } from "../runtime-task/registry.js";
import { compactSubagentTurnPrompt } from "./profile.js";

interface SteerableRuntime {
  steerTurn(input: string | TurnSteerInput): Promise<TurnSteerResult>;
}

export function createSubagentMessageSink(
  runtime: SteerableRuntime,
  request: { traceContext: TraceContext; prompt?: string },
): RuntimeTaskMessageSink {
  let turnNumber = 1;
  let previousPrompt = request.prompt;

  return {
    async send(message) {
      turnNumber++;
      const compactedMessage = compactSubagentTurnPrompt(
        message.message,
        turnNumber,
        previousPrompt,
      );
      previousPrompt = message.message;

      const result = await steerSubagentMessage(runtime, request, {
        ...message,
        message: compactedMessage,
      });
      if (result.kind === "rejected") {
        throw new Error(`Subagent message rejected: ${result.reason}`);
      }
      return "steered";
    },
  };
}

async function steerSubagentMessage(
  runtime: SteerableRuntime,
  request: { traceContext: TraceContext },
  message: { id: string; message: string; summary?: string; traceContext?: TraceContext },
): Promise<TurnSteerResult> {
  const input = formatSubagentCoordinatorMessage(message);
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await runtime.steerTurn({
      delivery: "guide",
      inputPresentation: "coordinator_steer",
      input,
      inputId: message.id,
      traceContext: message.traceContext ?? request.traceContext,
    });
    if (result.kind !== "rejected" || result.reason !== "no_active_turn") {
      return result;
    }
    await sleep(10);
  }
  return runtime.steerTurn({
    delivery: "guide",
    inputPresentation: "coordinator_steer",
    input,
    inputId: message.id,
    traceContext: message.traceContext ?? request.traceContext,
  });
}

function formatSubagentCoordinatorMessage(message: { message: string; summary?: string }): string {
  const summary = message.summary?.trim();
  if (!summary) return message.message;
  return [summary, "", message.message].join("\n");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
