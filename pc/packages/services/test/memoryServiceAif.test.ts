import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createMemoryService } from "../src/memory/memoryService.js";
import { setDataBaseDir } from "../src/paths.js";

test("AIF workspace memory is listed with markdown project memory", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "oorty-aif-memory-data-"));
  const workspaceDir = await mkdtemp(join(tmpdir(), "oorty-aif-memory-workspace-"));
  setDataBaseDir(dataDir);
  try {
    await writeFile(join(workspaceDir, "default_project.ai"), "AIF V4 checkpoint file");
    const service = createMemoryService();

    const catalog = await service.listProjectMemories({ workspacePaths: [workspaceDir] });
    const workspace = catalog.find((entry) =>
      entry.files.some((file) => file.name === "default_project.ai"),
    );

    assert.ok(workspace);
    const aif = workspace.files.find((file) => file.name === "default_project.ai");
    assert.equal(aif?.kind, "aif");
    assert.equal(aif?.path, join(workspaceDir, "default_project.ai"));
  } finally {
    setDataBaseDir(null);
    await rm(dataDir, { recursive: true, force: true });
    await rm(workspaceDir, { recursive: true, force: true });
  }
});
