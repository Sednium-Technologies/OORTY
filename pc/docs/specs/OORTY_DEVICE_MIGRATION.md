# Oorty Device Migration and LAN Remote-Control Specification

Status: v1 implemented; device and emulator validation pending
Scope: Oorty PC ↔ Oorty Android, trusted LAN only

## Goals

- Transfer portable chat history and allowlisted preferences between the existing PC and Android apps.
- Optionally transfer provider API keys only after an explicit, separately scoped user consent.
- Keep the current PC-owned Agent/session runtime as the only owner of live remote-control state.
- Make pairing, consent, conflict handling, retries, and audit outcomes observable and testable.
- Never export raw `.oorty` files, SQLite databases, credentials files, model weights, URI grants, or live runtime state.

## Non-goals

- Internet relay, cloud sync, or unattended background transfer.
- Transfer of OAuth sessions, refresh tokens, account identity, SSH/WSL/Docker credentials, proxy/CA paths, or arbitrary MCP/plugin secrets in v1.
- Transfer of local model files, Android `content://`/`file://` URIs, private app paths, or running generations.
- A second Agent, Local Host, or provider registry on the phone.

## Protocol and ownership

```text
PC QR dialog
  → short-lived one-use LAN invitation
  → authenticated WebSocket handshake
  → manifest preview + explicit consent
  → encrypted section transfer
  → PC/mobile staging validation
  → one local transaction per section
  → signed receipt / retry-safe idempotency
```

The PC main process owns the LAN listener, pairing lifecycle, byte limits, and connection generation. The PC window Host remains the owner of live conversation execution and replayable subscriptions. The Android app owns its local chat repository and secret vault; it never becomes the owner of the PC session.

The v1 transport is a versioned JSON WebSocket protocol on the exact path `/oorty-sync/v1`. The QR invitation contains a random 256-bit secret, host, port, protocol version, and expiry. The secret is sent in the first frame, never as a URL query parameter. The invitation is single-use, expires after two minutes, and is invalidated on completion, refresh, network-interface change, or PC shutdown.

For v1, derive separate directional AES-256-GCM keys from the invitation secret with HKDF labels. Every encrypted chunk authenticates protocol version, transfer ID, direction, section ID, chunk index, and manifest hash as associated data. A six-digit SAS derived from both device nonces must be confirmed by the user. This is appropriate for a physically scanned trusted-LAN session; it is not an Internet or hostile-network protocol. A future PAKE/Noise transport may replace v1 without changing the section schemas.

## Versioned envelope

All messages are strict and bounded. Unknown protocol versions, section kinds, fields, or oversized values fail closed.

```json
{
  "protocol": "oorty.device-migration",
  "protocolVersion": 1,
  "transferId": "uuid",
  "direction": "pc-to-android",
  "type": "encrypted-section-chunk",
  "sectionId": "chats",
  "chunkIndex": 0,
  "chunkCount": 1,
  "nonce": "base64url",
  "ciphertext": "base64url"
}
```

The encrypted manifest contains source/target device IDs, app versions, direction, section descriptors, record counts, plaintext sizes, SHA-256 hashes, exact exclusion summary, and conflict policy. A consent grant is bound to the transfer ID, source/target IDs, manifest hash, selected section IDs, and expiry. Any manifest change invalidates the grant.

### Sections

- `manifest`: metadata and capabilities; never contains secret values.
- `settings.nonSecret`: theme/locale, user-authored prompts/presets, generation defaults, display/history preferences, and supported portable feature flags.
- `providers.nonSecret`: provider IDs, endpoint URLs, model IDs, and non-secret options. API keys are removed from provider config.
- `chats`: reduced cross-platform conversation projection with stable UUIDs, roles, text, timestamps, provider/model labels, citations, optional reasoning, and remapped fork references.
- `secrets.apiKeys`: opt-in provider-key entries, encrypted in transit and stored only in the destination secret vault.
- `blobs`: reserved for future explicit attachment transfer; v1 excludes all device-local attachments.

### Shared v1 contract

`packages/shared/src/oorty-device-migration.ts` is the pure public contract owner. It defines versioned Zod schemas and inferred TypeScript types only; it does not own transport, persistence, credentials, or live runtime state. The v1 protocol identifier is `oorty.device-migration` and the only accepted version is `1`.

The six known section kinds are `manifest`, `settings.nonSecret`, `providers.nonSecret`, `chats`, `secrets.apiKeys`, and `blobs`. A v1 transfer descriptor or consent grant may reference only the three non-secret data sections plus `secrets.apiKeys`; `manifest` is metadata and `blobs` remains rejected until a later protocol version explicitly enables it. Descriptors are unique by section ID and carry a SHA-256 digest, plaintext byte count, and record count.

Portable projections are strict allowlists, never serialized application settings or provider configuration. Chat projections carry stable UUIDs, ordered sequence numbers, roles, text, timestamps, provider/model labels, citations, optional reasoning, and explicit fork references; tool calls, attachments, paths, and execution state are not valid fields. Settings contain only theme/locale, user prompts, generation defaults, display/history preferences, and supported feature flags. Provider projections contain IDs, labels, HTTP(S) endpoints, model IDs, and scalar non-secret options; credential-like option names, URL userinfo, and credential-like query parameters fail closed.

Consent is split into a non-secret section selection and an optional API-key grant. The API-key grant starts as `not-requested`; `granted` requires an explicit timestamp and at least one provider ID. The grant is bound to the protocol, transfer, source/target device IDs, manifest hash, and expiry.

Canonical JSON accepts only finite JSON values, recursively sorts object keys, and rejects undefined, non-finite numbers, bigint, functions, symbols, class instances, and cycles. The SHA-256 helper hashes the UTF-8 canonical JSON and returns lowercase hexadecimal. It performs no persistence or logging.

V1 limits are fail-closed: at most four transferable sections and 10,000 records per section; at most 64 MiB declared plaintext per section, 10,000 messages per chat, 1 MiB per message text, 256 KiB per reasoning field, 100 prompts, 200 providers, 500 models per provider, and 32 citations per message. UTF-8 byte limits apply to free text rather than JavaScript character counts.

Receipt identity is exactly `(originDeviceId, transferId, sectionId, recordId, contentHash)`. A receipt records whether the record was imported, was identical, or created a conflict copy. Conflict records retain both hashes and require a pending or explicit resolution; equal hashes are not conflicts.

## Allowlist and exclusions

Portable settings are an allowlist, never a serialized `AppSettings` object. Exclude:

- workspace/session restore state, paths, database roots, proxy/CA paths, SSH/WSL/Docker targets, and credential-key references;
- local model files, runtime paths, device execution settings, caches, logs, checkpoints, artifacts, and tool I/O;
- Android model URIs/paths, plugin binaries, vault indexes/embeddings, pending jobs, notification/biometric state;
- OAuth/account sessions, refresh tokens, user identity, telemetry IDs, and arbitrary MCP/plugin secrets;
- live Agent/session state, permissions, running generations, and host RPC capabilities.

A destination may import a model label without a local file; the user must select or download a local model afterward.

## API-key handling

Secrets are off by default. The UI shows provider labels, key fingerprints, and destination app, never values. The user must separately approve provider API keys; MCP/OAuth secrets remain excluded in v1. On import:

- PC writes through `ICredentialService` and its existing authenticated encryption boundary.
- Android writes through an Android Keystore-backed secret vault, never plain `settings_json` or ordinary backups.
- Destination-wins is the default; replacement requires explicit selection.
- Keys are never put in QR, URL, logs, telemetry, crash data, preview metadata, or clipboard.

## Conflict and idempotency rules

- Store `(originDeviceId, transferId, sectionId, recordId, contentHash)` receipts.
- A repeated transfer or identical record is a no-op.
- Same ID with different content creates a conflict copy; it never silently overwrites.
- Chat messages merge by stable message ID and source order; fork references are remapped only after graph validation.
- Settings use field-level merge where a common base exists; conflicting non-secret fields require a user choice.
- Secrets default to destination-wins.
- Each section is staged, validated, and committed atomically. A receipt is written last. A crash before the receipt must be retry-safe.
- Active generations are stopped or marked stale before export.

## Remote-control relationship

Migration is a separate operation from live remote control. Once paired, the mobile Remote tab may subscribe to the PC’s existing `web-remote-replayable` Host attachment for snapshots, deltas, resync, and allowlisted prompt commands. It must not call the broad trusted-host channel. Desktop continuous and mobile replayable delivery remain distinct.

A LAN pairing session is bound in memory to the local workspace scope of the desktop window that started it. The route is captured before the QR invitation is issued, carried only by the authenticated in-memory connection, and is never encoded in the QR payload or URL. The PC controller rejects a paired connection without that route instead of falling back to an arbitrary workspace. If the initiating window has several local workspace tabs, the current conversation directory is preferred when it is present in the window's published scope; otherwise the first published local path is used. A later window or workspace change does not silently retarget an existing pair and requires an explicit refresh/new pairing. This keeps the PC Host and task owner stable for the lifetime of the replayable connection.

## Acceptance scenarios

1. A PC QR invitation is single-use, expires, validates the exact path, and never places the secret in a URL.
2. A wrong token, wrong SAS, tampered manifest, wrong direction key, oversized frame, unknown version, and replayed chunk are rejected without staging plaintext.
3. PC→Android and Android→PC chat round trips preserve text, roles, timestamps, Unicode, model labels, and fork ordering while excluding tool/runtime state.
4. Default migration transfers chats and non-secret settings only; API keys remain on the source until separately approved.
5. An imported API key is available to the destination provider flow but is absent from ordinary settings, logs, QR data, and Android backup.
6. Duplicate transfer, disconnect at every boundary, stale/conflicting records, and destination-wins secrets are retry-safe with no partial section.
7. Mobile can scan the PC QR, show pairing status, render a bounded replayable chat timeline, send a prompt, and recover through a fresh snapshot after reconnect. Continuous deltas remain a follow-up capability.
8. PC branding has no user-visible Oorty text; internal compatibility identifiers remain stable.
9. The marketplace has no Oorty coding-plan gate and clearly distinguishes free Oorty distribution from third-party service pricing.
10. Provider model discovery returns candidates only; a model becomes executable only after the existing config service persists it and the registry refreshes.
11. Terminal CLI agent status is truthful, secrets never reach the renderer, and no UI claims chat/quota support that the adapter does not provide.
12. PC and Android validation suites cover contract, conflict, idempotency, security, and responsive/remote-control scenarios.
