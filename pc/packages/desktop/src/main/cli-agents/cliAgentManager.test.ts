import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { createCliAgentManager } from "./cliAgentManager.js";

test("detectInstalledAgents finds agent binary in relative home directory", () => {
  const homeDir = "/home/testuser";
  const fakeFs = new Set<string>([
    "/home/testuser/.opencode/bin/opencode",
    "/home/testuser/.local/bin/claude",
  ]);

  const manager = createCliAgentManager({
    homeDir,
    env: { PATH: "" },
    existsSyncImpl: (p: string) => fakeFs.has(p),
    spawnSyncImpl: () => ({ status: 0, stdout: "1.2.3\n", stderr: "", pid: 100, output: [], signal: null } as any),
  });

  const agents = manager.detectInstalledAgents();
  const opencode = agents.find((a) => a.id === "opencode");
  assert.ok(opencode);
  assert.equal(opencode.installed, true);
  assert.equal(opencode.binaryPath, "/home/testuser/.opencode/bin/opencode");
  assert.equal(opencode.version, "1.2.3");
  assert.equal(opencode.status, "idle");

  const claude = agents.find((a) => a.id === "claude");
  assert.ok(claude);
  assert.equal(claude.installed, true);
  assert.equal(claude.binaryPath, "/home/testuser/.local/bin/claude");

  const commandcode = agents.find((a) => a.id === "commandcode");
  assert.ok(commandcode);
  assert.equal(commandcode.installed, false);
  assert.equal(commandcode.binaryPath, null);
});

test("detectInstalledAgents finds agent on PATH", () => {
  const fakeFs = new Set<string>([
    "/opt/custom/bin/cursor",
    "/home/testuser/.gemini/antigravity/bin/agy",
  ]);

  const manager = createCliAgentManager({
    homeDir: "/home/testuser",
    env: { PATH: "/bin:/usr/bin:/opt/custom/bin" },
    existsSyncImpl: (p: string) => fakeFs.has(p),
    spawnSyncImpl: () => ({ status: 0, stdout: "0.45.0\n", stderr: "", pid: 101, output: [], signal: null } as any),
  });

  const agents = manager.detectInstalledAgents();
  const cursor = agents.find((a) => a.id === "cursor");
  assert.ok(cursor);
  assert.equal(cursor.installed, true);
  assert.equal(cursor.binaryPath, "/opt/custom/bin/cursor");

  const antigravity = agents.find((a) => a.id === "antigravity");
  assert.ok(antigravity);
  assert.equal(antigravity.installed, true);
  assert.equal(antigravity.binaryPath, "/home/testuser/.gemini/antigravity/bin/agy");
});

test("startBackgroundAgent and stopBackgroundAgent lifecycle", () => {
  const fakeFs = new Set<string>(["/usr/bin/opencode"]);

  class MockProcess extends EventEmitter {
    public pid = 12345;
    public killed = false;
    public kill(signal?: string) {
      this.killed = true;
      this.emit("exit", 0, signal);
      return true;
    }
  }

  const manager = createCliAgentManager({
    homeDir: "/home/testuser",
    env: { PATH: "" },
    existsSyncImpl: (p: string) => fakeFs.has(p),
    spawnImpl: () => new MockProcess() as any,
  });

  const startRes = manager.startBackgroundAgent("opencode", ["--debug"]);
  assert.equal(startRes.success, true);
  assert.equal(startRes.pid, 12345);

  const agentsAfterStart = manager.detectInstalledAgents();
  const opencodeRunning = agentsAfterStart.find((a) => a.id === "opencode");
  assert.equal(opencodeRunning?.status, "running");

  const stopRes = manager.stopBackgroundAgent("opencode");
  assert.equal(stopRes.success, true);

  const agentsAfterStop = manager.detectInstalledAgents();
  const opencodeStopped = agentsAfterStop.find((a) => a.id === "opencode");
  assert.equal(opencodeStopped?.status, "idle");
});

test("startBackgroundAgent rejects uninstalled agents", () => {
  const manager = createCliAgentManager({
    homeDir: "/empty",
    env: { PATH: "" },
    existsSyncImpl: () => false,
  });

  const res = manager.startBackgroundAgent("commandcode");
  assert.equal(res.success, false);
  assert.match(res.error ?? "", /not installed/);
});

test("stopBackgroundAgent rejects non-running agents", () => {
  const manager = createCliAgentManager({
    homeDir: "/empty",
    env: { PATH: "" },
    existsSyncImpl: () => false,
  });

  const res = manager.stopBackgroundAgent("opencode");
  assert.equal(res.success, false);
  assert.match(res.error ?? "", /not running/);
});

test("getCliAgentModels returns model definitions", () => {
  const manager = createCliAgentManager({
    homeDir: "/empty",
    env: { PATH: "" },
    existsSyncImpl: () => false,
  });

  const models = manager.getCliAgentModels();
  assert.ok(models.length > 0);
  assert.ok(models.some((m) => m.agentId === "opencode"));
  assert.ok(models.some((m) => m.agentId === "claude"));
  assert.ok(models.some((m) => m.agentId === "commandcode"));
  assert.ok(models.some((m) => m.agentId === "antigravity"));
});
