import { MessageChannelMain } from "electron";
import type { UtilityProcess } from "electron";
import { ChannelClient, MessagePortProtocol } from "@zcode/rpc";
import { HostMessageTypes } from "@zcode/shared";
import {
  IDeviceMigrationService,
  IZCodeTaskService,
  type DeviceMigrationService,
  type IZCodeTaskService as IZCodeTaskServiceShape,
} from "@zcode/services/node";
import { randomUUID } from "node:crypto";
import { wrapElectronPort } from "../../host/electronPort.js";

export interface DesktopMigrationBridge {
  getService(): DeviceMigrationService;
  getTaskService(): IZCodeTaskServiceShape;
  dispose(): void;
}

export function createDesktopMigrationBridge(hostProcess: UtilityProcess): DesktopMigrationBridge {
  const { port1, port2 } = new MessageChannelMain();
  const attachmentId = randomUUID();
  const requestId = randomUUID();
  const protocol = new MessagePortProtocol(wrapElectronPort(port1));
  const client = new ChannelClient(protocol);
  const service = client.getChannel<DeviceMigrationService>(IDeviceMigrationService.channelName);
  const taskService = client.getChannel<IZCodeTaskServiceShape>(IZCodeTaskService.channelName);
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
