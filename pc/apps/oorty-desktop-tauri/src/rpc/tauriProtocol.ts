import { invoke, Channel } from "@tauri-apps/api/core";
import { VSBuffer, Event, Emitter, type IMessagePassingProtocol } from "@oorty/rpc";

/**
 * TauriMessagePassingProtocol implements IMessagePassingProtocol for Tauri 2.0 IPC.
 * It transfers binary VSBuffer payloads using Tauri Channel streams and commands.
 */
export class TauriMessagePassingProtocol implements IMessagePassingProtocol {
  private readonly _onMessage = new Emitter<VSBuffer>();
  readonly onMessage: Event<VSBuffer> = this._onMessage.event;
  private readonly _channel: Channel<Uint8Array | number[]>;

  constructor(commandPrefix: string = "rpc") {
    this._channel = new Channel<Uint8Array | number[]>();
    this._channel.onmessage = (message: Uint8Array | number[]) => {
      const u8 = message instanceof Uint8Array ? message : new Uint8Array(message);
      this._onMessage.fire(VSBuffer.wrap(u8));
    };

    invoke(`${commandPrefix}_init_channel`, { channel: this._channel }).catch((err) => {
      console.error("[TauriMessagePassingProtocol] Failed to register channel:", err);
    });
  }

  send(buffer: VSBuffer): void {
    const raw = Array.from(buffer.buffer);
    invoke("rpc_send_message", { message: raw }).catch((err) => {
      console.error("[TauriMessagePassingProtocol] Failed to send message:", err);
    });
  }

  drain(): Promise<void> {
    return Promise.resolve();
  }

  dispose(): void {
    this._onMessage.dispose();
  }
}
