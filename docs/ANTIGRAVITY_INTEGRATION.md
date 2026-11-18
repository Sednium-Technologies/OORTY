# Google Antigravity Integration & Quota Architecture

## 1. Overview
This specification details how **Oorty PC** discovers, authenticates, and displays user models and quota from Google Antigravity installations and Google AI Studio / Vertex AI accounts.

## 2. Credential Auto-Discovery Hierarchy
Oorty PC scans the local filesystem in the following order to achieve zero-config onboarding for Antigravity users:

1. **`~/.gemini/jetski-standalone-oauth-token`**:
   - Contains active Google OAuth 2.0 bearer token and authentication method.
   - Structure: `{"token": "ya29...", "auth_method": "oauth"}`
2. **`~/.antigravity/credentials.json`** / **`~/.antigravity/token.json`**:
   - Scanned for alternative local Antigravity CLI/IDE session tokens.
3. **`~/.config/gcloud/application_default_credentials.json`**:
   - Google Cloud Application Default Credentials (ADC) for enterprise / Vertex AI developers.
4. **Environment Variables**:
   - `GEMINI_API_KEY`, `ANTIGRAVITY_API_KEY`, `GOOGLE_API_KEY`.
5. **Manual Entry in Oorty PC Settings**:
   - Google AI Studio API Key or custom Google Cloud project credentials.

## 3. Dynamic Model Roster & Quota Retrieval
When valid credentials are detected:
- **Model Discovery**: Request `GET https://generativelanguage.googleapis.com/v1beta/models` (passing Bearer token or API key).
  - Filters models supporting `generateContent`.
  - Populates Oorty PC's model selector with flagship models (e.g., Gemini 2.5 Pro, Gemini 2.0 Flash, Gemini 3 Flash / thinking modes).
- **Quota & Rate Limits**:
  - Live rate limit observation via response headers:
    - `x-ratelimit-limit-requests`
    - `x-ratelimit-remaining-requests`
    - `x-ratelimit-limit-tokens`
    - `x-ratelimit-remaining-tokens`
    - `x-ratelimit-reset`
  - In Oorty PC's status bar and model modal, a dynamic quota gauge displays remaining capacity and time until reset.

## 4. Offline Safety & Isolation
- If network connection is lost or credentials expire, Oorty PC gracefully falls back to local GGUF models (`llama-server`) without blocking the IDE interface.
