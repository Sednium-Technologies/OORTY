import assert from "node:assert/strict";
import test from "node:test";
import { createCustomAboutDialogHtml } from "./aboutWindow.js";

test("createCustomAboutDialogHtml renders dialog without credits when omitted", () => {
  const html = createCustomAboutDialogHtml({
    applicationName: "Oorty",
    appVersion: "3.14.0",
    copyright: "© 2026 Sednium Technologies",
    optimizationLine: "Optimized for Desktop",
    versionLabel: "Version",
    okButtonLabel: "OK",
  });

  assert.ok(html.includes("Oorty"));
  assert.ok(html.includes("3.14.0"));
  assert.ok(html.includes("© 2026 Sednium Technologies"));
  assert.equal(html.includes('data-testid="about-credits"'), false);
});

test("createCustomAboutDialogHtml renders credits and escapes html correctly", () => {
  const html = createCustomAboutDialogHtml({
    applicationName: "Oorty",
    appVersion: "3.14.0",
    copyright: "© 2026 Sednium Technologies",
    optimizationLine: "Optimized for Desktop",
    versionLabel: "Version",
    okButtonLabel: "OK",
    credits: [
      { role: "Publisher", value: "Sednium Technologies" },
      { role: "Sole Developer", value: "Ayush Pal <ayush@sednium.com>" },
      { role: "Support & Feedback", value: "support@sednium.com" },
    ],
  });

  assert.ok(html.includes('data-testid="about-credits"'));
  assert.ok(html.includes('<span class="credit-role">Publisher</span>'));
  assert.ok(html.includes('<span class="credit-value">Sednium Technologies</span>'));
  assert.ok(html.includes('<span class="credit-role">Sole Developer</span>'));
  // Verifying HTML escaping
  assert.ok(html.includes("Ayush Pal &lt;ayush@sednium.com&gt;"));
  assert.ok(html.includes('<span class="credit-role">Support &amp; Feedback</span>'));
  assert.ok(html.includes('<span class="credit-value">support@sednium.com</span>'));
});

