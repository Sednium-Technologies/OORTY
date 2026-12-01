import {
  type OrtConfig,
  type OrtReminder,
  createDefaultOrtConfig,
  migrateOrtConfig,
  ortConfigSchema,
  ortReminderSchema,
  buildCompanionPromptContribution,
} from "@oorty/shared";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { getOortyDataRootDir } from "#src/paths.js";
import { readSettings } from "#src/setting/settingService.js";

export interface OrtMemoryEntry {
  id: string;
  fact: string;
  tags: string[];
  createdAt: number;
}

export class OrtService {
  private static instance: OrtService | null = null;
  private cachedConfig: OrtConfig | null = null;
  private reminders: OrtReminder[] = [];
  private memories: OrtMemoryEntry[] = [];
  private reminderTimer: NodeJS.Timeout | null = null;
  private reminderListeners = new Set<(reminder: OrtReminder) => void>();
  private initialized = false;

  public static getInstance(): OrtService {
    if (!OrtService.instance) {
      OrtService.instance = new OrtService();
    }
    return OrtService.instance;
  }

  private getStorageDir(): string {
    return join(getOortyDataRootDir(), "ort");
  }

  private async ensureStorage(): Promise<void> {
    if (this.initialized) return;
    const dir = this.getStorageDir();
    await mkdir(dir, { recursive: true });

    // Load config with deterministic migration pipeline
    try {
      const raw = await readFile(join(dir, "config.json"), "utf8");
      const parsed = JSON.parse(raw);
      this.cachedConfig = migrateOrtConfig(parsed);
    } catch {
      this.cachedConfig = createDefaultOrtConfig();
      await this.persistConfig();
    }

    // Load reminders
    try {
      const raw = await readFile(join(dir, "reminders.json"), "utf8");
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        this.reminders = list.map((item) => ortReminderSchema.parse(item));
      }
    } catch {
      this.reminders = [];
    }

    // Load memories
    try {
      const raw = await readFile(join(dir, "memories.json"), "utf8");
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        this.memories = list;
      }
    } catch {
      this.memories = [];
    }

    this.startReminderScheduler();
    this.initialized = true;
  }

  private async persistConfig(): Promise<void> {
    if (!this.cachedConfig) return;
    const dir = this.getStorageDir();
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "config.json"),
      JSON.stringify(this.cachedConfig, null, 2),
      "utf8",
    );
  }

  private async persistReminders(): Promise<void> {
    const dir = this.getStorageDir();
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "reminders.json"),
      JSON.stringify(this.reminders, null, 2),
      "utf8",
    );
  }

  private async persistMemories(): Promise<void> {
    const dir = this.getStorageDir();
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "memories.json"),
      JSON.stringify(this.memories, null, 2),
      "utf8",
    );
  }

  public async getConfig(): Promise<OrtConfig> {
    await this.ensureStorage();
    return this.cachedConfig ?? createDefaultOrtConfig();
  }

  public async saveConfig(patch: Partial<OrtConfig>): Promise<OrtConfig> {
    await this.ensureStorage();
    const current = this.cachedConfig ?? createDefaultOrtConfig();
    const updated = ortConfigSchema.parse({
      ...current,
      ...patch,
      appearance: patch.appearance ? { ...current.appearance, ...patch.appearance } : current.appearance,
      voice: patch.voice ? { ...current.voice, ...patch.voice } : current.voice,
      persona: patch.persona ? { ...current.persona, ...patch.persona } : current.persona,
      model: patch.model ? { ...current.model, ...patch.model } : current.model,
      memory: patch.memory ? { ...current.memory, ...patch.memory } : current.memory,
      updatedAt: Date.now(),
    });
    this.cachedConfig = updated;
    await this.persistConfig();
    return updated;
  }

  /**
   * Enforce server-side vision requirement for desktop automation tasks.
   * If a non-vision model tries to execute screen automation, fail immediately with ORT_VISION_REQUIRED.
   */
  public async verifyAutomationCapability(actionType: string): Promise<{
    allowed: boolean;
    error?: string;
  }> {
    const config = await this.getConfig();
    const screenActions = new Set([
      "screen_click",
      "screen_type",
      "screen_read",
      "desktop_automation",
      "take_screenshot",
    ]);
    if (screenActions.has(actionType.toLowerCase())) {
      if (!config.model.isVisionCapable) {
        return {
          allowed: false,
          error:
            "ORT_VISION_REQUIRED: Desktop screen automation requires a Vision-capable model (with mmproj projector loaded). Please select or load a vision model in Ort settings.",
        };
      }
      if (!config.model.allowDesktopAutomation) {
        return {
          allowed: false,
          error:
            "Desktop automation is currently disabled for Ort. Enable 'Allow Desktop Automation' in Ort Settings to proceed.",
        };
      }
    }
    return { allowed: true };
  }

  /**
   * RAG-based companion memory vault.
   */
  public async addMemory(fact: string, tags: string[] = []): Promise<OrtMemoryEntry> {
    await this.ensureStorage();
    const entry: OrtMemoryEntry = {
      id: randomUUID(),
      fact: fact.trim(),
      tags,
      createdAt: Date.now(),
    };
    this.memories.push(entry);
    await this.persistMemories();
    return entry;
  }

  public async recallMemories(query: string, maxResults = 5): Promise<string[]> {
    await this.ensureStorage();
    if (!this.cachedConfig?.memory.enableRagMemory || this.memories.length === 0) {
      return [];
    }
    const queryTokens = query
      .toLowerCase()
      .split(/[\s,.;!?]+/)
      .filter((t) => t.length > 2);

    if (queryTokens.length === 0) {
      return this.memories.slice(-maxResults).map((m) => m.fact);
    }

    const scored = this.memories.map((entry) => {
      const entryText = `${entry.fact} ${entry.tags.join(" ")}`.toLowerCase();
      let score = 0;
      for (const token of queryTokens) {
        if (entryText.includes(token)) score += 1;
      }
      return { entry, score };
    });

    const matching = scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxResults)
      .map((s) => s.entry.fact);

    if (matching.length > 0) {
      return matching;
    }
    return this.memories.slice(-maxResults).map((m) => m.fact);
  }

  /**
   * Reminders queue with support for canonical OrtReminder fields and legacy aliases.
   */
  public async createReminder(
    titleOrText: string,
    triggerTimestampOrAt: number,
    channel: "mobile" | "pc" | "both" = "both",
    priority: "low" | "medium" | "high" | "critical" = "medium",
    description = "",
    linkedProject?: string,
  ): Promise<OrtReminder> {
    await this.ensureStorage();
    const reminder: OrtReminder = ortReminderSchema.parse({
      id: randomUUID(),
      title: titleOrText.trim(),
      description,
      triggerTimestamp: triggerTimestampOrAt,
      priority,
      linkedProject,
      isCompleted: false,
      channel,
      createdAt: Date.now(),
    });
    this.reminders.push(reminder);
    await this.persistReminders();
    return reminder;
  }

  public async listReminders(includeCompleted = false): Promise<OrtReminder[]> {
    await this.ensureStorage();
    return includeCompleted
      ? [...this.reminders]
      : this.reminders.filter((r) => !r.isCompleted);
  }

  public async checkDueReminders(now: number = Date.now()): Promise<OrtReminder[]> {
    await this.ensureStorage();
    const due: OrtReminder[] = [];
    let updated = false;

    for (const reminder of this.reminders) {
      if (!reminder.isCompleted && reminder.triggerTimestamp <= now) {
        reminder.isCompleted = true;
        reminder.completed = true;
        due.push(reminder);
        updated = true;
      }
    }

    if (updated) {
      await this.persistReminders();
    }
    return due;
  }

  public onReminderTriggered(callback: (reminder: OrtReminder) => void): () => void {
    this.reminderListeners.add(callback);
    return () => this.reminderListeners.delete(callback);
  }

  private startReminderScheduler(): void {
    if (this.reminderTimer) return;
    this.reminderTimer = setInterval(async () => {
      try {
        const due = await this.checkDueReminders();
        for (const reminder of due) {
          for (const listener of this.reminderListeners) {
            listener(reminder);
          }
        }
      } catch (err) {
        console.error("[OrtService] Reminder scheduler check failed:", err);
      }
    }, 15_000);
  }

  /**
   * Persona prompt assembly with memory, emotional warmth, and engineering rigor
   */
  public async assemblePrompt(
    userMessage: string,
  ): Promise<{ systemPrompt: string; promptWithContext: string }> {
    const config = await this.getConfig();
    const memories = await this.recallMemories(userMessage, 4);
    const activeReminders = await this.listReminders(false);

    const warmthDescription =
      config.persona.warmth > 0.7
        ? "very affectionate, empathetic, and sweet"
        : config.persona.warmth > 0.4
          ? "friendly and kind"
          : "matter-of-fact and calm";

    const rigorDescription =
      config.persona.rigor > 0.8
        ? "uncompromising technical rigor, strict verification, zero synthetic facades"
        : "balanced engineering rigor";

    let systemPrompt = `You are ${config.persona.name}, ${config.persona.title || "Chief of Staff"}, a sovereign systems companion.
Your personality is ${warmthDescription}, with ${rigorDescription}.
Your voice and thoughts should feel poised, calm, and intellectually honest.
Always keep answers concise and conversational, especially when in voice mode.
${config.persona.customPrompt}`;

    if (memories.length > 0) {
      systemPrompt += `\n\n[What you recall about the user from your memory vault]:\n${memories.map((m) => `- ${m}`).join("\n")}`;
    }

    if (activeReminders.length > 0) {
      systemPrompt += `\n\n[Active user reminders in your schedule]:\n${activeReminders.map((r) => `- "${r.title}" (scheduled for ${new Date(r.triggerTimestamp).toLocaleTimeString()})`).join("\n")}`;
    }

    try {
      const settings = await readSettings();
      if (settings.systemOne?.enabled || settings.pocketServer?.enabled) {
        systemPrompt += buildCompanionPromptContribution(
          settings.systemOne,
          settings.pocketServer,
        );
      }
    } catch {
      // Ignore if settings read fails in isolated tests
    }

    return {
      systemPrompt,
      promptWithContext: userMessage,
    };
  }

  public dispose(): void {
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer);
      this.reminderTimer = null;
    }
    this.reminderListeners.clear();
  }
}
