# Oorty Android Remote Control and Device Migration Specification

Status: Draft for implementation
Scope: Existing Kotlin/Jetpack Compose app ↔ Oorty PC, trusted LAN only

## Goals

- Add a dedicated Remote Control destination to the existing Oorty Android app.
- Scan the PC’s short-lived QR invitation and attach to the PC-owned replayable conversation.
- Transfer portable chat history and allowlisted preferences in either direction.
- Optionally transfer provider API keys only after explicit consent and encrypted storage.
- Preserve the existing on-device GGUF, LiteRT, ONNX, MNN, ExecuTorch, MCP, vault, and local-chat behavior.

## Ownership

```text
Compose Remote tab
  → RemoteController
  → OortySyncClient (OkHttp WebSocket)
  → authenticated migration/remote protocol
  → PC window Host attachment / migration service
  → local RemoteSessionState and SecretVault
```

The Android app owns only its remote connection state, imported local records, and local secret vault. The PC owns the live Agent, workspace, task admission, provider registry, and remote-control session. A phone reconnect creates a new attachment generation; it never starts a second PC Agent or reuses the phone’s local model registry for a remote conversation.

## Navigation and UI

- Add a first-class Remote destination/tab without replacing the existing chat drawer or Settings sheet.
- Remote screen states: `unpaired`, `scanning`, `pairing`, `connected`, `reconnecting`, `import-preview`, `applying`, `completed`, and `error`.
- QR scanner uses the Android camera permission and a bounded analyzer; it accepts only the exact Oorty pairing payload and never uploads camera frames.
- Connected view shows PC name, active workspace/session label, connection state, last snapshot sequence, and a compact replayable timeline.
- Composer sends text prompts only in v1. Terminal, native permissions, file browsing, arbitrary RPC, and local-model controls are not exposed.
- Migration preview shows counts/sizes and category toggles. Provider API keys are off by default and require a separate warning/confirmation.

## Pairing and transport

- QR payload: protocol ID/version, host, port, random 256-bit invitation secret, expiry, and opaque service ID.
- Exact WebSocket path: `/oorty-sync/v1`; reject other paths and origins.
- Invitation is single-use, expires after two minutes, and is never placed in a URL query or log.
- First frame performs handshake and six-digit SAS confirmation.
- Derive directional AES-256-GCM keys with HKDF. Authenticate protocol, transfer ID, direction, section, chunk ordering, and manifest hash as associated data.
- Enforce message size, chunk count, connection count, rate, and transfer-duration limits.
- Reconnect uses the existing PC replayable snapshot/resync semantics; stale generations are discarded.

This v1 is for a physically scanned trusted LAN. It is not an Internet/relay transport and must not be described as WSS unless TLS is actually implemented.

## Migration data rules

Transfer a reduced, versioned projection—not either app’s raw persistence file.

### Portable

- chat IDs, titles, roles, text, timestamps, provider/model labels, citations, optional explicitly-approved reasoning, and fork relationships;
- user-authored prompts/presets, generation defaults, theme/locale/display preferences, and supported non-secret feature flags;
- non-secret provider/model identifiers and endpoints;
- plugin/MCP display metadata only when explicitly selected, excluding tokens and executable files.

### Excluded by default

- all local model files, app-private paths, Android `content://`/`file://` URI grants, and runtime/backend settings;
- Android vault Markdown/index/embeddings, pending jobs, notification/biometric state, and app cache;
- PC workspace paths, tool input/output, commands, environment, checkpoints, logs, artifacts, permissions, and live session state;
- OAuth/account sessions, refresh tokens, SSH/WSL/Docker credentials, proxy/CA paths, telemetry IDs, and arbitrary secrets.

Attachments are metadata-only in v1. A future blob section must use explicit consent, hashes, size limits, and chunked transfer; URI strings are never treated as file content.

## API keys and local storage

- Default `includeApiKeys = false`.
- UI displays provider name, masked fingerprint, and destination app; never values.
- Android stores imported API keys in an Android Keystore-backed AES-GCM vault with a separate backup-excluded preference/file. `StorageHelper` must strip secret fields before writing ordinary settings JSON and merge them only in memory.
- Existing plaintext settings are migrated into the vault on first successful load/save; a failed decrypt must not silently discard settings or expose a fallback plaintext path.
- MCP bearer tokens and OAuth material remain excluded in v1.
- No secret enters QR, URL, logs, crash reports, telemetry, clipboard, preview metadata, or ordinary backup.

## Conflict and retry behavior

- Use stable source IDs and content hashes, not timestamp strings.
- Duplicate transfer/record is idempotent.
- Same ID with different content creates a conflict copy.
- Destination-wins is the default for secrets and portable settings unless the user chooses otherwise.
- Stage and validate each section, then commit atomically and write a receipt last.
- Cancel/deny/timeout removes encrypted staging data and leaves destination state unchanged.

## Acceptance scenarios

1. The Remote tab appears alongside local chat and can be opened without disrupting local model state.
2. QR scanning accepts a valid PC invitation, rejects malformed/expired/reused codes, and asks for SAS confirmation.
3. A connected phone receives a PC snapshot, applies ordered deltas, resyncs after a gap, and displays a truthful reconnecting state.
4. A prompt sent from the phone is admitted by the PC’s existing command path and appears in the PC’s active session.
5. PC→Android and Android→PC migration round trips preserve portable chat fields and exclude all canary device-local values.
6. Default migration contains no API keys; separately approved keys arrive only in the destination vault and survive restart.
7. Duplicate transfer, disconnect during staging/commit, malformed JSON, oversized frame, wrong key, and unknown version fail safely.
8. A destination with existing conflicting chats/settings never silently overwrites them.
9. Android backup rules exclude the secret vault and the build has unit/Robolectric tests for serialization, encryption, conflict, and protocol handling.
10. Existing local GGUF/LiteRT/edge-engine tests continue to pass unchanged.
