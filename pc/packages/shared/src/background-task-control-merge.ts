import type { OortyBackgroundTaskControlItem } from "./background-task-controls.js";

export function mergeOortyBackgroundTaskControlItems(
  current: readonly OortyBackgroundTaskControlItem[],
  updates: readonly OortyBackgroundTaskControlItem[],
): OortyBackgroundTaskControlItem[] {
  const jobsById = new Map(current.map((job) => [job.jobId, job] as const));
  for (const job of updates) {
    jobsById.set(job.jobId, job);
  }
  return Array.from(jobsById.values());
}
