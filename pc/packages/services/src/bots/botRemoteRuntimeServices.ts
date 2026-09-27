import {
  ChannelClient,
  MessagePortProtocol,
  ProxyChannel,
  type MessagePortLike,
  type MessagePortPayload,
} from "@oorty/rpc";
import {
  IOortyTaskService,
  type IOortyTaskService as IOortyTaskServiceShape,
} from "#src/session/oortyTaskService.js";
import {
  IOortyAgentService,
  type IOortyAgentService as IOortyAgentServiceShape,
} from "#src/oorty-agent/oortyAgent.js";
import {
  IOortySessionService,
  type IOortySessionService as IOortySessionServiceShape,
} from "#src/oorty-session/oortySession.js";
import {
  IModelSelectionService,
  type IModelSelectionService as IModelSelectionServiceShape,
} from "#src/model-provider/providerFacadeServices.js";

interface PortLike {
  on?(event: "message", listener: (event: { data: MessagePortPayload }) => void): void;
  off?(event: "message", listener: (event: { data: MessagePortPayload }) => void): void;
  addEventListener?(
    event: "message",
    listener: (event: { data: MessagePortPayload }) => void,
  ): void;
  removeEventListener?(
    event: "message",
    listener: (event: { data: MessagePortPayload }) => void,
  ): void;
  postMessage(message: MessagePortPayload): void;
  start?(): void;
  close?(): void;
}

function toMessagePortLike(port: PortLike): MessagePortLike {
  return {
    addEventListener(type, listener) {
      if (port.addEventListener) {
        port.addEventListener(type, listener);
        return;
      }
      port.on?.(type, listener);
    },
    removeEventListener(type, listener) {
      if (port.removeEventListener) {
        port.removeEventListener(type, listener);
        return;
      }
      port.off?.(type, listener);
    },
    postMessage(data) {
      port.postMessage(data);
    },
    start() {
      port.start?.();
    },
    close() {
      port.close?.();
    },
  };
}

export interface RemoteBotWorkspaceRuntimeServices {
  oortyAgentService: IOortyAgentServiceShape;
  oortyTaskService: IOortyTaskServiceShape;
  oortySessionService: IOortySessionServiceShape;
  modelSelectionService: IModelSelectionServiceShape;
}

export function createRemoteRuntimeServicesFromPort(
  port: unknown,
): RemoteBotWorkspaceRuntimeServices {
  const protocol = new MessagePortProtocol(toMessagePortLike(port as PortLike));
  const client = new ChannelClient(protocol);
  return {
    oortyAgentService: ProxyChannel.toService<IOortyAgentServiceShape>(
      client.getChannel(IOortyAgentService.channelName),
    ),
    oortyTaskService: ProxyChannel.toService<IOortyTaskServiceShape>(
      client.getChannel(IOortyTaskService.channelName),
    ),
    oortySessionService: ProxyChannel.toService<IOortySessionServiceShape>(
      client.getChannel(IOortySessionService.channelName),
    ),
    modelSelectionService: ProxyChannel.toService<IModelSelectionServiceShape>(
      client.getChannel(IModelSelectionService.channelName),
    ),
  };
}
