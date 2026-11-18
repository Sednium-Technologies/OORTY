import assert from "node:assert/strict";
import test from "node:test";
import { createAboutSnapshot, formatAboutDetail } from "./about.js";
import { createCustomAboutDialogHtml } from "./aboutWindow.js";

// Bug 回归：About/元数据视图此前没有任何开发者与许可信息，只有 copyright 一行。
// 修复后署名、许可与官网地址既进入快照（供日志导出），也进入可见的 About 卡片。
const baseOptions = {
  appVersion: "3.14.0",
  buildMetadata: null,
  environment: "production",
  runtimeVersions: { electron: "41.0.0", chrome: "140", node: "24.14.0", v8: "14.0" },
  osInfo: {
    type: "Linux",
    platform: "linux",
    release: "6.18",
    version: "#1",
    arch: "x64",
    hostname: "test-host",
  },
};

test("快照携带默认的开发者、许可与官网署名", () => {
  const snapshot = createAboutSnapshot(baseOptions);

  assert.equal(snapshot.author, "Sednium Technologies");
  assert.equal(snapshot.license, "Apache-2.0");
  assert.equal(snapshot.homepage, "https://oorty.sednium.com");
});

test("署名可注入，便于打包元数据与 About 保持同一来源", () => {
  const snapshot = createAboutSnapshot({
    ...baseOptions,
    credits: { author: "Someone Else" },
  });

  assert.equal(snapshot.author, "Someone Else");
  // 未覆盖的字段仍回落到默认值，不能因为局部注入丢许可信息。
  assert.equal(snapshot.license, "Apache-2.0");
});

test("日志导出的详情包含署名段落", () => {
  const detail = formatAboutDetail(createAboutSnapshot(baseOptions));

  assert.match(detail, /Author: Sednium Technologies/);
  assert.match(detail, /License: Apache-2\.0/);
  assert.match(detail, /Homepage: https:\/\/oorty\.sednium\.com/);
});

test("About 卡片渲染署名、许可与官网地址", () => {
  const html = createCustomAboutDialogHtml({
    applicationName: "Oorty",
    appVersion: "3.14.0",
    copyright: "Copyright © 2026 Sednium. All rights reserved.",
    optimizationLine: "",
    versionLabel: "version",
    okButtonLabel: "OK",
    authorLine: "Developer: Sednium Technologies",
    licenseLine: "License: Apache-2.0",
    homepage: "https://oorty.sednium.com",
  });

  assert.match(html, /Developer: Sednium Technologies/);
  assert.match(html, /License: Apache-2\.0/);
  assert.match(html, /https:\/\/oorty\.sednium\.com/);
});

test("署名缺省时不渲染空行，旧的调用方不会多出空块", () => {
  const html = createCustomAboutDialogHtml({
    applicationName: "Oorty",
    appVersion: "3.14.0",
    copyright: "Copyright © 2026 Sednium. All rights reserved.",
    optimizationLine: "",
    versionLabel: "version",
    okButtonLabel: "OK",
  });

  assert.doesNotMatch(html, /Developer:/);
  assert.doesNotMatch(html, /License:/);
});

test("署名文本按 HTML 转义，避免注入到自绘 About 页面", () => {
  const html = createCustomAboutDialogHtml({
    applicationName: "Oorty",
    appVersion: "3.14.0",
    copyright: "Copyright © 2026 Sednium. All rights reserved.",
    optimizationLine: "",
    versionLabel: "version",
    okButtonLabel: "OK",
    authorLine: '<img src=x onerror="alert(1)">',
  });

  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x/);
});
