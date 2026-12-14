import { access, cp, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
  copyServerRuntimeNodeModules,
  patchNodePtyPrebuilds,
} from "../../../scripts/oorty-distribution/assets.mjs";

const pcDir = resolve(import.meta.dirname, "../../..");
const tauriDir = resolve(import.meta.dirname, "../src-tauri");
const resourcesDir = resolve(tauriDir, "resources");
const serverDistDir = resolve(pcDir, "packages/server/dist");
const serverEntryPath = resolve(serverDistDir, "entry-http.js");
const serverResourcesDir = resolve(resourcesDir, "server");
const cliDistDir = resolve(pcDir, "apps/oorty-cli/packages/cli/dist");
const agentResourcesDir = resolve(resourcesDir, "agent");

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!(await exists(serverEntryPath))) {
    throw new Error(
      `Missing built server entry at ${serverEntryPath}. Run "pnpm --dir pc --filter @oorty/server build" first.`,
    );
  }

  await mkdir(resourcesDir, { recursive: true });
  await writeFile(resolve(resourcesDir, ".gitkeep"), "", "utf8");

  await rm(serverResourcesDir, { recursive: true, force: true });
  await rm(agentResourcesDir, { recursive: true, force: true });
  await mkdir(serverResourcesDir, { recursive: true });

  const excludedRemoteDir = resolve(serverDistDir, "remote");
  await cp(serverDistDir, serverResourcesDir, {
    recursive: true,
    force: true,
    filter: (source) =>
      source !== excludedRemoteDir &&
      !source.startsWith(`${excludedRemoteDir}${sep}`),
  });

  await copyServerRuntimeNodeModules(serverResourcesDir);
  await patchNodePtyPrebuilds(serverResourcesDir);

  const cliEntryPath = resolve(cliDistDir, "oorty.cjs");
  if (await exists(cliEntryPath)) {
    await mkdir(agentResourcesDir, { recursive: true });
    for (const entry of ["oorty.cjs", "provider", "THIRD-PARTY-NOTICES.md"]) {
      const source = resolve(cliDistDir, entry);
      if (await exists(source)) {
        await cp(source, resolve(agentResourcesDir, entry), {
          recursive: true,
          force: true,
        });
      }
    }
    console.log(`[stage-resources] Staged server + agent resources into ${resourcesDir}`);
  } else {
    console.warn(
      `[stage-resources] ${cliEntryPath} not found; staged server resources only into ${resourcesDir}`,
    );
  }
}

await main();
