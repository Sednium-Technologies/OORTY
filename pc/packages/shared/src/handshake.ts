export interface HelloMessage {
  type: "oorty-hello";
  version: string;
  platform: string;
  arch: string;
  pid: number;
}

export interface HelloAckMessage {
  type: "oorty-hello-ack";
  version: string;
  clientId: string;
}
