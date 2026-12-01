import http from "node:http";
import { logger } from "../logger.js";

export interface OpenCodeBridgeOptions {
  bridgePort?: number;
  opencodePort?: number;
}

export class OpenCodeBridge {
  private static instance: OpenCodeBridge | null = null;
  private server: http.Server | null = null;
  private bridgePort: number = 4097;
  private opencodePort: number = 4096;

  private constructor() {}

  public static getInstance(): OpenCodeBridge {
    if (!OpenCodeBridge.instance) {
      OpenCodeBridge.instance = new OpenCodeBridge();
    }
    return OpenCodeBridge.instance;
  }

  public getPort(): number {
    return this.bridgePort;
  }

  public isRunning(): boolean {
    return this.server !== null && this.server.listening;
  }

  public start(options?: OpenCodeBridgeOptions): Promise<number> {
    if (options?.bridgePort) this.bridgePort = options.bridgePort;
    if (options?.opencodePort) this.opencodePort = options.opencodePort;

    if (this.server && this.server.listening) {
      return Promise.resolve(this.bridgePort);
    }

    const opencodeUrl = `http://127.0.0.1:${this.opencodePort}`;

    return new Promise<number>((resolve, reject) => {
      const srv = http.createServer(async (req, res) => {
        // Allow CORS for renderer/fetch clients
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "*");

        if (req.method === "OPTIONS") {
          res.writeHead(204);
          res.end();
          return;
        }

        const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);

        // Handle OpenAI GET /models or /v1/models
        if (url.pathname === "/models" || url.pathname === "/v1/models") {
          try {
            const resp = await fetch(`${opencodeUrl}/api/model`);
            if (!resp.ok) {
              const text = await resp.text();
              res.writeHead(resp.status, { "Content-Type": "application/json" });
              res.end(text);
              return;
            }
            const data = (await resp.json()) as any;
            const modelsList = (data.data || data.models || (Array.isArray(data) ? data : [])).map(
              (m: any) => ({
                id: m.id,
                object: "model",
                created: Math.floor(Date.now() / 1000),
                owned_by: m.providerID || "opencode",
              }),
            );
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ object: "list", data: modelsList }));
          } catch (err: any) {
            res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: { message: err.message } }));
          }
          return;
        }

        // Handle OpenAI POST /v1/chat/completions or /chat/completions
        if (url.pathname === "/v1/chat/completions" || url.pathname === "/chat/completions") {
          let body = "";
          req.on("data", (chunk: Buffer) => {
            body += chunk.toString();
          });

          req.on("end", async () => {
            try {
              const payload = JSON.parse(body || "{}");
              const modelId = (payload.model || "").replace(/^opencode\//, "");
              const messages = payload.messages || [];
              const isStream = Boolean(payload.stream);

              // Extract messages without duplicate system role prompts
              const promptParts: string[] = [];
              for (const m of messages) {
                const role = m.role || "user";
                let content = "";
                if (typeof m.content === "string") {
                  content = m.content;
                } else if (Array.isArray(m.content)) {
                  content = m.content
                    .map((c: any) => c.text || JSON.stringify(c))
                    .join(" ");
                }
                if (role === "system") {
                  promptParts.push(`[System Instructions: ${content}]`);
                } else {
                  promptParts.push(`${role}: ${content}`);
                }
              }
              const promptText = promptParts.join("\n\n");

              // 1. Create a transient session in OpenCode
              const sessionRes = await fetch(`${opencodeUrl}/session`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: "oorty-bridge" }),
              });

              if (!sessionRes.ok) {
                const text = await sessionRes.text();
                throw new Error(`OpenCode session creation failed: ${sessionRes.status} ${text}`);
              }
              const session = (await sessionRes.json()) as { id: string };

              const completionId = "chatcmpl-" + Math.random().toString(36).slice(2);
              const created = Math.floor(Date.now() / 1000);

              try {
                if (isStream) {
                  // Connect to OpenCode's SSE stream before dispatching prompt_async
                  const eventReq = http.request(
                    `${opencodeUrl}/event`,
                    {
                      method: "GET",
                      headers: { Accept: "text/event-stream" },
                    },
                    (eventRes) => {
                      res.writeHead(200, {
                        "Content-Type": "text/event-stream; charset=utf-8",
                        "Cache-Control": "no-cache",
                        Connection: "keep-alive",
                      });

                      // Initial chunk with assistant role
                      const chunkRole = {
                        id: completionId,
                        object: "chat.completion.chunk",
                        created,
                        model: payload.model,
                        choices: [
                          { index: 0, delta: { role: "assistant", content: "" }, finish_reason: null },
                        ],
                      };
                      res.write(`data: ${JSON.stringify(chunkRole)}\n\n`);

                      let buffer = "";
                      let tokensInfo: any = null;

                      eventRes.on("data", (chunk: Buffer) => {
                        buffer += chunk.toString();
                        const lines = buffer.split("\n");
                        buffer = lines.pop() || "";

                        for (const line of lines) {
                          const trimmed = line.trim();
                          if (!trimmed.startsWith("data:")) continue;
                          const jsonStr = trimmed.slice(5).trim();
                          if (!jsonStr) continue;

                          try {
                            const evt = JSON.parse(jsonStr);
                            const p = evt.properties || {};
                            if (p.sessionID !== session.id) continue;

                            if (evt.type === "message.part.delta" && p.delta) {
                              const chunkDelta = {
                                id: completionId,
                                object: "chat.completion.chunk",
                                created,
                                model: payload.model,
                                choices: [
                                  { index: 0, delta: { content: p.delta }, finish_reason: null },
                                ],
                              };
                              res.write(`data: ${JSON.stringify(chunkDelta)}\n\n`);
                            } else if (
                              evt.type === "message.part.updated" &&
                              p.part?.type === "step-finish"
                            ) {
                              if (p.part.tokens) {
                                tokensInfo = p.part.tokens;
                              }
                            } else if (evt.type === "session.idle") {
                              const inputTokens = tokensInfo?.input || 15;
                              const outputTokens = tokensInfo?.output || 15;
                              const totalTokens = tokensInfo?.total || inputTokens + outputTokens;

                              const chunkFinish = {
                                id: completionId,
                                object: "chat.completion.chunk",
                                created,
                                model: payload.model,
                                choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
                                usage: {
                                  prompt_tokens: inputTokens,
                                  completion_tokens: outputTokens,
                                  total_tokens: totalTokens,
                                },
                              };
                              res.write(`data: ${JSON.stringify(chunkFinish)}\n\n`);
                              res.write("data: [DONE]\n\n");
                              res.end();
                              eventReq.destroy();
                            }
                          } catch {
                            // Ignore malformed SSE lines
                          }
                        }
                      });

                      eventRes.on("error", (err) => {
                        logger.error("[OpenCodeBridge] Event stream error:", err);
                        res.end();
                      });
                    },
                  );

                  eventReq.on("error", (err) => {
                    logger.error("[OpenCodeBridge] Failed to connect to event stream:", err);
                    res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
                    res.end(JSON.stringify({ error: { message: err.message } }));
                  });

                  eventReq.end();

                  // Dispatch prompt to OpenCode asynchronously
                  const asyncRes = await fetch(`${opencodeUrl}/session/${session.id}/prompt_async`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      model: { providerID: "opencode", modelID: modelId },
                      parts: [{ type: "text", text: promptText }],
                    }),
                  });

                  if (!asyncRes.ok && asyncRes.status !== 204) {
                    const text = await asyncRes.text();
                    throw new Error(`OpenCode prompt_async failed: ${asyncRes.status} ${text}`);
                  }
                } else {
                  // Non-streaming fallback: synchronous message endpoint
                  const msgRes = await fetch(`${opencodeUrl}/session/${session.id}/message`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      model: { providerID: "opencode", modelID: modelId },
                      parts: [{ type: "text", text: promptText }],
                    }),
                  });

                  if (!msgRes.ok) {
                    const text = await msgRes.text();
                    throw new Error(`OpenCode message execution failed: ${msgRes.status} ${text}`);
                  }

                  const msgData = (await msgRes.json()) as any;
                  let replyText = "";
                  if (Array.isArray(msgData.parts)) {
                    for (const p of msgData.parts) {
                      if (p.type === "text" && typeof p.text === "string") {
                        replyText += p.text;
                      }
                    }
                  }

                  const inputTokens = msgData.info?.tokens?.input || 15;
                  const outputTokens = msgData.info?.tokens?.output || replyText.length;
                  const totalTokens = msgData.info?.tokens?.total || inputTokens + outputTokens;

                  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                  res.end(
                    JSON.stringify({
                      id: completionId,
                      object: "chat.completion",
                      created,
                      model: payload.model,
                      choices: [
                        {
                          index: 0,
                          message: { role: "assistant", content: replyText },
                          finish_reason: "stop",
                        },
                      ],
                      usage: {
                        prompt_tokens: inputTokens,
                        completion_tokens: outputTokens,
                        total_tokens: totalTokens,
                      },
                    }),
                  );
                }
              } finally {
                // Keep session alive long enough for asynchronous streaming to complete before cleanup
                setTimeout(() => {
                  fetch(`${opencodeUrl}/session/${session.id}`, { method: "DELETE" }).catch(() => {});
                }, isStream ? 60000 : 2000);
              }
            } catch (err: any) {
              logger.error("[OpenCodeBridge] Chat completion error:", err);
              if (!res.headersSent) {
                res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
                res.end(
                  JSON.stringify({
                    error: {
                      message: err.message || "Failed to process chat completion via OpenCode",
                      type: "opencode_bridge_error",
                    },
                  }),
                );
              } else {
                res.end();
              }
            }
          });
          return;
        }

        // Forward all other routes (such as /api/model) directly to OpenCode
        try {
          const targetUrl = new URL(req.url || "/", opencodeUrl);
          const fwdHeaders = { ...req.headers };
          delete fwdHeaders.host;
          const proxyResp = await fetch(targetUrl, {
            method: req.method,
            headers: fwdHeaders as Record<string, string>,
            body: req.method !== "GET" && req.method !== "HEAD" ? (req as any) : undefined,
            duplex: "half",
          });
          res.writeHead(proxyResp.status, Object.fromEntries(proxyResp.headers.entries()));
          const buffer = await proxyResp.arrayBuffer();
          res.end(Buffer.from(buffer));
        } catch (err: any) {
          res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: { message: err.message } }));
        }
      });

      srv.on("error", (err) => {
        logger.error("[OpenCodeBridge] HTTP Server error:", err);
        reject(err);
      });

      srv.listen(this.bridgePort, "127.0.0.1", () => {
        logger.info(`[OpenCodeBridge] Listening on http://127.0.0.1:${this.bridgePort}`);
        this.server = srv;
        resolve(this.bridgePort);
      });
    });
  }

  public stop(): Promise<void> {
    if (!this.server) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.server?.close(() => {
        this.server = null;
        resolve();
      });
    });
  }
}
