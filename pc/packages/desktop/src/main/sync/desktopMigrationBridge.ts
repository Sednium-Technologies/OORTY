import { MessageChannelMain } from "electron";
import type { MessagePortMain, UtilityProcess } from "electron";
import { ChannelClient, MessagePortProtocol, type IChannel } from "@oorty/rpc";
import { HostMessageTypes } from "@oorty/shared";
import {
  IDeviceMigrationService,
  IOortyTaskService,
  type DeviceMigrationService,
  type IOortyTaskService as IOortyTaskServiceShape,
} from "@oorty/services/node";
import { randomUUID } from "node:crypto";

type DesktopRemoteTaskService = Pick<
  IOortyTaskServiceShape,
  "listTasks" | "getTaskSnapshot" | "sendPrompt" | "stopGeneration"
>;

type MainMessagePort = {
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
  start(): void;
  close(): void;
};

function wrapMainPort(port: MessagePortMain): MainMessagePort {
  return {
    addEventListener: (type, listener) => {
      if (type === "message") port.on("message", (event) => listener({ data: event.data }));
    },
    removeEventListener: (type, listener) => {
      if (type === "message") port.off("message", listener as (...args: unknown[]) => void);
    },
    postMessage: (message) => port.postMessage(message as never),
    start: () => undefined,
    close: () => port.close(),
  };
}

export interface DesktopMigrationBridge {
  getService(): DeviceMigrationService;
  getTaskService(): DesktopRemoteTaskService;
  dispose(): void;
}

export function createDesktopMigrationBridge(hostProcess: UtilityProcess): DesktopMigrationBridge {
  const { port1, port2 } = new MessageChannelMain();
  const attachmentId = randomUUID();
  const requestId = randomUUID();
  const protocol = new MessagePortProtocol(wrapMainPort(port1));
  const client = new ChannelClient(protocol);
  const service = client.getChannel<DeviceMigrationService & IChannel>(
    IDeviceMigrationService.channelName,
  );
  const taskService = client.getChannel<IOortyTaskServiceShape & IChannel>(
    IOortyTaskService.channelName,
  );
  let disposed = false;

  hostProcess.postMessage(
    {
      type: HostMessageTypes.AttachServicePort,
      requestId,
      attachmentId,
      clientMode: "web-remote-replayable",
      scope: { kind: "local" },
    },
    [port2],
  );

  return {
    getService: () => service,
    getTaskService: () => taskService,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try {
        hostProcess.postMessage({
          type: HostMessageTypes.DetachServicePort,
          attachmentId,
        });
      } finally {
        client.dispose();
        port1.close();
      }
    },
  };
}
