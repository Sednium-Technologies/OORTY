import type { WorkspacePurpose, OortyTaskMeta } from "@oorty/shared";

export type OortyTaskListKind = "pinned" | "archived" | "timeline" | "active";
export type OortyTaskListSortBy = "created" | "updated";

export interface OortyTaskListWorkspaceScope {
  workspacePath: string;
  workspaceIdentity?: string;
  workspacePurpose?: WorkspacePurpose;
}

export interface OortyTaskListQuery {
  kind: OortyTaskListKind;
  workspaceScopes: OortyTaskListWorkspaceScope[];
  sortBy: OortyTaskListSortBy;
  search?: string;
  limit?: number;
}

export type OortyTaskListItem = OortyTaskMeta & {
  searchSnippet?: string;
  searchSnippets?: string[];
};

export interface OortyTaskListResult {
  items: OortyTaskListItem[];
  total: number;
  hasMore: boolean;
}

export type OortyTaskGroupColor =
  | "gray"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple";

export interface OortyTaskGroup {
  id: string;
  title: string;
  color: OortyTaskGroupColor;
  createdAt: number;
  updatedAt: number;
}

export interface OortyGroupedTaskRef {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}

export type OortyGroupedTaskViewTopLevelNodeRef =
  | { type: "group"; groupId: string }
  | { type: "task"; task: OortyGroupedTaskRef };

export type OortyGroupedTaskViewNode =
  | {
      type: "group";
      group: OortyTaskGroup;
      tasks: OortyTaskListItem[];
      sortOrder?: number;
    }
  | {
      type: "task";
      task: OortyTaskListItem;
      sortOrder?: number;
    };

export interface OortyGroupedTaskView {
  nodes: OortyGroupedTaskViewNode[];
}

export interface OortyGroupedTaskViewQuery {
  workspaceScopes: OortyTaskListWorkspaceScope[];
  includeAllWorkspaces?: boolean;
}

// ── grouped 原始结构（不 join tasks 表）──
// grouped 视图的任务数据源迁到 sessions-index 后，服务端只提供分组结构
// （task_groups / task_group_members / task_group_view_node_orders），
// 由客户端与 sessions-index 会话做 join。

/** 组成员引用（不含任务 meta；task 内容由 sessions-index 提供）。 */
export interface OortyGroupedTaskViewStructureMember {
  groupId: string;
  /** 服务端口径 workspaceKey（resolveWorkspaceKey：identity ?? path），join 匹配键。 */
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
  /** null = 尚未落 sort_order（新加入组）；客户端按 addedAt 降序补内存序。 */
  sortOrder: number | null;
  addedAt: number;
}

/** 顶层节点排序（task_group_view_node_orders，node_key 已解析为结构化引用）。 */
export type OortyGroupedTaskViewStructureTopOrder =
  | { type: "group"; groupId: string; sortOrder: number }
  | { type: "task"; workspaceKey: string; taskId: string; sortOrder: number };

export interface OortyGroupedTaskViewStructure {
  /** 已按 workspaceScopes 可见性过滤的 group（bootstrap workspace group 只在其 workspace 可见）。 */
  groups: OortyTaskGroup[];
  /** 全量组成员（含不可见 group 的成员——顶层排除规则需要全量判断）。 */
  members: OortyGroupedTaskViewStructureMember[];
  topLevelOrders: OortyGroupedTaskViewStructureTopOrder[];
}

export interface OortyGroupedTaskViewOrderInput {
  workspaceScopes: OortyTaskListWorkspaceScope[];
  topLevelNodes: OortyGroupedTaskViewTopLevelNodeRef[];
  groups: Array<{
    groupId: string;
    taskRefs: OortyGroupedTaskRef[];
  }>;
}

export interface OortyWorkspaceEventSubscriptionParams {
  workspacePath: string;
  workspaceIdentity?: string;
}
