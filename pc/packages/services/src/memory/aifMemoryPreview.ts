import type { ProjectMemoryFileSummary } from "./memory.js";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const AIF_MEMORY_FILE_SUFFIX = ".ai";

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

async function isPlainDirectory(path: string): Promise<boolean> {
  try {
    const metadata = await lstat(path);
    return metadata.isDirectory() && !metadata.isSymbolicLink();
  } catch (error) {
    if (isNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}

export function isAifMemoryFileName(fileName: string): boolean {
  return fileName.length > AIF_MEMORY_FILE_SUFFIX.length && fileName.endsWith(AIF_MEMORY_FILE_SUFFIX);
}

async function listAifFilesInDirectory(
  dirPath: string,
  namePrefix = "",
): Promise<ProjectMemoryFileSummary[]> {
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if (isNotFoundError(error) || (error as NodeJS.ErrnoException).code === "ENOTDIR") {
      return [];
    }
    throw error;
  }

  const files: ProjectMemoryFileSummary[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.isSymbolicLink() || !isAifMemoryFileName(entry.name)) {
      continue;
    }
    const filePath = join(dirPath, entry.name);
    let metadata;
    try {
      metadata = await lstat(filePath);
    } catch (error) {
      if (isNotFoundError(error)) {
        continue;
      }
      throw error;
    }
    if (!metadata.isFile() || metadata.isSymbolicLink()) {
      continue;
    }
    files.push({
      name: `${namePrefix}${entry.name}`,
      path: filePath,
      kind: "aif",
      size: metadata.size,
      updatedAt: metadata.mtimeMs,
    });
  }
  return files;
}

export async function listAifMemoryFiles(
  workspacePath: string,
): Promise<ProjectMemoryFileSummary[]> {
  const workspaceRoot = resolve(workspacePath);
  const rootFiles = await listAifFilesInDirectory(workspaceRoot);
  const oortyDir = join(workspaceRoot, ".oorty");
  const nestedFiles = (await isPlainDirectory(oortyDir))
    ? await listAifFilesInDirectory(oortyDir, ".oorty/")
    : [];
  return [...rootFiles, ...nestedFiles];
}

export async function readAifHeaderSummary(params: {
  workspaceRoot: string;
  fileName: string;
}): Promise<{ content: string; updatedAt: number }> {
  const baseName = params.fileName.startsWith(".oorty/")
    ? params.fileName.slice(".oorty/".length)
    : params.fileName;
  const candidatePath = params.fileName.startsWith(".oorty/")
    ? join(params.workspaceRoot, ".oorty", baseName)
    : join(params.workspaceRoot, baseName);

  const workspaceRealPath = await realpath(params.workspaceRoot);
  const candidateRealPath = await realpath(candidatePath);
  const rel = relative(workspaceRealPath, candidateRealPath);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Project Memory path is outside workspace: ${candidatePath}`);
  }

  const metadata = await lstat(candidatePath);
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error(`AIF memory file is not a regular file: ${candidatePath}`);
  }

  const handle = await open(candidatePath, "r");
  try {
    const prefix = Buffer.alloc(40);
    const { bytesRead } = await handle.read(prefix, 0, 40, 0);
    if (bytesRead >= 40 && prefix.subarray(0, 3).toString("ascii") === "AIF") {
      const versionByte = prefix[3];
      const headerLen = prefix.readUInt32BE(4);
      if (headerLen > 0 && headerLen <= 8 * 1024 * 1024) {
        const headerBuf = Buffer.alloc(headerLen);
        const { bytesRead: headerBytesRead } = await handle.read(headerBuf, 0, headerLen, 40);
        if (headerBytesRead === headerLen) {
          const parsed = JSON.parse(headerBuf.toString("utf-8")) as {
            format_version?: string;
            project_id?: string;
            model_id?: string;
            block_index_map?: Record<
              string,
              {
                ring?: string;
                importance?: number;
                timestamp?: number;
                topic_tags?: string[];
                metadata?: { summary?: string };
              }
            >;
            graph_links?: unknown[];
          };
          const blocks = Object.entries(parsed.block_index_map ?? {});
          const ringCounts: Record<string, number> = {
            INT16_CORE: 0,
            INT8_RING: 0,
            INT2_CRUST: 0,
          };
          for (const [, entry] of blocks) {
            const ring = entry.ring ?? "INT8_RING";
            ringCounts[ring] = (ringCounts[ring] ?? 0) + 1;
          }
          return {
            content: JSON.stringify(
              {
                magic: `AIFv${versionByte}`,
                formatVersion: parsed.format_version ?? `AIF_V${versionByte}`,
                projectId: parsed.project_id ?? "",
                modelId: parsed.model_id ?? "",
                ringCounts,
                blockCount: blocks.length,
                graphLinks: (parsed.graph_links ?? []).length,
                blocks: blocks.map(([id, entry]) => ({
                  id,
                  ring: entry.ring,
                  importance: entry.importance,
                  timestamp: entry.timestamp,
                  topicTags: entry.topic_tags ?? [],
                  summary: entry.metadata?.summary,
                })),
              },
              null,
              2,
            ),
            updatedAt: metadata.mtimeMs,
          };
        }
      }
    }
    return {
      content: JSON.stringify(
        {
          format: "raw-aif",
          sizeBytes: metadata.size,
          note: "Use the native AIF Inspector to decrypt and verify blocks.",
        },
        null,
        2,
      ),
      updatedAt: metadata.mtimeMs,
    };
  } finally {
    await handle.close();
  }
}
