import assert from "node:assert/strict";
import test from "node:test";
import { resolveInitialModelSelection } from "../src/model-selection-config.js";
import { resolveEffectiveModelSelection } from "../src/effective-model-selection.js";
import type { ProviderRegistryView } from "../src/registry.js";

// Bug 回归：用户在 Composer 选中的模型此前不会写进任何持久来源，
// 切窗口/重开 App 后 resolveInitialModelSelection 退回 Registry 首个模型。
// 修复后 configuredDefault 成为唯一 owner，新窗口必须原样恢复用户的选择。
function makeRegistry(): ProviderRegistryView {
  return {
    revision: 1,
    providers: [
      {
        providerId: "provider-first",
        config: { visibility: "visible" },
        models: [
          {
            modelId: "model-first",
            config: { optionSpecs: { reasoningLevel: { values: ["low", "high"] } } },
          },
        ],
      },
      {
        providerId: "provider-chosen",
        config: { visibility: "visible" },
        models: [
          {
            modelId: "model-chosen",
            config: { optionSpecs: { reasoningLevel: { values: ["low", "high"] } } },
          },
        ],
      },
    ],
  };
}

// 与 Composer 点选模型后 completeNewModelSelection 产出的形状一致：身份 + 档位。
const CHOSEN_SELECTION = {
  providerId: "provider-chosen",
  modelId: "model-chosen",
  options: { reasoningLevel: "high" },
};

test("configured default 命中时按用户选中的模型初始化，而不是 Registry 首个模型", () => {
  const resolved = resolveInitialModelSelection({
    configuredDefault: CHOSEN_SELECTION,
    registry: makeRegistry(),
  });

  assert.equal(resolved.source, "configured-default");
  assert.equal(resolved.source === "none" ? null : resolved.selection.providerId, "provider-chosen");
  assert.equal(resolved.source === "none" ? null : resolved.selection.modelId, "model-chosen");
  assert.equal(
    resolved.source === "none" ? null : resolved.selection.options?.reasoningLevel,
    "high",
  );
});

test("只存身份、缺 Reasoning 档位的选择会被判为不可选（防止退化成无效修复）", () => {
  // validateModelSelectionOptions 对缺档位一律返回 reasoning-level-missing。
  // 写入端必须连档位一起持久化，否则这个持久化等于没写。
  const resolved = resolveInitialModelSelection({
    configuredDefault: { providerId: "provider-chosen", modelId: "model-chosen" },
    registry: makeRegistry(),
  });

  assert.equal(resolved.source, "registry-fallback");
  assert.equal(resolved.source === "none" ? null : resolved.selection.providerId, "provider-first");
});

test("没有 configured default 时才回退到 Registry 首个模型", () => {
  const resolved = resolveInitialModelSelection({ registry: makeRegistry() });

  assert.equal(resolved.source, "registry-fallback");
  assert.equal(resolved.source === "none" ? null : resolved.selection.providerId, "provider-first");
});

test("configured default 指向已被停用的 Provider 时丢弃该偏好并回退", () => {
  // Bug 1 的直接表现：停用 Provider 后旧的 configured default 不再可选，
  // 但仍必须给出一个可执行的初始选择，而不是返回 none 把用户锁死。
  const resolved = resolveInitialModelSelection({
    configuredDefault: { providerId: "provider-disabled", modelId: "model-disabled" },
    registry: makeRegistry(),
  });

  assert.equal(resolved.source, "registry-fallback");
  assert.equal(resolved.source === "none" ? null : resolved.selection.providerId, "provider-first");
});

test("Provider 被移出 Registry 时有效选择判定为 provider-not-found", () => {
  const result = resolveEffectiveModelSelection({
    selection: { providerId: "provider-disabled", modelId: "model-disabled" },
    registry: makeRegistry(),
    classifyProvider: () => "ordinary",
  });

  assert.equal(result.effectiveSelection, null);
  assert.equal(result.selectionIssue, "provider-not-found");
});

test("停用 Provider 后仍能解析出下一个可执行的 Provider 选择", () => {
  // Bug 1 修复依据：失效只影响"下一次执行用什么"，Composer 用 preferredSelection
  // 兜底后仍绑定到 provider-chosen，用户不必删掉 Provider 才能继续。
  const chosen = resolveEffectiveModelSelection({
    selection: { providerId: "provider-chosen", modelId: "model-chosen" },
    registry: makeRegistry(),
    classifyProvider: () => "ordinary",
  });

  assert.equal(chosen.effectiveSelection?.providerId, "provider-chosen");
  assert.equal(chosen.effectiveSelection?.modelId, "model-chosen");
});
