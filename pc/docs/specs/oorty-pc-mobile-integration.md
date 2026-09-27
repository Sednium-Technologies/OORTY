# Oorty PC–Mobile Integration Specification

**Status:** v1 implemented; device and emulator validation pending
**Scope:** trusted-LAN pairing, remote chat, and bidirectional migration between Oorty PC and the native Oorty Android app.

## Owners

- The PC window Host owns the active workspace, task/session state, command admission, provider registry, and live Agent runtime.
- The LAN server owns pairing state, connection authentication, bounded transport, and migration transfer state only.
- The Android app owns its local chat store, local inference engines, scanner lifecycle, and remote-client UI state.
- The migration service is the only owner of export/import commits. Destination stores are updated through their existing session/settings/credential owners.

## Remote-control flow

```text
PC QR invitation
  → Android scanner validates exact path, host, port, protocol, and expiry
  → LAN WebSocket pairing challenge/confirm
  → authenticated connection
  → PC exposes the selected active task through a replayable, bounded adapter
  → Android renders snapshot, receives deltas, sends prompt/stop commands
  → reconnect requests a fresh snapshot when sequence continuity is lost
```

The phone never starts a second Agent, task queue, provider registry, or local Host. Local GGUF/LiteRT/ONNX/MNN/ExecuTorch execution remains on the phone and is independent from PC remote chat.

The v1 mobile remote surface is intentionally snapshot-based: the Android client polls bounded task snapshots and submits prompt/stop commands through the paired PC Host attachment. Delta streaming and gap repair are reserved follow-up work; the UI must not imply that a continuous stream is already available. The pairing route is captured from the initiating desktop window and remains bound to that window's local workspace for the life of the authenticated connection.

## Pairing security

- Pairing invitations are short-lived and single-use.
- The exact WebSocket path is `/oorty-sync/v1`; other paths are rejected.
- Frames are bounded, JSON objects are validated, and unknown message types fail closed.
- The QR invitation secret is ephemeral and expires; it is never logged or reused after pairing.
- Plain `ws://` is a trusted-LAN transport, not TLS. The UI must not claim WSS.
- Android camera access is requested only for the scanner and is cancelled with the screen lifecycle.

## Migration flow

Migration is an explicit, user-initiated transfer, not continuous synchronization.

- Versioned manifest: `oorty.device-migration`, version `1`.
- Default sections: chats, non-secret settings, and non-secret provider metadata.
- API keys and MCP tokens are excluded unless the user explicitly enables secret transfer and grants provider scope.
- The invitation secret derives a directional AES-256-GCM key. The manifest hash, transfer ID, direction, section, and chunk ordering are authenticated as associated data.
- Ciphertext chunks are bounded, ordered, deduplicated, and authenticated before decoding.
- Import stages and validates all selected sections before committing through destination owners.
- Replaying the same transfer ID is idempotent.
- Divergent chat IDs create a conflict copy and a conflict record; existing data is never silently overwritten.
- Raw persistence files, workspace paths, OAuth sessions, plugin/MCP secrets, local file URIs, and runtime state are excluded.

## Migration data

- Chat history: stable portable conversation/message IDs, role, ordered text, timestamps, model/provider labels, bounded reasoning, citations, and fork references.
- Settings: explicit allowlist for theme, locale, prompts, generation defaults, display/history preferences, and feature flags.
- Providers: provider ID, display name, endpoint, enabled state, and model IDs; no credentials embedded in endpoints or options.
- Secrets: separate encrypted section, opt-in only, stored in the destination secure credential owner after import consent.

## Acceptance scenarios

1. A fresh PC invitation can be scanned and paired once; a second use is rejected.
2. A paired Android client can list the active PC task, load a bounded snapshot, send a prompt, and stop generation through the PC owner.
3. A dropped connection produces a reconnect and snapshot/gap repair rather than a second task.
4. A tampered, truncated, duplicated, or out-of-order migration frame is rejected before any destination write.
5. A migration without secret consent contains no API key, MCP token, or credential-like endpoint data.
6. An explicitly granted secret migration round-trips only the selected provider keys.
7. Replaying a completed transfer does not duplicate chats or credentials.
8. Conflicting chat content produces a conflict copy and a receipt.
9. The scanner handles denied permission, malformed QR data, camera cancellation, and expired invitations without crashing the local chat.
10. Local mobile inference remains usable when the PC is offline.
