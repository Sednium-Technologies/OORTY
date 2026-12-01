import assert from "node:assert/strict";
import test from "node:test";
import type { ModelSelection, ModelSelectionFacade, ModelSelectionView } from "@oorty/provider";
import {
  createModelSelectionService,
  type ModelSelectionConfiguredDefaultSource,
} from "../src/model-provider/providerFacadeServices.js";

function createMockFacade(initialDefault?: ModelSelection): ModelSelectionFacade {
  const listeners = new Set<() => void>();
  return {
    onDidChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getView(configuredDefault, revision = 1): ModelSelectionView {
      const activeDefault = configuredDefault ?? initialDefault ?? { providerId: "p1", modelId: "m1" };
      return {
        preferredSelection: activeDefault,
        providers: [
          {
            id: activeDefault.providerId,
            name: activeDefault.providerId,
            enabled: true,
            issues: [],
            models: [
              {
                id: activeDefault.modelId,
                displayName: activeDefault.modelId,
                enabled: true,
                issues: [],
              },
            ],
          },
        ],
        revision,
      };
    },
  };
}

test("saveConfiguredDefault persists selection and returns updated view", async () => {
  let stored: ModelSelection | undefined = { providerId: "opencode", modelId: "zen" };
  const source: ModelSelectionConfiguredDefaultSource = {
    async read() {
      return stored;
    },
    async saveConfiguredDefault(selection) {
      stored = selection;
      return stored;
    },
  };

  const facade = createMockFacade();
  const service = createModelSelectionService(facade, async () => {}, source);

  const initialView = await service.getView();
  assert.deepEqual(initialView.preferredSelection, { providerId: "opencode", modelId: "zen" });

  const updatedView = await service.saveConfiguredDefault({
    providerId: "anthropic",
    modelId: "claude-3-5-sonnet",
  });

  assert.deepEqual(stored, { providerId: "anthropic", modelId: "claude-3-5-sonnet" });
  assert.deepEqual(updatedView.preferredSelection, {
    providerId: "anthropic",
    modelId: "claude-3-5-sonnet",
  });

  service.dispose();
});

test("saveConfiguredDefault fails cleanly when source missing or service disposed", async () => {
  const facade = createMockFacade();
  const serviceNoSource = createModelSelectionService(facade);

  await assert.rejects(
    () => serviceNoSource.saveConfiguredDefault({ providerId: "p1", modelId: "m1" }),
    /未装配 configured default 写入能力/,
  );

  let stored: ModelSelection | undefined;
  const source: ModelSelectionConfiguredDefaultSource = {
    async read() {
      return stored;
    },
    async saveConfiguredDefault(selection) {
      stored = selection;
      return stored;
    },
  };

  const service = createModelSelectionService(facade, async () => {}, source);
  service.dispose();

  await assert.rejects(
    () => service.saveConfiguredDefault({ providerId: "p1", modelId: "m1" }),
    /已 dispose/,
  );
});
