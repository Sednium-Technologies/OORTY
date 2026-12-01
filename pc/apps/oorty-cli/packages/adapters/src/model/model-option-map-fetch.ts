import type {
  CompiledModelOptionMaps,
  JsonObject,
  ModelOptionValues,
} from "@oorty/model-option-map";

type ProviderFetch = typeof globalThis.fetch;

export interface RawRequestBodyCapture {
  body?: JsonObject;
}

const endpointUnsupportedParamCache = new Map<string, Set<string>>();

export function extractUnsupportedParameters(errorText: string): string[] {
  const rejected = new Set<string>();
  if (!errorText) return [];

  const patterns = [
    /Unsupported parameter(?:\(s\)|s)?:?\s*([^"'\n\r]+)/i,
    /Extra inputs? (?:are|is) not permitted:?\s*([^"'\n\r]+)/i,
    /Unrecognized request argument(?:s)?:?\s*([^"'\n\r]+)/i,
    /Unknown parameter(?:s)?:?\s*([^"'\n\r]+)/i,
    /Additional properties (?:are|is) not allowed:?\s*([^"'\n\r]+)/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(errorText);
    if (match && match[1]) {
      const raw = match[1];
      const tokens = raw
        .split(/[,;\s()[\]{}]+/)
        .map((t) => t.replace(/[`'"]/g, "").trim())
        .filter((t) => t.length > 0);
      for (const token of tokens) {
        rejected.add(token);
      }
    }
  }

  const quotedRegex =
    /(?:unsupported parameter|extra input|unrecognized request argument|unknown parameter|additional propert)[^:\n\r]*:?\s*([^\n\r]+)/gi;
  let quotedMatch: RegExpExecArray | null;
  while ((quotedMatch = quotedRegex.exec(errorText)) !== null) {
    const segment = quotedMatch[1];
    const items = segment.match(/[`'"]([a-zA-Z0-9_$-]+)[`'"]/g);
    if (items) {
      for (const item of items) {
        const cleaned = item.replace(/[`'"]/g, "").trim();
        if (cleaned.length > 0) rejected.add(cleaned);
      }
    }
  }

  try {
    const parsed = JSON.parse(errorText);
    const inspectJson = (obj: unknown) => {
      if (!obj || typeof obj !== "object") return;
      if (Array.isArray(obj)) {
        for (const item of obj) {
          if (
            item &&
            typeof item === "object" &&
            Array.isArray((item as Record<string, unknown>).loc)
          ) {
            const loc = (item as Record<string, unknown>).loc as unknown[];
            const field = loc[loc.length - 1];
            if (typeof field === "string") {
              rejected.add(field);
            }
          }
          inspectJson(item);
        }
      } else {
        const record = obj as Record<string, unknown>;
        if (typeof record.message === "string") {
          for (const param of extractUnsupportedParameters(record.message)) {
            rejected.add(param);
          }
        }
        if (typeof record.error === "string") {
          for (const param of extractUnsupportedParameters(record.error)) {
            rejected.add(param);
          }
        } else if (record.error && typeof record.error === "object") {
          inspectJson(record.error);
        }
        if (Array.isArray(record.detail)) {
          inspectJson(record.detail);
        }
      }
    };
    inspectJson(parsed);
  } catch {
    // Regex matching handles non-JSON responses.
  }

  return Array.from(rejected);
}

export function createModelOptionMapFetch(input: {
  readonly baseURL?: string;
  readonly capture?: RawRequestBodyCapture;
  readonly fetch: ProviderFetch;
  readonly maps: CompiledModelOptionMaps;
  readonly modelId?: string;
  readonly providerId?: string;
  readonly values: ModelOptionValues;
}): ProviderFetch {
  const endpointKey = `${input.providerId ?? "unknown"}:${input.baseURL ?? "default"}`;
  const modelKey = `${input.providerId ?? "unknown"}:${input.baseURL ?? "default"}:${input.modelId ?? "all"}`;

  return async (request, init) => {
    const bodyText = await readRequestBody(request, init);
    if (bodyText === undefined) return input.fetch(request, init);
    const body = parseJsonObject(bodyText);
    const patched = input.maps.apply(body, input.values);
    const mutablePatched = patched as Record<string, unknown>;

    const cachedParams = new Set<string>();
    for (const param of endpointUnsupportedParamCache.get(endpointKey) ?? []) {
      cachedParams.add(param);
    }
    for (const param of endpointUnsupportedParamCache.get(modelKey) ?? []) {
      cachedParams.add(param);
    }
    for (const param of cachedParams) {
      delete mutablePatched[param];
    }

    if (
      input.values.reasoningLevel === "disabled" ||
      input.values.reasoningLevel === "none"
    ) {
      delete mutablePatched.enable_thinking;
      delete mutablePatched.reasoning;
      delete mutablePatched.thinking;
      delete mutablePatched.reasoning_effort;
    }
    if (
      (input.baseURL && /api\.nvidia\.com/i.test(input.baseURL)) ||
      input.providerId === "nvidia-nim"
    ) {
      delete mutablePatched.enable_thinking;
      delete mutablePatched.reasoning;
      delete mutablePatched.thinking;
      delete mutablePatched.reasoning_effort;
    }

    if (input.capture) input.capture.body = patched;
    let patchedBody = JSON.stringify(patched);

    const sendRequest = (bodyContent: string) => {
      if (request instanceof Request) {
        return input.fetch(new Request(request, { ...init, body: bodyContent }));
      }
      return input.fetch(request, { ...init, body: bodyContent });
    };

    let response = await sendRequest(patchedBody);

    if (response.status === 400 || response.status === 422) {
      try {
        const errorText = await response.clone().text();
        const rejected = extractUnsupportedParameters(errorText);
        const paramsToRemove = rejected.filter((p) =>
          Object.prototype.hasOwnProperty.call(mutablePatched, p),
        );
        if (paramsToRemove.length > 0) {
          for (const param of paramsToRemove) {
            delete mutablePatched[param];
          }

          let endpointSet = endpointUnsupportedParamCache.get(endpointKey);
          if (!endpointSet) {
            endpointSet = new Set<string>();
            endpointUnsupportedParamCache.set(endpointKey, endpointSet);
          }
          let modelSet = endpointUnsupportedParamCache.get(modelKey);
          if (!modelSet) {
            modelSet = new Set<string>();
            endpointUnsupportedParamCache.set(modelKey, modelSet);
          }
          for (const param of paramsToRemove) {
            endpointSet.add(param);
            modelSet.add(param);
          }

          if (input.capture) input.capture.body = patched;
          patchedBody = JSON.stringify(patched);
          response = await sendRequest(patchedBody);
        }
      } catch {
        // Return original response if parsing fails.
      }
    }

    return response;
  };
}

async function readRequestBody(
  request: RequestInfo | URL,
  init: RequestInit | undefined,
): Promise<string | undefined> {
  if (typeof init?.body === "string") return init.body;
  if (init?.body !== undefined && init.body !== null) {
    throw new Error("Model option maps require a JSON text request body.");
  }
  if (request instanceof Request) return request.clone().text();
  return undefined;
}

function parseJsonObject(body: string): JsonObject {
  const parsed: unknown = JSON.parse(body);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Model option maps require a JSON object request body.");
  }
  return parsed as JsonObject;
}
