# Oorty Android Remote Control and Migration Contract

**Status:** implementation in progress

The Android app has two independent data paths:

1. The existing local chat path owns on-device GGUF, LiteRT, ONNX, MNN, ExecuTorch, cloud-provider, MCP, vault, and settings state.
2. The Remote path pairs with one Oorty PC over the trusted LAN and controls the PC-owned active task.

The remote path must not create a second local Agent runtime or silently execute against the phone's local model registry.

## Pairing

- The PC displays a short-lived QR invitation for protocol `oorty-sync`, version `1`, path `/oorty-sync/v1`.
- The scanner validates the payload, host, port, path, invitation expiry, and 256-bit invitation secret before connecting.
- The first WebSocket frame proves possession of the invitation and completes the server challenge.
- Pairing is single-use. Reconnect uses the established connection state; a new scan is required after the PC invitation expires.
- `ws://` is a trusted-LAN transport. The UI must not claim WSS.

## Remote chat

- `remote-chat-list` returns bounded task metadata.
- `remote-chat-snapshot` returns a bounded text/reasoning projection for the selected task.
- `remote-chat-prompt` and `remote-chat-stop` are commands sent to the PC task owner.
- The client polls only as a recovery mechanism until the replayable stream is connected; it must not poll forever when the socket is closed.
- Local chat state is not modified by remote events.

## Migration

Migration uses the versioned `oorty.device-migration` manifest and encrypted section chunks.

- Default transfer includes chat history, non-secret settings, and non-secret provider metadata.
- API keys and MCP tokens are excluded unless the user explicitly opts in and grants a provider scope.
- Chunks use AES-256-GCM with a directional key derived from the ephemeral invitation secret. The manifest hash and chunk metadata are authenticated.
- Import validates all selected sections before writing through `StorageHelper`/the secure secret owner.
- Duplicate transfers are idempotent. Divergent chats receive a conflict copy; existing chats are not silently replaced.
- Plaintext secrets never appear in QR data, logs, previews, ordinary exports, or error messages.

## Scanner and lifecycle

- Camera permission is requested only while the Remote scanner is visible.
- ML Kit scans QR codes and closes the analyzer/scanner/executor when the screen leaves composition.
- Malformed, expired, or unsupported QR data leaves the local app usable and reports a recoverable error.
- A manual pairing field is reserved for emulator and accessibility testing.

## Minimum acceptance tests

1. QR validation accepts only the exact supported protocol/path and rejects expired/malformed payloads.
2. Pairing challenge/confirm succeeds once and rejects a reused invitation.
3. Encrypted PC chunks validate against the Kotlin contract and decrypt with the matching manifest hash.
4. Tampered ciphertext, wrong manifest hash, wrong direction, duplicate chunk, and incomplete transfer fail closed.
5. A migration without secret consent contains no API/MCP secret values.
6. A granted secret migration restores only selected keys and remains idempotent on replay.
7. Remote chat list/snapshot/prompt/stop messages remain bounded and route to the PC task owner.
8. The scanner handles permission denial, camera cancellation, malformed data, and lifecycle disposal without crashing.
