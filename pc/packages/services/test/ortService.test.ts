import assert from "node:assert/strict";
import test from "node:test";
import { OrtService, OortsSwarmService, migrateOrtConfig } from "../src/ort/index.js";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setDataBaseDir } from "../src/paths.js";

test("OrtService configuration, legacy migration, memory RAG, and reminders", async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), "ort-test-"));
  setDataBaseDir(tempDir);
  const service = OrtService.getInstance();

  t.after(async () => {
    service.dispose();
    await rm(tempDir, { recursive: true, force: true });
  });

  await t.test("loads default Sednium v4.1 Ort configuration", async () => {
    const config = await service.getConfig();
    assert.equal(config.persona.name, "Ort");
    assert.equal(config.appearance.auraStyle, "subtle_pulse");
    assert.equal(config.appearance.eyeStyle, "attentive");
    assert.equal(config.appearance.primaryColor, "#EC5E27");
    assert.equal(config.appearance.secondaryColor, "#FDFBF7");
    assert.equal(config.appearance.canvasColor, "#0F0F10");
    assert.equal(config.appearance.surfaceColor, "#18181B");
    assert.equal(config.model.isVisionCapable, false);
    assert.equal(config.model.allowDesktopAutomation, false);
  });

  await t.test("migrateOrtConfig safely migrates legacy v3.x parameters", () => {
    const legacy = {
      id: "legacy_ort",
      version: "3.0.0",
      primaryColor: "#7C3AED",
      accentColor: "#38BDF8",
      auraStyle: "cosmic",
      accessory: "halo",
      humor: 0.8,
      chattiness: 0.5,
    };
    const migrated = migrateOrtConfig(legacy);
    assert.equal(migrated.version, "4.1.0");
    assert.equal(migrated.appearance.primaryColor, "#EC5E27");
    assert.equal(migrated.appearance.secondaryColor, "#FDFBF7");
    assert.equal(migrated.appearance.auraStyle, "subtle_pulse");
    assert.equal(migrated.appearance.eyeStyle, "attentive");
    assert.equal(migrated.persona.warmth, 0.8);
    assert.equal(migrated.persona.verbosity, 0.5);
    assert.equal(migrated.persona.rigor, 0.95);
  });

  await t.test("updates and persists customized Ort config", async () => {
    const updated = await service.saveConfig({
      persona: {
        name: "Starlight Ort",
        title: "Principal Architect",
        customPrompt: "Helpful companion who loves systems architecture.",
        warmth: 0.95,
        rigor: 0.98,
        verbosity: 0.5,
        humor: 0.8,
        chattiness: 0.7,
      },
      appearance: {
        primaryColor: "#EC5E27",
        secondaryColor: "#FDFBF7",
        canvasColor: "#0F0F10",
        surfaceColor: "#18181B",
        auraStyle: "phosphor_glow",
        eyeStyle: "reflective",
        hairlineBorder: true,
        accessory: "none",
      },
    });
    assert.equal(updated.persona.name, "Starlight Ort");
    assert.equal(updated.appearance.auraStyle, "phosphor_glow");
    assert.equal(updated.appearance.eyeStyle, "reflective");

    const reloaded = await service.getConfig();
    assert.equal(reloaded.persona.name, "Starlight Ort");
    assert.equal(reloaded.appearance.auraStyle, "phosphor_glow");
  });

  await t.test("strictly gates desktop automation when vision model is missing", async () => {
    // Non-vision model
    await service.saveConfig({
      model: {
        provider: "local_gguf",
        modelId: "llama-3-8b.gguf",
        isVisionCapable: false,
        allowDesktopAutomation: false,
        temperature: 0.2,
      },
    });
    const check1 = await service.verifyAutomationCapability("screen_click");
    assert.equal(check1.allowed, false);
    assert.ok(check1.error?.includes("ORT_VISION_REQUIRED"));

    // Vision model enabled with desktop automation flag
    await service.saveConfig({
      model: {
        provider: "local_gguf",
        modelId: "qwen2-vl-7b.gguf",
        isVisionCapable: true,
        allowDesktopAutomation: true,
        temperature: 0.2,
      },
    });
    const check2 = await service.verifyAutomationCapability("screen_click");
    assert.equal(check2.allowed, true);
    assert.equal(check2.error, undefined);
  });

  await t.test("stores and recalls facts in companion memory vault", async () => {
    await service.addMemory("The user lives in Vancouver and likes herbal tea.", ["preferences"]);
    await service.addMemory("The user's favorite programming language is Kotlin.", ["tech"]);

    const recalled1 = await service.recallMemories("What tea do I like?");
    assert.ok(recalled1.some((m) => m.includes("herbal tea")));

    const recalled2 = await service.recallMemories("Kotlin project details");
    assert.ok(recalled2.some((m) => m.includes("Kotlin")));
  });

  await t.test("creates, lists, and checks due reminders", async () => {
    const now = Date.now();
    const reminder = await service.createReminder("Drink water", now - 500, "mobile", "high", "Hydration check");
    assert.equal(reminder.title, "Drink water");
    assert.equal(reminder.priority, "high");
    assert.equal(reminder.isCompleted, false);

    const due = await service.checkDueReminders(now);
    assert.ok(due.some((r) => r.id === reminder.id));

    const activeList = await service.listReminders(false);
    assert.ok(!activeList.some((r) => r.id === reminder.id));
  });

  await t.test("assembles companion prompt with emotional warmth, rigor, and recalled memories", async () => {
    const promptData = await service.assemblePrompt("Could you recommend a beverage?");
    assert.ok(promptData.systemPrompt.includes("Starlight Ort"));
    assert.ok(promptData.systemPrompt.includes("herbal tea"));
    assert.ok(promptData.systemPrompt.includes("affectionate"));
  });
});

test("OortsSwarmService Kanban FSM, turn budget leases, receipt engine, and watchdog", async (t) => {
  const swarmService = new OortsSwarmService();

  t.after(() => {
    swarmService.dispose();
  });

  await t.test("creates swarm and dispatches cards through full verified lifecycle", async () => {
    const manifest = swarmService.createSwarm({
      parentConversationId: "conv-101",
      goal: "Implement post-quantum crypto module",
      globalTurnBudget: 16,
      watchdogTimeoutSeconds: 120,
    });

    assert.equal(manifest.cards.length, 0);

    const card1 = swarmService.addCard(manifest.swarmId, {
      title: "Explore existing crypto modules",
      assignedRole: "explorer",
      maxTurns: 4,
    });
    assert.equal(card1.state, "ready");

    // Claim card1
    const claimRes = swarmService.claimCard(card1.id, "oort-exp-01");
    assert.equal(claimRes.success, true);
    assert.equal(claimRes.card?.state, "working");

    // Record 2 turns
    const turn1 = swarmService.recordTurn(card1.id);
    assert.equal(turn1.allowed, true);
    assert.equal(turn1.remainingTurns, 3);

    // Mock command executor returning exit code 0
    swarmService.setCustomCommandExecutor(async () => {
      return { exitCode: 0, stdout: "PASS: 12 tests green", stderr: "", durationMs: 250 };
    });

    const receipt = await swarmService.submitForVerification(card1.id);
    assert.equal(receipt.status, "verified");
    assert.equal(receipt.exitCode, 0);
    assert.equal(card1.state, "verified");
  });

  await t.test("enforces dependency checking before claiming dependent card", async () => {
    const manifest = swarmService.createSwarm({
      parentConversationId: "conv-102",
      goal: "Chained tasks",
      globalTurnBudget: 20,
    });

    const cardA = swarmService.addCard(manifest.swarmId, {
      title: "Card A (Prerequisite)",
      assignedRole: "architect",
    });

    const cardB = swarmService.addCard(manifest.swarmId, {
      title: "Card B (Dependent)",
      assignedRole: "coder",
      dependencies: [cardA.id],
    });

    // Attempting to claim Card B while Card A is Ready fails
    const claimB1 = swarmService.claimCard(cardB.id, "oort-coder-01");
    assert.equal(claimB1.success, false);
    assert.ok(claimB1.reason?.includes("not verified"));

    // Verify Card A
    swarmService.claimCard(cardA.id, "oort-arch-01");
    await swarmService.submitForVerification(cardA.id);
    assert.equal(cardA.state, "verified");

    // Now Card B can be claimed
    const claimB2 = swarmService.claimCard(cardB.id, "oort-coder-01");
    assert.equal(claimB2.success, true);
    assert.equal(cardB.state, "working");
  });

  await t.test("permission request pauses watchdog, denial transitions card to cancelled", async () => {
    const manifest = swarmService.createSwarm({
      parentConversationId: "conv-103",
      goal: "Security test",
      globalTurnBudget: 10,
    });

    const card = swarmService.addCard(manifest.swarmId, {
      title: "Execute shell script",
      assignedRole: "coder",
    });

    swarmService.claimCard(card.id, "oort-coder-02");

    // Request elevated permission
    const req = swarmService.requestPermission(
      card.id,
      "run_command",
      { command: "rm -rf /tmp/test" },
      "high",
      "Cleanup temporary files"
    );

    assert.equal(card.state, "needs_you");
    assert.equal(req.status, "pending");

    // Operator denies action
    const resolveRes = swarmService.resolvePermission(card.id, req.requestId, "denied");
    assert.equal(resolveRes.success, true);
    assert.equal(card.state, "cancelled");
  });

  await t.test("turn budget exhaustion terminates card to failed state immediately", async () => {
    const manifest = swarmService.createSwarm({
      parentConversationId: "conv-104",
      goal: "Loop-of-loops prevention test",
      globalTurnBudget: 10,
    });

    const card = swarmService.addCard(manifest.swarmId, {
      title: "Tricky refactor",
      assignedRole: "coder",
      maxTurns: 2,
    });

    swarmService.claimCard(card.id, "oort-coder-03");

    const turn1 = swarmService.recordTurn(card.id);
    assert.equal(turn1.allowed, true);
    assert.equal(turn1.remainingTurns, 1);

    // Second turn hits maxTurns
    const turn2 = swarmService.recordTurn(card.id);
    assert.equal(turn2.allowed, false);
    assert.equal(turn2.remainingTurns, 0);
    assert.equal(card.state, "failed");
  });

  await t.test("rejects dependency cycles and self-dependencies in mission cards", async () => {
    const manifest = swarmService.createSwarm({
      parentConversationId: "conv-105",
      goal: "Cycle prevention test",
    });

    const cardA = swarmService.addCard(manifest.swarmId, {
      id: "card-A",
      title: "Task A",
      assignedRole: "architect",
    });

    const cardB = swarmService.addCard(manifest.swarmId, {
      id: "card-B",
      title: "Task B",
      assignedRole: "coder",
      dependencies: ["card-A"],
    });

    // Attempt to add circular dependency: card C depends on B, and card A depends on C
    assert.throws(() => {
      swarmService.addCard(manifest.swarmId, {
        id: "card-A-self",
        title: "Self loop",
        assignedRole: "coder",
        dependencies: ["card-A-self"],
      });
    }, /Self-dependency/);

    // Adding a card that creates a cycle (card A depends on card B, but B depends on A)
    assert.throws(() => {
      swarmService.addCard(manifest.swarmId, {
        id: "card-C",
        title: "Closing the loop",
        assignedRole: "auditor",
        dependencies: ["card-B"],
      });
      // Mutually closing the loop
      cardA.dependencies.push("card-B");
      swarmService.validateAcyclic(manifest.swarmId);
    }, /Dependency cycle detected/);
    // Cleanup dirty push
    cardA.dependencies = [];
  });

  await t.test("cascades failure to dependent cards when prerequisite card fails or is denied", async () => {
    const manifest = swarmService.createSwarm({
      parentConversationId: "conv-106",
      goal: "Cascade failure test",
      globalTurnBudget: 10,
    });

    const leadCard = swarmService.addCard(manifest.swarmId, {
      id: "card-lead",
      title: "Prerequisite setup",
      assignedRole: "architect",
      maxTurns: 1,
    });

    const dependentCard1 = swarmService.addCard(manifest.swarmId, {
      id: "card-dep1",
      title: "Downstream implementation",
      assignedRole: "coder",
      dependencies: ["card-lead"],
    });

    const dependentCard2 = swarmService.addCard(manifest.swarmId, {
      id: "card-dep2",
      title: "Downstream audit",
      assignedRole: "auditor",
      dependencies: ["card-dep1"],
    });

    assert.equal(dependentCard1.state, "ready");
    assert.equal(dependentCard2.state, "ready");

    // Claim lead card and fail it by exhausting turn budget
    swarmService.claimCard(leadCard.id, "oort-lead-worker");
    swarmService.recordTurn(leadCard.id);

    assert.equal(leadCard.state, "failed");
    // Both downstream dependent cards must have cascaded to failed immediately
    assert.equal(dependentCard1.state, "failed");
    assert.ok(dependentCard1.description.includes("Cascade failure"));
    assert.equal(dependentCard2.state, "failed");
    assert.ok(dependentCard2.description.includes("Cascade failure"));
  });
});
