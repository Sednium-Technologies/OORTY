# Google Gemini and Antigravity-compatible discovery

## 1. Scope

Oorty PC can discover a Google credential that is already available to the desktop process and list models exposed by the public Gemini API. This is a **discovery and diagnostics integration**, not a claim that Oorty can consume an Antigravity subscription, proprietary IDE entitlement, or private Antigravity chat endpoint.

The feature does not create a second provider registry or bypass the existing model-provider configuration owner. A discovered model becomes executable only after the user adds it through the normal provider settings flow and the provider registry refreshes.

## 2. Credential discovery

The main process checks these sources in order and keeps the credential in main-process memory only:

1. `~/.gemini/jetski-standalone-oauth-token` — a Gemini CLI/OAuth bearer token.
2. `~/.antigravity/token.json` or `~/.antigravity/credentials.json` — a locally available Antigravity-compatible token, when present.
3. `~/.config/gcloud/application_default_credentials.json` — Google Cloud Application Default Credentials.
4. `GEMINI_API_KEY`, `ANTIGRAVITY_API_KEY`, or `GOOGLE_API_KEY` in the desktop environment.

The renderer receives only a redacted status projection (`authenticated`, source label, model metadata, and optional API rate-limit metadata). It never receives a token, API key, file contents, or credential path. API keys should be configured through the existing provider settings and credential owner; the Antigravity status dialog intentionally has no manual secret input.

A missing, malformed, expired, or network-inaccessible credential produces an unauthenticated/offline status. The adapter does not infer subscription state from a local filename or from a successful model-list request.

## 3. Model discovery

With a discovered credential, the main process requests:

```text
GET https://generativelanguage.googleapis.com/v1beta/models
```

The response is bounded and filtered to models that advertise `supportedGenerationMethods` containing `generateContent`. The dialog displays model IDs, labels, descriptions, and context metadata as candidates. It does not silently persist a model, select a provider, or claim that a model is available for chat until the existing provider configuration service accepts it.

If the request fails or returns no usable models, the status remains explicit (`Unavailable`, `Offline`, or `Unauthenticated`) and the UI does not present invented quota or entitlement values.

## 4. Rate-limit metadata

When Google includes `x-ratelimit-remaining-requests`, `x-ratelimit-remaining-tokens`, or `x-ratelimit-reset` response headers, Oorty may display those values as **API rate-limit metadata**. They are not an Antigravity plan quota, subscription balance, or promise of future availability. Missing headers are shown as “Not reported”.

## 5. Local models and boundaries

GGUF execution is an independent local engine. A user may start a local GGUF server from the Oorty native controls and configure it like any other OpenAI-compatible provider. Local model files, paths, and runtime state are excluded from device migration. Mobile local LiteRT/GGUF/ONNX/MNN engines remain on the phone and are not connected to this PC status dialog.
