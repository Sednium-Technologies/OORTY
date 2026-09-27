import type { Event, IDisposable } from "@oorty/rpc";
import type { OortyProtocolMessage } from "@oorty/shared";

export type OortyProtocolTransportKind = "stdio" | "websocket" | "memory";

export interface OortyProtocolTransportClosedEvent {
  code?: number | null;
  signal?: NodeJS.Signals | null;
  reason?: string;
}

export interface OortyProtocolTransport extends IDisposable {
  readonly kind: OortyProtocolTransportKind;
  readonly onMessage: Event<OortyProtocolMessage>;
  readonly onClose: Event<OortyProtocolTransportClosedEvent>;
  send(message: OortyProtocolMessage): Promise<void>;
  disposeAndWait?(): Promise<void>;
}
