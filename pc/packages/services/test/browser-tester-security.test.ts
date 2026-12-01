import test from "node:test";
import assert from "node:assert/strict";
import {
  createBrowserBridgeGlobals,
  type ActiveNodeReplCall,
} from "../../../apps/oorty-cli/packages/node-repl-host/src/browser-bridge.js";
import {
  BROWSER_UNAVAILABLE_IN_SUBAGENT_MESSAGE,
  NODE_REPL_BROWSER_BRIDGE_SYMBOL,
} from "../../../apps/oorty-cli/packages/node-repl-host/src/runtime-bridge.js";
import {
  createBuiltInBrowserTesterAgentProfile,
  createBuiltInExploreAgentProfile,
  isBuiltInBrowserTesterAgentProfile,
  isBuiltInExploreAgentProfile,
  BROWSER_TESTER_AGENT_TYPE,
  EXPLORE_AGENT_TYPE,
} from "../../../apps/oorty-cli/packages/core/src/subagent/profile.js";

test("Phase 3: Safe Headless Browser Subagent (browser-tester) Security & Scope", async (t) => {
  await t.test(
    "Test 1: Profile definitions verify Explore is read-only while browser-tester has mcp__node_repl__js",
    () => {
      const explore = createBuiltInExploreAgentProfile();
      assert.equal(explore.name, EXPLORE_AGENT_TYPE);
      assert.ok(isBuiltInExploreAgentProfile(explore));
      // Explore MUST NOT have mcp__node_repl__js or js tools
      assert.ok(!explore.tools?.includes("mcp__node_repl__js"));
      assert.ok(!explore.tools?.includes("js"));
      assert.ok(!explore.tools?.includes("*"));

      const browserTester = createBuiltInBrowserTesterAgentProfile();
      assert.equal(browserTester.name, BROWSER_TESTER_AGENT_TYPE);
      assert.ok(isBuiltInBrowserTesterAgentProfile(browserTester));
      assert.ok(browserTester.tools?.includes("mcp__node_repl__js"));
    },
  );

  await t.test(
    "Test 2: browser-bridge assertAvailable rejects Explore subagents unconditionally",
    () => {
      let activeCall: ActiveNodeReplCall | undefined = {
        generation: 1,
        signal: new AbortController().signal,
        requestMeta: {
          runtime_scope: "subagent",
          agent_profile_name: "explore",
          session_id: "test-session-123",
        },
      };

      const globals = createBrowserBridgeGlobals({
        documentationRoot: "/tmp/doc",
        generation: 1,
        getActiveCall: () => activeCall,
        session: () => ({} as any),
      });

      const bridge = globals[NODE_REPL_BROWSER_BRIDGE_SYMBOL] as any;
      assert.ok(bridge);

      // Explore subagent must be rejected with BROWSER_UNAVAILABLE_IN_SUBAGENT_MESSAGE
      assert.throws(
        () => bridge.assertAvailable(),
        (err: Error) => {
          assert.equal(err.message, BROWSER_UNAVAILABLE_IN_SUBAGENT_MESSAGE);
          return true;
        },
      );
    },
  );

  await t.test(
    "Test 3: browser-bridge rejects subagent calling non-headless backends (desktop IAB, computer use)",
    () => {
      let activeCall: ActiveNodeReplCall | undefined = {
        generation: 1,
        signal: new AbortController().signal,
        requestMeta: {
          runtime_scope: "subagent",
          agent_profile_name: "browser-tester",
          browser_backend: "desktop_iab",
          session_id: "test-session-123",
        },
      };

      const globals = createBrowserBridgeGlobals({
        documentationRoot: "/tmp/doc",
        generation: 1,
        getActiveCall: () => activeCall,
        session: () => ({} as any),
      });

      const bridge = globals[NODE_REPL_BROWSER_BRIDGE_SYMBOL] as any;
      assert.throws(
        () => bridge.assertAvailable(),
        /Subagent browser execution is strictly restricted to headless Chromium CDP backend/,
      );
    },
  );

  await t.test(
    "Test 4: browser-bridge allows browser-tester subagent using managed headless backend",
    () => {
      let activeCall: ActiveNodeReplCall | undefined = {
        generation: 1,
        signal: new AbortController().signal,
        requestMeta: {
          runtime_scope: "subagent",
          agent_profile_name: "browser-tester",
          browser_backend: "headless",
          session_id: "test-session-123",
        },
      };

      const globals = createBrowserBridgeGlobals({
        documentationRoot: "/tmp/doc",
        generation: 1,
        getActiveCall: () => activeCall,
        session: () => ({} as any),
      });

      const bridge = globals[NODE_REPL_BROWSER_BRIDGE_SYMBOL] as any;
      // Should not throw, returns active call
      const active = bridge.assertAvailable();
      assert.equal(active, activeCall);
    },
  );

  await t.test(
    "Test 5: browser-bridge allows main runtime with full capabilities",
    () => {
      let activeCall: ActiveNodeReplCall | undefined = {
        generation: 1,
        signal: new AbortController().signal,
        requestMeta: {
          runtime_scope: "main",
          session_id: "test-main-session",
        },
      };

      const globals = createBrowserBridgeGlobals({
        documentationRoot: "/tmp/doc",
        generation: 1,
        getActiveCall: () => activeCall,
        session: () => ({} as any),
      });

      const bridge = globals[NODE_REPL_BROWSER_BRIDGE_SYMBOL] as any;
      const active = bridge.assertAvailable();
      assert.equal(active, activeCall);
    },
  );

  await t.test(
    "Test 6: NodeReplBrowserBroker socket authorization strictly validates tokens, profiles, and backends",
    async () => {
      const { createNodeReplBrowserBroker } = await import(
        "../../../apps/oorty-cli/packages/bootstrap/src/app/node-repl-browser-broker.js"
      );
      const { createConnection } = await import("node:net");
      const { randomUUID } = await import("node:crypto");

      const mockPort = {
        list: async () => [
          { id: "headless_chrome", type: "cdp" as const, name: "Headless Chrome", capabilities: {} },
          { id: "desktop_electron", type: "iab" as const, name: "Desktop IAB", capabilities: {} },
        ],
        execute: async () => ({ ok: true as const, method: "eval" }),
      };

      const broker = createNodeReplBrowserBroker({
        browserControlPort: mockPort as any,
        logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
      });

      await broker.ready;

      const sendRequest = async (payload: any): Promise<any> => {
        return new Promise((resolve, reject) => {
          const client = createConnection(broker.socketPath);
          let data = "";
          client.on("connect", () => {
            client.write(JSON.stringify(payload) + "\n");
          });
          client.on("data", (chunk) => {
            data += chunk.toString("utf8");
            if (data.includes("\n")) {
              client.end();
            }
          });
          client.on("end", () => {
            try {
              resolve(JSON.parse(data.trim()));
            } catch (err) {
              reject(err);
            }
          });
          client.on("error", reject);
        });
      };

      try {
        // Case 6A: Invalid token
        const badTokenRes = await sendRequest({
          id: randomUUID(),
          op: "list",
          token: "0000000000000000000000000000000000000000000000000000000000000000",
          sessionId: "test-sess",
          runtimeScope: "main",
        });
        assert.equal(badTokenRes.ok, false);
        assert.match(badTokenRes.error, /not authorized/);

        // Case 6B: Subagent with non-browser-tester profile (e.g. explore)
        const exploreRes = await sendRequest({
          id: randomUUID(),
          op: "list",
          token: broker.token,
          sessionId: "test-sess",
          runtimeScope: "subagent",
          agentProfileName: "explore",
        });
        assert.equal(exploreRes.ok, false);
        assert.match(exploreRes.error, /Browser is not available in subagent/);

        // Case 6C: Subagent with browser-tester profile but desktop_iab backend
        const iabRes = await sendRequest({
          id: randomUUID(),
          op: "list",
          token: broker.token,
          sessionId: "test-sess",
          runtimeScope: "subagent",
          agentProfileName: "browser-tester",
          browserBackend: "desktop_iab",
        });
        assert.equal(iabRes.ok, false);
        assert.match(iabRes.error, /restricted to managed headless Chromium/);

        // Case 6D: Subagent with browser-tester profile and headless backend -> SUCCEEDS & filters to headless only
        const successRes = await sendRequest({
          id: randomUUID(),
          op: "list",
          token: broker.token,
          sessionId: "test-sess",
          runtimeScope: "subagent",
          agentProfileName: "browser-tester",
          browserBackend: "headless",
        });
        assert.equal(successRes.ok, true);
        assert.equal(successRes.browsers.length, 1);
        assert.equal(successRes.browsers[0].id, "headless_chrome");
        assert.equal(successRes.browsers[0].type, "cdp");
      } finally {
        await broker.close();
      }
    },
  );
});
