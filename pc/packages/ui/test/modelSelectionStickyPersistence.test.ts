import assert from "node:assert/strict";
import test from "node:test";
import type { ModelSelectionView } from "@oorty/services";
import {
  isSelectionInView,
  resolveDraftInitialModelSelection,
  readGlobalLastModelSelection,
  persistGlobalLastModelSelection,
} from "../src/lib/composerRecent.js";
import { initializeNewTaskDraft } from "../src/v4/composer/newTaskDraft.js";
import type { V4ComposerDraft } from "../src/v4/composer/composerDraftStore.js";

const mockView: ModelSelectionView = {
  revision: 1,
  providers: [
    {
      providerId: "openai",
      providerName: "OpenAI",
      models: [
        {
          modelId: "gpt-4o",
          displayName: "GPT-4o",
          config: {
            optionSpecs: {
              reasoningLevel: { values: [] }, // No reasoning options
            },
          },
        },
        {
          modelId: "o3-mini",
          displayName: "o3-mini",
          config: {
            optionSpecs: {
              reasoningLevel: { values: ["low", "medium", "high"] },
            },
          },
        },
      ],
    },
  ],
  preferredSelection: {
    providerId: "openai",
    modelId: "gpt-4o",
  },
};

test("isSelectionInView returns true for models without reasoning options", () => {
  const selection = { providerId: "openai", modelId: "gpt-4o" };
  assert.equal(isSelectionInView(mockView, selection), true);
});

test("isSelectionInView checks reasoning level when model has reasoning options", () => {
  const validReasoning = {
    providerId: "openai",
    modelId: "o3-mini",
    options: { reasoningLevel: "high" },
  };
  assert.equal(isSelectionInView(mockView, validReasoning), true);

  const missingReasoning = {
    providerId: "openai",
    modelId: "o3-mini",
  };
  assert.equal(isSelectionInView(mockView, missingReasoning), false);
});

test("resolveDraftInitialModelSelection retains models without reasoning options", () => {
  const recent = { providerId: "openai", modelId: "gpt-4o" };
  const resolved = resolveDraftInitialModelSelection(mockView, recent);
  assert.equal(resolved.invalidated, false);
  assert.deepEqual(resolved.selection, recent);
});

test("initializeNewTaskDraft prioritizes draft.modelSelection if valid", () => {
  const existingDraft: V4ComposerDraft = {
    text: "Fix bug",
    updatedAt: 1234,
    modelSelection: { providerId: "openai", modelId: "gpt-4o" },
  };

  const initialized = initializeNewTaskDraft(
    existingDraft,
    "/workspace/test",
    undefined,
    mockView,
  );

  assert.deepEqual(initialized.modelSelection, { providerId: "openai", modelId: "gpt-4o" });
});

test("initializeNewTaskDraft falls back to globalLastModelSelection when workspace has no recent", () => {
  const mockStorage: Record<string, string> = {};
  const fakeLocalStorage = {
    getItem: (key: string) => mockStorage[key] ?? null,
    setItem: (key: string, val: string) => {
      mockStorage[key] = val;
    },
    removeItem: (key: string) => {
      delete mockStorage[key];
    },
  };

  persistGlobalLastModelSelection(
    { providerId: "openai", modelId: "gpt-4o" },
    fakeLocalStorage as any,
  );

  const emptyDraft: V4ComposerDraft = {
    text: "",
    updatedAt: 1000,
  };

  const initialized = initializeNewTaskDraft(
    emptyDraft,
    "/workspace/brand-new",
    undefined,
    mockView,
    fakeLocalStorage as any,
  );

  assert.deepEqual(initialized.modelSelection, { providerId: "openai", modelId: "gpt-4o" });
});
