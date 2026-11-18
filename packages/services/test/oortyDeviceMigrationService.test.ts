import assert from "node:assert/strict";
import test from "node:test";
import {
  createPortableChatFromPcConversation,
  mergePortableChats,
  projectPcSettings,
  toPcImportedHistory,
} from "../src/device-migration/portableMigration.js";

const sourceDeviceId = "pc-source";

test("projects PC text/reasoning into a portable chat and drops runtime-only parts", async () => {
  const chat = await createPortableChatFromPcConversation({
    sourceDeviceId,
    session: {
      id: "session-1",
      title: "Release notes",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_060_000,
    },
    messages: [
      {
        id: "message-1",
        role: "user",
        createdAt: 1_700_000_000_000,
        text: "Please review this",
        providerLabel: "Example",
        modelLabel: "example-model",
        citations: [{ title: "Guide", url: "https://docs.example.test/guide" }],
      },
      {
        id: "message-2",
        role: "assistant",
        createdAt: 1_700_000_060_000,
        text: "Reviewed",
        reasoning: "Checked the request",
        parentMessageId: "message-1",
      },
    ],
    ignoredRuntimeFields: {
      toolInput: "must not be exported",
      workspacePath: "/private/workspace",
    },
  });

  assert.equal(chat.title, "Release notes");
  assert.equal(chat.messages.length, 2);
  assert.equal(chat.messages[0]?.role, "user");
  assert.equal(chat.messages[1]?.reasoning, "Checked the request");
  assert.equal(chat.messages[1]?.forkedFrom?.messageId, chat.messages[0]?.messageId);
  assert.equal(JSON.stringify(chat).includes("must not be exported"), false);
  assert.equal(JSON.stringify(chat).includes("/private/workspace"), false);
});

test("converts a portable chat to the existing PC session import contract", async () => {
  const chat = await createPortableChatFromPcConversation({
    sourceDeviceId,
    session: {
      id: "session-2",
      title: "Imported chat",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_060_000,
    },
    messages: [
      {
        id: "message-1",
        role: "user",
        createdAt: 1_700_000_000_000,
        text: "Hello",
      },
      {
        id: "message-2",
        role: "assistant",
        createdAt: 1_700_000_060_000,
        text: "Hi",
      },
    ],
  });

  const history = toPcImportedHistory(chat);
  assert.equal(history.source, "claudeCode");
  assert.equal(history.title, "Imported chat");
  assert.equal(history.messages.length, 2);
  assert.equal(history.messages[0]?.role, "user");
  assert.equal(history.messages[1]?.content, "Hi");
});

test("settings projection is an allowlist and never serializes secrets or device paths", () => {
  const settings = projectPcSettings({
    theme: "dark",
    locale: "en-US",
    quickSystemInstruction: "Be concise",
    generation: { temperature: 0.2, topP: 0.9, maxTokens: 4096 },
    dataBaseDir: "/home/private/.zcode",
    lastWorkspaceSession: { workspacePath: "/home/private/workspace" },
    providerCredentials: { openai: "secret" },
    terminal: { shell: "/bin/bash" },
  });

  assert.deepEqual(settings, {
    theme: "dark",
    locale: "en-US",
    prompts: [
      { id: "00000000-0000-4000-8000-000000000000", name: "Quick prompt", content: "Be concise" },
    ],
    generationDefaults: { temperature: 0.2, topP: 0.9, maxOutputTokens: 4096 },
  });
  assert.equal(JSON.stringify(settings).includes("secret"), false);
  assert.equal(JSON.stringify(settings).includes("/home/private"), false);
});

test("merges duplicate records idempotently and creates a conflict copy for divergent content", async () => {
  const first = await createPortableChatFromPcConversation({
    sourceDeviceId,
    session: { id: "same", title: "Original", createdAt: 1, updatedAt: 2 },
    messages: [{ id: "m1", role: "user", createdAt: 1, text: "same" }],
  });
  const duplicate = await createPortableChatFromPcConversation({
    sourceDeviceId,
    session: { id: "same", title: "Original", createdAt: 1, updatedAt: 2 },
    messages: [{ id: "m1", role: "user", createdAt: 1, text: "same" }],
  });
  const divergent = await createPortableChatFromPcConversation({
    sourceDeviceId,
    session: { id: "same", title: "Changed", createdAt: 1, updatedAt: 3 },
    messages: [{ id: "m1", role: "user", createdAt: 1, text: "changed" }],
  });

  const unchanged = mergePortableChats([first], [duplicate]);
  assert.equal(unchanged.conflicts.length, 0);
  assert.equal(unchanged.chats.length, 1);
  assert.equal(unchanged.chats[0]?.title, "Original");

  const conflicted = mergePortableChats([first], [divergent]);
  assert.equal(conflicted.conflicts.length, 1);
  assert.equal(conflicted.chats.length, 2);
  assert.equal(conflicted.chats[1]?.title, "Changed (conflict)");
});
