import { BrowserWindow, ipcMain } from "electron";
import { OortyLANSyncServer, type OortySyncRoute } from "./lanServer.js";
import { readStoredRelayUrl, writeStoredRelayUrl } from "./relaySettings.js";

function assertDesktopSender(event: Electron.IpcMainInvokeEvent): void {
  if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) {
    throw new Error("Oorty sync IPC rejected a child frame");
  }
  const rawUrl = event.senderFrame?.url ?? event.sender.getURL();
  try {
    const url = new URL(rawUrl);
    const isFileRenderer = url.protocol === "file:";
    const isLocalDevRenderer =
      url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if (!isFileRenderer && !isLocalDevRenderer) {
      throw new Error("Oorty sync IPC is only available to the desktop renderer");
    }
  } catch {
    throw new Error("Oorty sync IPC rejected an invalid renderer URL");
  }
}

export interface RegisterLANSyncIpcHandlersOptions {
  resolveRoute?: (windowId: number) => OortySyncRoute;
  resolveRelayUrl?: () => string | undefined;
}

function defaultRelayUrl(): string | undefined {
  const value = process.env.OORTY_SYNC_RELAY_URL?.trim();
  return value || readStoredRelayUrl();
}

function normalizeRelayUrlInput(value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string") throw new Error("Invalid Oorty relay URL");
  const url = new URL(value.trim());
  if (url.protocol !== "wss:" && url.protocol !== "ws:") {
    throw new Error("Oorty relay URL must use ws:// or wss://");
  }
  return url.toString();
}

export function registerLANSyncIpcHandlers(options: RegisterLANSyncIpcHandlersOptions = {}): void {
  const syncServer = OortyLANSyncServer.getInstance();
  const resolveRelayUrl = options.resolveRelayUrl ?? defaultRelayUrl;

  ipcMain.handle("oorty:sync:get-status", async (event) => {
    assertDesktopSender(event);
    return syncServer.getSessionInfo();
  });

  ipcMain.handle("oorty:sync:start", async (event, port?: number) => {
    assertDesktopSender(event);
    if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65_535)) {
      throw new Error("Invalid Oorty sync port");
    }
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const route = senderWindow ? options.resolveRoute?.(senderWindow.id) : undefined;
    return syncServer.start(port, route, resolveRelayUrl());
  });

  ipcMain.handle("oorty:sync:stop", async (event) => {
    assertDesktopSender(event);
    await syncServer.stop();
    return syncServer.getSessionInfo();
  });

  ipcMain.handle("oorty:sync:set-relay-url", async (event, value: unknown) => {
    assertDesktopSender(event);
    const url = normalizeRelayUrlInput(value);
    writeStoredRelayUrl(url);
    return syncServer.configureRelay(url ?? undefined);
  });

  ipcMain.handle("oorty:sync:refresh-token", async (event) => {
    assertDesktopSender(event);
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const route = senderWindow ? options.resolveRoute?.(senderWindow.id) : undefined;
    await syncServer.stop();
    return syncServer.start(undefined, route, resolveRelayUrl());
  });
}
