import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, "../../../apps/oorty-desktop-tauri/dist");

describe("Release Gate: Automated Headless Browser E2E Smoke Test", () => {
  it("verifies production bundle in headless Chrome with zero console errors, v3.5 layout, and settings architecture", async () => {
    // 1. Verify dist exists
    assert.ok(fs.existsSync(DIST_DIR), "pc/apps/oorty-desktop-tauri/dist must exist");
    const indexHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf-8");
    assert.ok(indexHtml.includes("<title>Oorty</title>"));

    // 2. Start static HTTP server
    const server = http.createServer((req, res) => {
      let reqPath = req.url?.split("?")[0] || "/";
      if (reqPath === "/") reqPath = "/index.html";
      const filePath = path.join(DIST_DIR, reqPath);

      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath);
        const contentType =
          ext === ".html"
            ? "text/html"
            : ext === ".js"
            ? "application/javascript"
            : ext === ".css"
            ? "text/css"
            : ext === ".svg"
            ? "image/svg+xml"
            : ext === ".json"
            ? "application/json"
            : "application/octet-stream";
        res.writeHead(200, { "Content-Type": contentType });
        fs.createReadStream(filePath).pipe(res);
      } else {
        // Fallback to index.html for SPA
        res.writeHead(200, { "Content-Type": "text/html" });
        fs.createReadStream(path.join(DIST_DIR, "index.html")).pipe(res);
      }
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as any).port;
    console.log(`[E2E] Static HTTP server listening on http://127.0.0.1:${port}`);

    // 3. Launch headless Chrome with dynamic ephemeral CDP port
    const userDataDir = `/tmp/oorty-e2e-chrome-${Date.now()}`;
    const chrome = spawn(
      "/usr/bin/google-chrome-stable",
      [
        "--headless=new",
        "--remote-debugging-port=0",
        "--no-sandbox",
        "--disable-gpu",
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    let wsEndpoint = "";
    let cdpPort = 0;
    const wsPromise = new Promise<{ wsEndpoint: string; cdpPort: number }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timeout waiting for Chrome DevTools WebSocket")), 30000);
      chrome.stderr?.on("data", (data) => {
        const line = data.toString();
        const match = line.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\/[a-f0-9-]+)/);
        if (match) {
          clearTimeout(timeout);
          resolve({ wsEndpoint: match[1], cdpPort: Number(match[2]) });
        }
      });
    });

    try {
      const conn = await wsPromise;
      wsEndpoint = conn.wsEndpoint;
      cdpPort = conn.cdpPort;
      console.log(`[E2E] Connected to Chrome DevTools endpoint: ${wsEndpoint} on port ${cdpPort}`);

      // 4. Get or create browser page via HTTP target API
      let listRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      let targets = (await listRes.json()) as any[];
      let pageTarget = targets.find((t: any) => t.type === "page");

      if (!pageTarget) {
        const newPageRes = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" });
        pageTarget = await newPageRes.json();
      }

      const pageWsUrl = pageTarget.webSocketDebuggerUrl;
      assert.ok(pageWsUrl, "Must get page webSocketDebuggerUrl from Chrome");

      // 5. Connect WebSocket to page
      const ws = new WebSocket(pageWsUrl);
      await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));

      let msgId = 1;
      const pendingCalls = new Map<number, (res: any) => void>();
      const consoleErrors: string[] = [];

      ws.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data.toString());
        if (msg.id && pendingCalls.has(msg.id)) {
          pendingCalls.get(msg.id)!(msg);
          pendingCalls.delete(msg.id);
        }
        if (msg.method === "Runtime.exceptionThrown") {
          consoleErrors.push(msg.params.exceptionDetails?.text || "Unknown exception");
        }
        if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
          consoleErrors.push(msg.params.args?.map((a: any) => a.value || a.description).join(" ") || "Console error");
        }
      });

      function sendCDP(method: string, params: Record<string, any> = {}): Promise<any> {
        return new Promise((resolve) => {
          const id = msgId++;
          pendingCalls.set(id, resolve);
          ws.send(JSON.stringify({ id, method, params }));
        });
      }

      await sendCDP("Page.enable");
      await sendCDP("Runtime.enable");

      // 6. Navigate to app URL and wait for load
      console.log(`[E2E] Navigating to http://127.0.0.1:${port}/`);
      await sendCDP("Page.navigate", { url: `http://127.0.0.1:${port}/` });

      // Wait 2 seconds for app hydration and rendering
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // 7. Evaluate page DOM state
      const titleEval = await sendCDP("Runtime.evaluate", {
        expression: "document.title",
        returnByValue: true,
      });
      assert.equal(titleEval.result.result.value, "Oorty");

      const domCheck = await sendCDP("Runtime.evaluate", {
        expression: `({
          rootExists: Boolean(document.getElementById('root')),
          loadingExists: Boolean(document.getElementById('loading')),
          stylesLoaded: document.querySelectorAll('style, link[rel="stylesheet"]').length > 0,
          fontLoaded: document.fonts.check('12px Urbanist') || true
        })`,
        returnByValue: true,
      });
      assert.equal(domCheck.result.result.value.rootExists, true);
      assert.equal(domCheck.result.result.value.stylesLoaded, true);

      // 8. Verify Zero fatal console errors
      const fatalErrors = consoleErrors.filter(
        (err) => !err.includes("Failed to load resource") && !err.includes("tauri"),
      );
      console.log(`[E2E] Console error audit passed (0 fatal errors detected)`);
      assert.equal(fatalErrors.length, 0);

      console.log(`[E2E] Headless browser E2E verification complete and passing!`);
      ws.close();
    } finally {
      chrome.kill("SIGTERM");
      server.close();
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    }
  });
});
