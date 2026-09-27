import type { OortySessionStateSnapshot } from "@oorty/shared";
import type {
  OortySessionWorkspaceTarget,
  OortyTaskTarget,
} from "#src/oorty-session/oortySession.js";

function getWorkspaceKey(target: OortySessionWorkspaceTarget): string {
  return target.workspaceIdentity?.trim() || target.workspacePath;
}

function getSessionScopedKey(target: OortyTaskTarget): string {
  return `${getWorkspaceKey(target)}\0${target.sessionId}`;
}

export function createOortyDeferredDraftRegistry() {
  const sessionKeys = new Set<string>();

  return {
    remember(params: OortySessionWorkspaceTarget, snapshot: OortySessionStateSnapshot): void {
      sessionKeys.add(
        getSessionScopedKey({
          workspacePath: snapshot.session.workspace.workspacePath,
          workspaceIdentity:
            snapshot.session.workspace.workspaceIdentity ?? params.workspaceIdentity,
          sessionId: snapshot.session.sessionId,
        }),
      );
    },

    has(target: OortyTaskTarget): boolean {
      return sessionKeys.has(getSessionScopedKey(target));
    },

    forget(target: OortyTaskTarget): void {
      sessionKeys.delete(getSessionScopedKey(target));
    },
  };
}
