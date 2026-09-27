# Google Antigravity Authentication & Login Architecture: In-Depth Research

## 1. Executive Summary

Google Antigravity (AGY / Jetski / Gemini Coder ecosystem) employs a modern, zero-friction developer authentication architecture built on **OAuth 2.0 with PKCE (Proof Key for Code Exchange, RFC 7636)**. It is engineered specifically for local-first, agentic workflows—allowing standalone CLI tools (`agy`), the Antigravity IDE, Antigravity 2.0 (Electron desktop), and external authorized clients (like Oorty) to seamlessly share and refresh credentials without requiring manual API token management.

---

## 2. Authentication Flows & Sequence

### 2.1 The Standard Interactive Loopback Flow (Desktop & Local TUI)

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Developer
    participant Client as Antigravity Client (CLI / App)
    participant Loopback as Ephemeral Local HTTP Server
    participant Browser as System Web Browser
    participant GoogleAuth as Google Identity (accounts.google.com)
    participant TokenEndpoint as OAuth2 Token Endpoint (oauth2.googleapis.com)
    participant LocalStore as Local Token Storage

    Dev->>Client: Launch "agy auth login" or First-run Init
    Client->>Client: Generate code_verifier (cryptographic random)
    Client->>Client: Compute code_challenge = BASE64URL(SHA256(code_verifier))
    Client->>Client: Generate random state nonce (CSRF prevention)
    Client->>Loopback: Bind ephemeral TCP port on 127.0.0.1 (e.g. :53682)
    Client->>Browser: Launch system browser via xdg-open / open / start
    Browser->>GoogleAuth: GET /o/oauth2/v2/auth?client_id=...&redirect_uri=http://127.0.0.1:PORT/oauth2callback&response_type=code&scope=...&code_challenge=...&code_challenge_method=S256&state=...
    Dev->>GoogleAuth: Authenticate & Grant Consent
    GoogleAuth->>Browser: HTTP 302 Redirect to http://127.0.0.1:PORT/oauth2callback?code=AUTH_CODE&state=STATE
    Browser->>Loopback: GET /oauth2callback?code=AUTH_CODE&state=STATE
    Loopback->>Loopback: Validate state nonce against request
    Loopback->>Browser: HTTP 200 "Authentication complete. You may close this tab."
    Loopback->>Client: Pass AUTH_CODE to main process & shut down listener
    Client->>TokenEndpoint: POST /token (grant_type=authorization_code, code=AUTH_CODE, code_verifier=..., redirect_uri=...)
    TokenEndpoint->>TokenEndpoint: Verify SHA256(code_verifier) == code_challenge
    TokenEndpoint->>Client: Return JSON { access_token: "ya29...", refresh_token: "...", expires_in: 3600, token_type: "Bearer" }
    Client->>LocalStore: Persist tokens to ~/.gemini/jetski-standalone-oauth-token (chmod 600)
    Client->>Dev: Authentication verified successfully
```

### 2.2 Headless / Remote SSH Flow (Out-of-Band / Device Code)

When running inside an SSH session, Docker container, or headless CI environment without a graphical browser:
1. `agy` detects that `DISPLAY` or `WAYLAND_DISPLAY` is absent (or when invoked with `--headless`).
2. The client initiates an OAuth 2.0 Device Authorization flow (RFC 8628):
   - Requests a device code and user code from Google Identity.
   - Prints a human-readable prompt to terminal stdout:
     ```text
     To authenticate, visit https://google.com/device and enter code: ABCD-EFGH
     ```
3. The client polls `https://oauth2.googleapis.com/token` with exponential backoff until the developer confirms on their phone or laptop browser.
4. Once confirmed, the token payload is exchanged and written to disk.

---

## 3. Local Credential Storage & Resolution Hierarchy

Antigravity and clients integrating with it adhere to a strict, multi-tiered credential discovery hierarchy. When resolving credentials, agents inspect paths in the following priority order:

| Priority | Credential Source | Storage Path / Mechanism | Format / Fields | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Direct API Key** | `customApiKey` (Runtime) | In-memory string | Set explicitly in-app or via settings UI |
| **2** | **Jetski Standalone OAuth** | `~/.gemini/jetski-standalone-oauth-token` | JSON: `{"token": {"access_token": "ya29...", "refresh_token": "...", "expiry": "..."}, "auth_method": "consumer"}` | Primary storage for Antigravity & Gemini CLI tools (`0600` permissions) |
| **3** | **Antigravity CLI / Core Tokens** | `~/.antigravity/token.json` or `credentials.json` | JSON: `{"token": "...", "client_secret": "..."}` | Secondary fallback used by legacy or standalone AGY tools |
| **4** | **Google Cloud ADC** | `~/.config/gcloud/application_default_credentials.json` | JSON (Google Application Default Credentials) | Enterprise / GCP Vertex AI developer workstations |
| **5** | **Environment Variables** | `GEMINI_API_KEY`, `ANTIGRAVITY_API_KEY`, `GOOGLE_API_KEY` | Process environment | Non-interactive environments & build pipelines |

---

## 4. Token Refresh Lifecycle & State Management

Google OAuth access tokens (`ya29...`) have a hard expiration window of **3,600 seconds (1 hour)**. 

1. **Pre-flight Expiry Checks**:
   - Each HTTP client implementation evaluates `token.expiry` before dispatching an inference call to `https://generativelanguage.googleapis.com/v1beta/models`.
   - If the current timestamp is within **300 seconds (5 minutes)** of expiration, an automatic refresh is triggered.
2. **Refresh Request**:
   - A POST request is sent to `https://oauth2.googleapis.com/token`:
     ```http
     POST /token HTTP/1.1
     Host: oauth2.googleapis.com
     Content-Type: application/x-www-form-urlencoded

     client_id=...&
     client_secret=...&
     refresh_token=REFRESH_TOKEN&
     grant_type=refresh_token
     ```
3. **Atomic File Update**:
   - The new `access_token` and updated `expiry` are written to `jetski-standalone-oauth-token.tmp` and renamed atomically (`renameSync`), preventing corrupt reads from concurrent agent sub-processes.
4. **Revocation & Expiry Handling**:
   - If Google returns `400 invalid_grant` (refresh token revoked or expired), the token file is marked invalid and the user is prompted to re-run `agy auth login` or click "Sign In".

---

## 5. Antigravity Desktop 2.0 Electron State

Antigravity 2.0 (the desktop Electron application) manages user preferences and persistent session data under `~/.config/Antigravity/`:
- `app_storage.json`: Stores workspace geometries, last selected projects, sidebar states, active layout dimensions, and notification flags.
- `Local Storage/leveldb/`: Chromium LevelDB storing encrypted auth sessions and UI state.
- `Network Persistent State`: HTTP/2 session tickets, TLS resumption data, and DNS cache.
- `SingletonLock` / `SingletonSocket`: Ensures a single desktop instance manages agent execution to prevent lock contention on local project files.

---

## 6. How Oorty Desktop Integrates with Antigravity

Oorty features a native, zero-config integration bridge with Google Antigravity (`packages/desktop/src/main/antigravity/antigravityBridge.ts`):

1. **Automatic Discovery**:
   - Upon launch, Oorty's main process scans `~/.gemini/jetski-standalone-oauth-token`.
   - If the developer has already logged into Antigravity or `agy` on their machine, Oorty immediately detects the `ya29...` Bearer token.
2. **Model Catalog Synchronization**:
   - Oorty queries `https://generativelanguage.googleapis.com/v1beta/models` using the detected Bearer token.
   - It fetches supported models (`gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-exp`, etc.), input/output token limits, and modality options.
3. **Rate Limit & Quota Ingestion**:
   - Oorty reads `x-ratelimit-remaining-requests`, `x-ratelimit-remaining-tokens`, and `x-ratelimit-reset` headers from response envelopes and presents them in real-time in the Oorty Antigravity Dialog (`OortyAntigravityDialog.tsx`).
4. **Zero Duplicate Logins**:
   - The developer does not need to generate a new Gemini API key in Google AI Studio or configure separate environment variables—Oorty automatically inherits the developer's Antigravity identity.
