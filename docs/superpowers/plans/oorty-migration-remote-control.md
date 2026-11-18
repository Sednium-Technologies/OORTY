# Oorty Migration and Remote-Control Implementation Plan

## Binding specs

- `docs/specs/OORTY_DEVICE_MIGRATION.md`
- `../Oorty/docs/OORTY_REMOTE_CONTROL_MIGRATION.md`

## Global constraints

- Preserve all unrelated local changes in both repositories.
- Do not commit or push.
- Do not export raw persistence files, model binaries, URI grants, OAuth/account sessions, or live runtime state.
- Secrets are opt-in, encrypted in transit, excluded from logs/QR/URLs, and stored through destination-owned secret services.
- PC remains the single owner of live remote sessions; Android owns only its imported local records and secret vault.
- Use existing provider/session owners and public entrypoints; do not add a second registry or accepted input queue.
- Add a failing test before each production behavior change, then run the focused test green.

## Tasks

1. **Versioned migration contract and crypto**
   - Add strict PC schemas and portable projections under `packages/shared` with fixture tests.
   - Add matching Kotlinx-serialization DTOs and AES-GCM/HKDF helpers under the Android sync package with unit tests.
   - Define section allowlists, exclusions, canonical hashes, conflict records, and consent metadata.

2. **PC export/import service**
   - Add a service-layer migration owner that projects PC settings/provider metadata and session messages through existing session services.
   - Read/write API keys only through `ICredentialService`; sanitize personal provider config.
   - Add transactional, idempotent import with destination-wins secrets and conflict copies.
   - Add tests for round trips, exclusions, corrupt sections, duplicate transfers, and stale conflicts.

3. **Secure LAN pairing and migration transport**
   - Replace the untracked LAN skeleton’s reusable URL token with a short-lived single-use invitation and exact `/oorty-sync/v1` path.
   - Add strict handshake/SAS, bounded frames, encrypted section chunks, consent preview, receipts, and network/port error states.
   - Bridge remote-control traffic to the existing PC Host attachment using replayable semantics; do not expose trusted-host RPC.
   - Add Node tests for auth, tamper/replay rejection, limits, lifecycle, and host attachment routing.

4. **PC product cleanup**
   - Finish user-visible Oorty branding across web auth/share, CUA/update UI, window titles, dialogs, locales, and docs while preserving internal compatibility identifiers.
   - Remove the coding-plan gate coherently (no dead upgrade callbacks/buttons); make marketplace installation plan-free without claiming third-party services are free.
   - Make Antigravity status truthful and renderer-safe; implement only the provider path that can be proven by tests.
   - Add provider model discovery adapter/name resolution through existing config service; support explicit no-auth local endpoints and truthful unsupported-provider fallback.

5. **Android secure storage and migration repository**
   - Encrypt API-key/MCP secret fields at rest with an Android Keystore-backed vault, preserving existing local model behavior and backup exclusions.
   - Add versioned migration repository for portable settings/chats, optional API keys, conflict/idempotency receipts, and rollback-safe staging.
   - Add tests for plaintext migration, decrypt failure, exclusions, round trips, and backup rules.

6. **Android Remote tab and scanner**
   - Add a separate Compose Remote destination with CameraX/ML Kit QR scanning, OkHttp LAN client, replayable timeline, prompt composer, reconnect/resync states, and migration preview.
   - Add manifest/network/dependency changes and unit/Robolectric tests for protocol, state, and 320/375/430dp layouts.
   - Keep local chat/model screens unchanged and prevent arbitrary RPC/terminal/native-permission exposure.

7. **Integration validation and polish**
   - Run PC typecheck/lint/format/architecture and focused tests.
   - Run Android unit tests, lint, assemble, and instrumentation where the environment permits.
   - Manually exercise QR pairing, migration preview, secret exclusion, chat snapshot/delta/resync, conflict retry, and app restart.
   - Report any baseline failures separately; do not claim ship readiness for unverified paths.
