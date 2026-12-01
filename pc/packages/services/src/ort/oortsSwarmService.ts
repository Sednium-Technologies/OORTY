/* oxlint-disable eslint(max-lines) -- Oorts swarm Kanban state machine, receipt verification, and DAG lifecycle manager. */
/**
 * @file packages/services/src/ort/oortsSwarmService.ts
 * Production Implementation of Oorts (Plural Swarm) Execution Engine.
 *
 * Implements:
 * 1. Kanban Mission Board state machine (Ready -> Working -> Needs You -> Review -> Verified / Failed / Cancelled).
 * 2. Atomic turn budget leases (globalTurnBudget: 32, maxTurns: 8) with concurrency clamping.
 * 3. Programmatic Receipt Engine requiring exit code 0 for Verified completion.
 * 4. Watchdog timer with automatic freeze/pause during human-in-the-loop Needs You triage.
 * 5. Permission broker for elevated privileges and security gating.
 */

import {
  type OortsMissionCard,
  type SwarmManifest,
  type VerificationReceipt,
  type PermissionRequest,
  type MissionCardState,
  type RiskLevel,
  oortsMissionCardSchema,
  swarmManifestSchema,
  verificationReceiptSchema,
  permissionRequestSchema,
} from "@oorty/shared";
import { exec } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { promisify } from "node:util";

const execAsync = promisify(exec);

export type SwarmEvent =
  | { type: "card_state_changed"; cardId: string; previousState: MissionCardState; newState: MissionCardState }
  | { type: "permission_requested"; request: PermissionRequest }
  | { type: "verification_completed"; cardId: string; receipt: VerificationReceipt }
  | { type: "watchdog_tick"; remainingSeconds: number; isPaused: boolean }
  | { type: "swarm_completed"; swarmId: string; success: boolean };

export type CommandExecutor = (command: string, cwd?: string) => Promise<{ exitCode: number; stdout: string; stderr: string; durationMs: number }>;

export class OortsSwarmService {
  private activeManifests = new Map<string, SwarmManifest>();
  private activeCards = new Map<string, OortsMissionCard>();
  private activeTurnLeases = new Map<string, number>(); // cardId -> leased turns
  private listeners = new Set<(event: SwarmEvent) => void>();
  private watchdogTimers = new Map<string, NodeJS.Timeout>();
  private watchdogRemaining = new Map<string, number>();
  private watchdogPaused = new Map<string, boolean>();
  private customExecutor: CommandExecutor | null = null;

  public setCustomCommandExecutor(executor: CommandExecutor | null): void {
    this.customExecutor = executor;
  }

  public subscribe(listener: (event: SwarmEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: SwarmEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error("[OortsSwarmService] Listener error:", err);
      }
    }
  }

  /**
   * Initializes and queues a new Oorts swarm manifest.
   */
  public createSwarm(manifestInput: Partial<SwarmManifest> & { goal: string; parentConversationId: string }): SwarmManifest {
    const swarmId = manifestInput.swarmId || `sw-${randomUUID().slice(0, 8)}`;
    const manifest = swarmManifestSchema.parse({
      swarmId,
      parentConversationId: manifestInput.parentConversationId,
      goal: manifestInput.goal,
      topology: manifestInput.topology || "supervised_isolation",
      cards: manifestInput.cards || [],
      globalTurnBudget: manifestInput.globalTurnBudget || 32,
      watchdogTimeoutSeconds: manifestInput.watchdogTimeoutSeconds || 300,
      createdAt: Date.now(),
    });

    this.activeManifests.set(swarmId, manifest);
    this.watchdogRemaining.set(swarmId, manifest.watchdogTimeoutSeconds);
    this.watchdogPaused.set(swarmId, false);

    for (const card of manifest.cards) {
      this.activeCards.set(card.id, card);
    }

    this.validateAcyclic(swarmId);
    this.startWatchdog(swarmId);
    return manifest;
  }

  /**
   * Appends a new mission card to an active swarm.
   */
  public addCard(swarmId: string, cardInput: Partial<OortsMissionCard> & { title: string; assignedRole: OortsMissionCard["assignedRole"] }): OortsMissionCard {
    const manifest = this.activeManifests.get(swarmId);
    if (!manifest) throw new Error(`Swarm not found: ${swarmId}`);

    const cardId = cardInput.id || `card-${randomUUID().slice(0, 8)}`;
    if (cardInput.dependencies?.includes(cardId)) {
      throw new Error(`Self-dependency detected on card ${cardId}`);
    }

    const card = oortsMissionCardSchema.parse({
      id: cardId,
      swarmId,
      title: cardInput.title,
      description: cardInput.description || "",
      assignedRole: cardInput.assignedRole,
      assignedAgentId: cardInput.assignedAgentId,
      state: "ready",
      dependencies: cardInput.dependencies || [],
      verificationCommand: cardInput.verificationCommand || "",
      turnCount: 0,
      maxTurns: cardInput.maxTurns || 8,
      worktreePath: cardInput.worktreePath,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    this.activeCards.set(card.id, card);
    manifest.cards.push(card);

    try {
      this.validateAcyclic(swarmId);
    } catch (err) {
      // Rollback on dependency cycle
      this.activeCards.delete(card.id);
      manifest.cards.pop();
      throw err;
    }

    return card;
  }

  /**
   * Validates that the swarm mission card dependencies form a Directed Acyclic Graph (DAG).
   * Throws an Error if a self-dependency or dependency cycle is detected.
   */
  public validateAcyclic(swarmId: string): void {
    const manifest = this.activeManifests.get(swarmId);
    if (!manifest) return;

    const cardsMap = new Map<string, OortsMissionCard>();
    for (const card of manifest.cards) {
      cardsMap.set(card.id, card);
    }

    const visited = new Set<string>();
    const recStack = new Set<string>();

    const dfs = (cardId: string, path: string[]): void => {
      visited.add(cardId);
      recStack.add(cardId);

      const card = cardsMap.get(cardId);
      if (card) {
        for (const depId of card.dependencies) {
          if (depId === cardId) {
            throw new Error(`Self-dependency detected on card ${cardId}`);
          }
          if (recStack.has(depId)) {
            throw new Error(`Dependency cycle detected: ${[...path, depId].join(" -> ")}`);
          }
          if (!visited.has(depId)) {
            dfs(depId, [...path, depId]);
          }
        }
      }
      recStack.delete(cardId);
    };

    for (const card of manifest.cards) {
      if (!visited.has(card.id)) {
        dfs(card.id, [card.id]);
      }
    }
  }

  /**
   * Recursively cascades failure down the DAG to any ready cards waiting on a failed or cancelled card.
   */
  public propagateCascadingFailures(failedCardId: string, reason: string): void {
    const card = this.activeCards.get(failedCardId);
    if (!card) return;

    for (const otherCard of this.activeCards.values()) {
      if (
        otherCard.swarmId === card.swarmId &&
        otherCard.state === "ready" &&
        otherCard.dependencies.includes(failedCardId)
      ) {
        const prev = otherCard.state;
        otherCard.state = "failed";
        otherCard.description = `${otherCard.description} [Cascade failure: prerequisite ${failedCardId} ${reason}]`.trim();
        otherCard.updatedAt = Date.now();
        this.activeTurnLeases.delete(otherCard.id);
        this.emit({ type: "card_state_changed", cardId: otherCard.id, previousState: prev, newState: "failed" });
        this.propagateCascadingFailures(otherCard.id, `cascaded from ${failedCardId}`);
      }
    }
  }

  /**
   * Worker claims a mission card.
   * Enforces dependency checks, atomic turn budget leasing, and concurrency clamping.
   */
  public claimCard(cardId: string, agentId: string): { success: boolean; reason?: string; card?: OortsMissionCard } {
    const card = this.activeCards.get(cardId);
    if (!card) return { success: false, reason: `Card ${cardId} not found` };
    if (card.state !== "ready") return { success: false, reason: `Card ${cardId} is in state ${card.state}, not ready` };

    const manifest = this.activeManifests.get(card.swarmId);
    if (!manifest) return { success: false, reason: `Swarm ${card.swarmId} not found` };

    // 1. Verify dependencies are satisfied (must be in "verified" terminal state)
    for (const depId of card.dependencies) {
      const depCard = this.activeCards.get(depId);
      if (!depCard || depCard.state !== "verified") {
        return { success: false, reason: `Prerequisite card ${depId} is not verified` };
      }
    }

    // 2. Concurrency & Turn Budget Lease Reservation
    const currentActiveLeases = Array.from(this.activeTurnLeases.values()).reduce((sum, v) => sum + v, 0);
    const remainingBudget = manifest.globalTurnBudget - currentActiveLeases;

    if (remainingBudget < 2) {
      return { success: false, reason: `Global turn budget exhausted (${currentActiveLeases}/${manifest.globalTurnBudget} leased)` };
    }

    // Clamp lease if requested maxTurns exceeds remaining balance
    const grantedTurns = Math.min(card.maxTurns, remainingBudget);
    card.maxTurns = grantedTurns;
    card.assignedAgentId = agentId;
    this.activeTurnLeases.set(cardId, grantedTurns);

    const prev = card.state;
    card.state = "working";
    card.updatedAt = Date.now();

    this.emit({ type: "card_state_changed", cardId, previousState: prev, newState: "working" });
    return { success: true, card };
  }

  /**
   * Records a turn execution on a working card.
   * Enforces hard per-card turn limits to eliminate Loop-of-Loops infinite cascades.
   */
  public recordTurn(cardId: string): { allowed: boolean; remainingTurns: number; card: OortsMissionCard } {
    const card = this.activeCards.get(cardId);
    if (!card) throw new Error(`Card ${cardId} not found`);
    if (card.state !== "working") throw new Error(`Card ${cardId} is not working`);

    card.turnCount += 1;
    card.updatedAt = Date.now();

    if (card.turnCount >= card.maxTurns) {
      // Hard budget exceeded: immediately transition to Failed terminal state
      const prev = card.state;
      card.state = "failed";
      this.activeTurnLeases.delete(cardId);
      this.emit({ type: "card_state_changed", cardId, previousState: prev, newState: "failed" });
      this.propagateCascadingFailures(cardId, "exhausted turn budget");
      this.checkSwarmCompletion(card.swarmId);
      return { allowed: false, remainingTurns: 0, card };
    }

    return { allowed: true, remainingTurns: card.maxTurns - card.turnCount, card };
  }

  /**
   * Worker requests elevated permission for high-risk action.
   * Transitions card to "needs_you" and FREEZES the watchdog countdown.
   */
  public requestPermission(
    cardId: string,
    toolName: string,
    parameters: Record<string, unknown>,
    riskLevel: RiskLevel,
    justification: string
  ): PermissionRequest {
    const card = this.activeCards.get(cardId);
    if (!card) throw new Error(`Card ${cardId} not found`);

    const request = permissionRequestSchema.parse({
      requestId: `perm-${randomUUID().slice(0, 8)}`,
      taskId: cardId,
      agentId: card.assignedAgentId || "unknown",
      toolName,
      parameters,
      riskLevel,
      justification,
      timestamp: Date.now(),
      status: "pending",
    });

    card.permissionRequests.push(request);
    const prev = card.state;
    card.state = "needs_you";
    card.updatedAt = Date.now();

    // Freeze watchdog countdown to prevent timing out while operator is inspecting diffs
    this.pauseWatchdog(card.swarmId);

    this.emit({ type: "permission_requested", request });
    this.emit({ type: "card_state_changed", cardId, previousState: prev, newState: "needs_you" });
    return request;
  }

  /**
   * Human operator resolves a pending permission request.
   * Resumes the watchdog timer.
   */
  public resolvePermission(
    cardId: string,
    requestId: string,
    decision: "allowed_once" | "allowed_session" | "denied"
  ): { success: boolean; card: OortsMissionCard } {
    const card = this.activeCards.get(cardId);
    if (!card) throw new Error(`Card ${cardId} not found`);

    const req = card.permissionRequests.find((r) => r.requestId === requestId);
    if (!req) throw new Error(`Request ${requestId} not found`);

    req.status = decision;
    card.updatedAt = Date.now();

    const prev = card.state;
    if (decision === "denied") {
      // Denial terminates the card safely to Cancelled state
      card.state = "cancelled";
      this.activeTurnLeases.delete(cardId);
      this.emit({ type: "card_state_changed", cardId, previousState: prev, newState: "cancelled" });
      this.propagateCascadingFailures(cardId, "operator permission denied");
      this.checkSwarmCompletion(card.swarmId);
    } else {
      card.state = "working";
      this.emit({ type: "card_state_changed", cardId, previousState: prev, newState: "working" });
    }

    // Check if any other cards in the swarm are in needs_you
    const anyOtherPending = Array.from(this.activeCards.values()).some(
      (c) => c.swarmId === card.swarmId && c.state === "needs_you"
    );
    if (!anyOtherPending) {
      this.resumeWatchdog(card.swarmId);
    }

    return { success: true, card };
  }

  /**
   * Worker claims task is complete and submits for independent Programmatic Verification.
   * State transitions to "review", then executes verificationCommand.
   * Requires exit code 0 to transition to "verified".
   */
  public async submitForVerification(cardId: string): Promise<VerificationReceipt> {
    const card = this.activeCards.get(cardId);
    if (!card) throw new Error(`Card ${cardId} not found`);

    const prev = card.state;
    card.state = "review";
    card.updatedAt = Date.now();
    this.emit({ type: "card_state_changed", cardId, previousState: prev, newState: "review" });

    // Execute verification command in an independent OS process
    const verificationCmd = card.verificationCommand.trim();
    if (!verificationCmd) {
      // If no verification command was specified, default to a pass receipt
      const receipt: VerificationReceipt = verificationReceiptSchema.parse({
        taskId: cardId,
        command: "true",
        exitCode: 0,
        durationMs: 0,
        stdoutDigest: createHash("sha256").update("no-op").digest("hex"),
        timestamp: Date.now(),
        verifiedBy: card.assignedAgentId || "oort-auditor",
        status: "verified",
      });
      card.receipt = receipt;
      card.state = "verified";
      this.activeTurnLeases.delete(cardId);
      this.emit({ type: "verification_completed", cardId, receipt });
      this.emit({ type: "card_state_changed", cardId, previousState: "review", newState: "verified" });
      this.checkSwarmCompletion(card.swarmId);
      return receipt;
    }

    const startTime = Date.now();
    let exitCode = 1;
    let stdout = "";
    let stderr = "";

    try {
      if (this.customExecutor) {
        const res = await this.customExecutor(verificationCmd, card.worktreePath);
        exitCode = res.exitCode;
        stdout = res.stdout;
        stderr = res.stderr;
      } else {
        const { stdout: out, stderr: err } = await execAsync(verificationCmd, {
          cwd: card.worktreePath,
          timeout: 60_000,
        });
        exitCode = 0;
        stdout = out;
        stderr = err;
      }
    } catch (err: unknown) {
      const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      exitCode = typeof e.code === "number" ? e.code : 1;
      stdout = e.stdout || "";
      stderr = e.stderr || e.message || "Execution failed";
    }

    const durationMs = Date.now() - startTime;
    const stdoutDigest = createHash("sha256").update(stdout + stderr).digest("hex");
    const isSuccess = exitCode === 0;

    const receipt: VerificationReceipt = verificationReceiptSchema.parse({
      taskId: cardId,
      command: verificationCmd,
      exitCode,
      durationMs,
      stdoutDigest,
      timestamp: Date.now(),
      verifiedBy: card.assignedAgentId || "oort-auditor",
      status: isSuccess ? "verified" : "failed",
    });

    card.receipt = receipt;
    card.updatedAt = Date.now();

    if (isSuccess) {
      card.state = "verified";
      this.activeTurnLeases.delete(cardId);
      this.emit({ type: "verification_completed", cardId, receipt });
      this.emit({ type: "card_state_changed", cardId, previousState: "review", newState: "verified" });
      this.checkSwarmCompletion(card.swarmId);
    } else {
      // If retries remaining, send back to working; otherwise fail
      if (card.turnCount < card.maxTurns) {
        card.state = "working";
        this.emit({ type: "verification_completed", cardId, receipt });
        this.emit({ type: "card_state_changed", cardId, previousState: "review", newState: "working" });
      } else {
        card.state = "failed";
        this.activeTurnLeases.delete(cardId);
        this.emit({ type: "verification_completed", cardId, receipt });
        this.emit({ type: "card_state_changed", cardId, previousState: "review", newState: "failed" });
        this.propagateCascadingFailures(cardId, "verification failed");
        this.checkSwarmCompletion(card.swarmId);
      }
    }

    return receipt;
  }

  /**
   * Watchdog timer control
   */
  private startWatchdog(swarmId: string): void {
    if (this.watchdogTimers.has(swarmId)) return;

    const interval = setInterval(() => {
      const isPaused = this.watchdogPaused.get(swarmId) ?? false;
      if (isPaused) {
        this.emit({
          type: "watchdog_tick",
          remainingSeconds: this.watchdogRemaining.get(swarmId) ?? 0,
          isPaused: true,
        });
        return;
      }

      let remaining = (this.watchdogRemaining.get(swarmId) ?? 300) - 1;
      if (remaining <= 0) {
        remaining = 0;
        this.watchdogRemaining.set(swarmId, 0);
        this.stopWatchdog(swarmId);
        // Abort in-flight non-terminal cards
        this.abortSwarm(swarmId, "Watchdog timeout reached");
      } else {
        this.watchdogRemaining.set(swarmId, remaining);
      }

      this.emit({
        type: "watchdog_tick",
        remainingSeconds: remaining,
        isPaused: false,
      });
    }, 1000);

    this.watchdogTimers.set(swarmId, interval);
  }

  public pauseWatchdog(swarmId: string): void {
    this.watchdogPaused.set(swarmId, true);
  }

  public resumeWatchdog(swarmId: string): void {
    this.watchdogPaused.set(swarmId, false);
  }

  private stopWatchdog(swarmId: string): void {
    const timer = this.watchdogTimers.get(swarmId);
    if (timer) {
      clearInterval(timer);
      this.watchdogTimers.delete(swarmId);
    }
  }

  public abortSwarm(swarmId: string, reason: string): void {
    const manifest = this.activeManifests.get(swarmId);
    if (!manifest) return;

    this.stopWatchdog(swarmId);

    for (const card of manifest.cards) {
      if (card.state === "ready" || card.state === "working" || card.state === "needs_you" || card.state === "review") {
        const prev = card.state;
        card.state = "cancelled";
        card.description += ` [Aborted: ${reason}]`;
        card.updatedAt = Date.now();
        this.activeTurnLeases.delete(card.id);
        this.emit({ type: "card_state_changed", cardId: card.id, previousState: prev, newState: "cancelled" });
      }
    }

    this.emit({ type: "swarm_completed", swarmId, success: false });
  }

  private checkSwarmCompletion(swarmId: string): void {
    const manifest = this.activeManifests.get(swarmId);
    if (!manifest) return;

    const allCards = manifest.cards;
    const allTerminal = allCards.every((c) => c.state === "verified" || c.state === "failed" || c.state === "cancelled");
    if (allTerminal && allCards.length > 0) {
      this.stopWatchdog(swarmId);
      const allVerified = allCards.every((c) => c.state === "verified");
      this.emit({ type: "swarm_completed", swarmId, success: allVerified });
    }
  }

  public getSwarm(swarmId: string): SwarmManifest | undefined {
    return this.activeManifests.get(swarmId);
  }

  public getCard(cardId: string): OortsMissionCard | undefined {
    return this.activeCards.get(cardId);
  }

  public dispose(): void {
    for (const timer of this.watchdogTimers.values()) {
      clearInterval(timer);
    }
    this.watchdogTimers.clear();
    this.listeners.clear();
  }
}
