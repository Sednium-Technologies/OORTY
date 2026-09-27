import {
  collectVisibleOortyBackgroundTaskControlItems,
  getOortyBackgroundTaskControlItemElapsedMs,
  isActiveOortyBackgroundTaskControlItem,
  parseOortyBackgroundTaskControlItems,
  type OortyBackgroundTaskControlItem,
  type OortyBackgroundTaskControlStatus,
} from "./background-task-controls.js";

export type OortyBackgroundBashJobStatus = OortyBackgroundTaskControlStatus;
export type OortyBackgroundBashJob = OortyBackgroundTaskControlItem & {
  taskKind: "bash";
};

export function parseOortyBackgroundBashJobs(value: unknown): OortyBackgroundBashJob[] {
  return parseOortyBackgroundTaskControlItems(value).filter(isBackgroundBashJob);
}

export function isActiveOortyBackgroundBashJob(job: OortyBackgroundBashJob): boolean {
  return isActiveOortyBackgroundTaskControlItem(job);
}

export function getOortyBackgroundBashJobElapsedMs(
  job: OortyBackgroundBashJob,
  now = Date.now(),
): number {
  return getOortyBackgroundTaskControlItemElapsedMs(job, now);
}

export function collectVisibleOortyBackgroundBashJobs(
  jobs: readonly OortyBackgroundBashJob[],
  now = Date.now(),
  thresholdMs = 30_000,
): Array<OortyBackgroundBashJob & { elapsedMs: number }> {
  return collectVisibleOortyBackgroundTaskControlItems(jobs, now, thresholdMs) as Array<
    OortyBackgroundBashJob & { elapsedMs: number }
  >;
}

function isBackgroundBashJob(job: OortyBackgroundTaskControlItem): job is OortyBackgroundBashJob {
  return job.taskKind === "bash";
}
