import type { MessageWithParts, SessionInfo } from "@oorty/contracts";
import { projectSessionSubagents } from "../src/oorty-protocol/subagent-session-query.js";

const childCount = Number(process.env.BENCH_CHILDREN ?? 40);
const messagesPerChild = Number(process.env.BENCH_MESSAGES ?? 30);
const iterations = Number(process.env.BENCH_ITERATIONS ?? 15);

const parentId = "ses_parent";
const parent: SessionInfo = {
  id: parentId,
  taskType: "root",
  directory: process.cwd(),
  time: { created: 1, updated: 2 },
} as unknown as SessionInfo;

function textMessage(sessionID: string, index: number, role: "user" | "assistant") {
  return {
    info: {
      id: `${sessionID}_m${index}`,
      sessionID,
      role,
      time: { created: index, completed: index + 1 },
      ...(role === "assistant" ? { finish: "stop" } : {}),
    },
    parts: [{ id: `${sessionID}_p${index}`, type: "text", text: `message ${index}` }],
  } as unknown as MessageWithParts;
}

const childMessages = new Map<string, MessageWithParts[]>();
for (let child = 0; child < childCount; child += 1) {
  const sessionID = `ses_child_${child}`;
  childMessages.set(
    sessionID,
    Array.from({ length: messagesPerChild }, (_, index) =>
      textMessage(sessionID, index, index % 2 === 0 ? "user" : "assistant"),
    ),
  );
}

const parentMessages: MessageWithParts[] = [
  {
    info: {
      id: "m_parent",
      sessionID: parentId,
      role: "assistant",
      time: { created: 1, completed: 2 },
      finish: "tool",
    },
    parts: Array.from({ length: childCount }, (_, child) => ({
      id: `p_${child}`,
      sessionID: parentId,
      messageID: "m_parent",
      type: "tool",
      callID: `call_${child}`,
      tool: "Agent",
      state: {
        status: "completed",
        input: { description: `child ${child}` },
        output: JSON.stringify({
          status: "completed",
          agentId: `agent_${child}`,
          childSessionId: `ses_child_${child}`,
          content: [{ type: "text", text: `result ${child}` }],
        }),
        time: { start: 1, end: 2 },
      },
    })),
  } as unknown as MessageWithParts,
];

const childSessionsById = new Map<string, SessionInfo>();
for (let child = 0; child < childCount; child += 1) {
  const sessionID = `ses_child_${child}`;
  childSessionsById.set(sessionID, {
    id: sessionID,
    taskType: "subagent_child",
    directory: process.cwd(),
    time: { created: 1, updated: 3 },
  } as unknown as SessionInfo);
}

for (let index = 0; index < 3; index += 1) {
  projectSessionSubagents({
    revision: 2,
    parentSession: parent,
    messages: parentMessages,
    childSessionsById,
    childMessagesById: childMessages,
    childProjectionsById: new Map(),
  });
}

const samples: number[] = [];
for (let index = 0; index < iterations; index += 1) {
  const startedAt = performance.now();
  const result = projectSessionSubagents({
    revision: 2,
    parentSession: parent,
    messages: parentMessages,
    childSessionsById,
    childMessagesById: childMessages,
    childProjectionsById: new Map(),
  });
  samples.push(performance.now() - startedAt);
  if (result.ended.length !== childCount) {
    throw new Error(`expected ${childCount} ended children, got ${result.ended.length}`);
  }
}

samples.sort((left, right) => left - right);
const median = samples[Math.floor(samples.length / 2)] ?? 0;
const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] ?? 0;
console.log(
  JSON.stringify({
    children: childCount,
    messagesPerChild,
    iterations,
    medianMs: Math.round(median * 100) / 100,
    p95Ms: Math.round(p95 * 100) / 100,
  }),
);
