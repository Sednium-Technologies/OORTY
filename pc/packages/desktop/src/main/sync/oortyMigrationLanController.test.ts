import assert from "node:assert/strict";
import test from "node:test";
import { createOortyMigrationLanController } from "./oortyMigrationLanController.js";

test("remote chat list and prompt use the PC task owner and return bounded messages", async () => {
  const sent: unknown[] = [];
  const prompts: Array<Record<string, unknown>> = [];
  const createRequests: Array<Record<string, unknown>> = [];
  const listRequests: Array<Record<string, unknown>> = [];
  const snapshotRequests: Array<Record<string, unknown>> = [];
  const taskService = {
    createTask: async (params: Record<string, unknown>) => {
      createRequests.push(params);
      return {
        taskId: "task-2",
        traceId: "trace-2",
        title: "New task",
        workspacePath: "/workspace",
        createdAt: 3,
        updatedAt: 3,
        mode: "edit" as const,
      };
    },
    listTasks: async (params: Record<string, unknown>) => {
      listRequests.push(params);
      return [
        {
          taskId: "task-1",
          traceId: "trace-1",
          title: "Remote task",
          workspacePath: "/workspace",
          createdAt: 1,
          updatedAt: 2,
          mode: "edit" as const,
        },
      ];
    },
    getTaskSnapshot: async (params: Record<string, unknown>) => {
      snapshotRequests.push(params);
      return {
        meta: {
          taskId: "task-1",
          traceId: "trace-1",
          title: "Remote task",
          workspacePath: "/workspace",
          createdAt: 1,
          updatedAt: 2,
          mode: "edit" as const,
        },
        messages: [
          {
            id: "m1",
            role: "user" as const,
            content: "Hello",
            timestamp: 1,
            tools: [{ input: { secret: "hidden" } }],
          },
          { id: "m2", role: "assistant" as const, content: "Hi", timestamp: 2, thought: "private" },
        ],
      };
    },
    sendPrompt: async (params: Record<string, unknown>) => {
      prompts.push(params);
    },
    stopGeneration: async () => undefined,
  };
  const controller = createOortyMigrationLanController({
    sourceDeviceId: "pc",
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
    route: { workspacePath: "/workspace" },
    send: (message: unknown) => sent.push(message),
    close: () => undefined,
  };

  await controller.handler({ type: "remote-chat-list" }, client);
  await controller.handler({ type: "remote-chat-snapshot", taskId: "task-1" }, client);
  await controller.handler(
    { type: "remote-chat-prompt", taskId: "task-1", content: "Continue" },
    client,
  );
  await controller.handler({ type: "remote-chat-create" }, client);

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
  assert.deepEqual(listRequests[0], { workspacePath: "/workspace", workspaceIdentity: undefined });
  assert.deepEqual(snapshotRequests[0], {
    taskId: "task-1",
    workspacePath: "/workspace",
    workspaceIdentity: undefined,
    clientMode: "web-remote-replayable",
    messageLimit: 100,
    byteBudget: 256 * 1024,
    toolLimit: 0,
  });
  assert.deepEqual(createRequests[0], {
    workspacePath: "/workspace",
    workspaceIdentity: undefined,
  });
  const created = sent[3] as { type: string; taskId: string };
  assert.equal(created.type, "remote-chat-created");
  assert.equal(created.taskId, "task-2");
  const snapshot = sent[1] as { snapshot: { messages: Array<Record<string, unknown>> } };
  assert.equal(snapshot.snapshot.messages.length, 2);
  assert.equal(JSON.stringify(snapshot).includes("hidden"), false);
  controller.dispose();
});
