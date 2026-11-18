import assert from "node:assert/strict";
import test from "node:test";
import { createOortyMigrationLanController } from "./oortyMigrationLanController.js";

test("remote chat list and prompt use the PC task owner and return bounded messages", async () => {
  const sent: unknown[] = [];
  const prompts: Array<Record<string, unknown>> = [];
  const taskService = {
    listTasks: async () => [
      { taskId: "task-1", title: "Remote task", updatedAt: 2, status: "idle" },
    ],
    getTaskSnapshot: async () => ({
      meta: { taskId: "task-1", title: "Remote task", updatedAt: 2 },
      messages: [
        { id: "m1", role: "user", content: "Hello", timestamp: 1, tools: [{ secret: "hidden" }] },
        { id: "m2", role: "assistant", content: "Hi", timestamp: 2, thought: "private" },
      ],
    }),
    sendPrompt: async (params: Record<string, unknown>) => {
      prompts.push(params);
    },
  };
  const controller = createOortyMigrationLanController({
    sourceDeviceId: "pc",
    workspacePath: "/workspace",
    getBridge: () => ({
      getService: () => {
        throw new Error("migration service should not be used by this test");
      },
      getTaskService: () => taskService,
      dispose: () => undefined,
    }),
    getConnectionSecurity: () => null,
  });
  const client = {
    connectionId: "connection-1",
    send: (message: unknown) => sent.push(message),
    close: () => undefined,
  };

  await controller.handler({ type: "remote-chat-list" }, client);
  await controller.handler({ type: "remote-chat-snapshot", taskId: "task-1" }, client);
  await controller.handler(
    { type: "remote-chat-prompt", taskId: "task-1", content: "Continue" },
    client,
  );

  assert.equal(
    sent[0] && typeof sent[0] === "object" && "type" in sent[0] ? sent[0].type : "",
    "remote-chat-tasks",
  );
  assert.equal(
    sent[1] && typeof sent[1] === "object" && "type" in sent[1] ? sent[1].type : "",
    "remote-chat-snapshot",
  );
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0]?.content, "Continue");
  const snapshot = sent[1] as { snapshot: { messages: Array<Record<string, unknown>> } };
  assert.equal(snapshot.snapshot.messages.length, 2);
  assert.equal(JSON.stringify(snapshot).includes("hidden"), false);
  controller.dispose();
});
