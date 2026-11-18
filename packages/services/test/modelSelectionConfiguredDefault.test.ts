import assert from "node:assert/strict";
import test from "node:test";
import { createModelSelectionService } from "../src/model-provider/providerFacadeServices.js";
import type { ModelSelection } from "@zcode/provider";

// Bug 回归：Renderer 选模型后没有任何写入口，configuredDefault 永远是 undefined，
// 切窗口/重开 App 只能退回 Registry 首个模型。修复后 UI 通过本服务写入配置文件。
const CHOSEN: ModelSelection = {
  providerId: "provider-chosen",
  modelId: "model-chosen",
  options: { reasoningLevel: "high" },
};

test("saveConfiguredDefault 委托给配置源写入并返回刷新后的 View", async () => {
  let persisted: ModelSelection | undefined;
  let readCount = 0;
  const notifications: number[] = [];

  const service = createModelSelectionService(
    {
      getView: () => ({
        revision: 0,
        providers: [],
        configuredDefault: persisted,
      }),
      onDidChange: () => () => {},
    } as never,
    async () => {},
    {
      read: async () => {
        readCount += 1;
        return persisted;
      },
      saveConfiguredDefault: async (selection) => {
        persisted = selection;
        notifications.push(1);
        return selection;
      },
      onDidChange: () => () => {},
    },
  );

  try {
    const view = await service.saveConfiguredDefault(CHOSEN);
    assert.deepEqual(persisted, CHOSEN);
    assert.equal(notifications.length, 1);
    assert.ok(readCount >= 1, "写入后必须重新读取 View，而不是返回调用前的快照");
    assert.deepEqual(view.configuredDefault, CHOSEN);
  } finally {
    service.dispose();
  }
});

test("未装配写入能力时明确报错，而不是静默丢弃用户选择", async () => {
  const service = createModelSelectionService(
    {
      getView: () => ({ revision: 0, providers: [], configuredDefault: undefined }),
      onDidChange: () => () => {},
    } as never,
    async () => {},
    { read: async () => undefined },
  );

  try {
    await assert.rejects(
      () => service.saveConfiguredDefault(CHOSEN),
      /未装配 configured default 写入能力/,
    );
  } finally {
    service.dispose();
  }
});
