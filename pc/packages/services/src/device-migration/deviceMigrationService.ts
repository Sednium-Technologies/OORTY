import { createServiceDescriptor } from "../descriptors.js";
import { ServiceChannels } from "@oorty/shared";
import {
  hashOortyDeviceMigrationJson,
  oortyDeviceMigrationConsentSchema,
  oortyDeviceMigrationManifestSchema,
  oortyPortableChatProjectionSchema,
  oortyPortableProviderProjectionSchema,
  oortyPortableSettingsProjectionSchema,
  type OortyDeviceMigrationConflictRecord,
  type OortyDeviceMigrationConsent,
  type OortyDeviceMigrationManifest,
  type OortyPortableChatProjection,
  type OortyPortableProviderProjection,
  type OortyPortableSecretSection,
  type OortyPortableSettingsProjection,
} from "@oorty/shared";
import {
  createPortableChatFromPcConversation,
  projectPcSettings,
  toPcImportedHistory,
} from "./portableMigration.js";

export interface DeviceMigrationWorkspaceTarget {
  workspacePath: string;
  workspaceIdentity?: string;
}

export interface DeviceMigrationSessionService {
  listSessions(params: DeviceMigrationWorkspaceTarget): Promise<unknown[]>;
  readSession(params: DeviceMigrationWorkspaceTarget & { sessionId: string }): Promise<unknown>;
  createSession(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    importedHistory: ReturnType<typeof toPcImportedHistory>;
  }): Promise<unknown>;
}

export interface DeviceMigrationSettingService {
  get(): Promise<unknown>;
  update(patch: Record<string, unknown>): Promise<void>;
}

export interface DeviceMigrationProviderSettingsService {
  getView(): Promise<unknown>;
  persistApiKey?: (providerId: string, apiKey: string) => Promise<void>;
}

export interface DeviceMigrationCredentialService {
  load(key: string): Promise<string | null>;
  save(key: string, value: string): Promise<void>;
}

export interface DeviceMigrationServiceDependencies {
  sourceDeviceId: string;
  sessionService: DeviceMigrationSessionService;
  settingService: DeviceMigrationSettingService;
  providerSettingsService: DeviceMigrationProviderSettingsService;
  credentialService: DeviceMigrationCredentialService;
}

export interface DeviceMigrationExportOptions {
  transferId: string;
  direction: "pc-to-android" | "android-to-pc";
  source: { deviceId: string; appVersion: string };
  target: { deviceId: string; appVersion: string };
  workspace?: DeviceMigrationWorkspaceTarget;
  includeApiKeys?: boolean;
  apiKeyProviderIds?: string[];
}

export interface DeviceMigrationSections {
  chats: OortyPortableChatProjection[];
  settings: OortyPortableSettingsProjection;
  providers: OortyPortableProviderProjection[];
  secretsApiKeys?: OortyPortableSecretSection;
}

export interface DeviceMigrationExportResult {
  manifest: OortyDeviceMigrationManifest;
  manifestHash: string;
  sections: DeviceMigrationSections;
}

export interface DeviceMigrationImportOptions {
  manifest: OortyDeviceMigrationManifest;
  consent: OortyDeviceMigrationConsent;
  sections: DeviceMigrationSections;
  workspace?: DeviceMigrationWorkspaceTarget;
}

export interface DeviceMigrationImportResult {
  alreadyApplied: boolean;
  appliedSectionIds: string[];
  conflicts: OortyDeviceMigrationConflictRecord[];
}

export interface DeviceMigrationService {
  exportSections(options: DeviceMigrationExportOptions): Promise<DeviceMigrationExportResult>;
  importSections(options: DeviceMigrationImportOptions): Promise<DeviceMigrationImportResult>;
}

export const IDeviceMigrationService = createServiceDescriptor<DeviceMigrationService>(
  ServiceChannels.DeviceMigration,
);

const defaultWorkspace: DeviceMigrationWorkspaceTarget = { workspacePath: "." };

import {
  createExclusions,
  isRecord,
  projectProviderView,
  readMessages,
  readSessionInfo,
  readString,
  sectionDescriptor,
  verifySection,
} from "./deviceMigrationAdapters.js";

export function createDeviceMigrationService(
  dependencies: DeviceMigrationServiceDependencies,
): DeviceMigrationService {
  const appliedTransfers = new Set<string>();

  return {
    async exportSections(options) {
      if (options.source.deviceId !== dependencies.sourceDeviceId) {
        throw new Error("migration source identity does not match this PC");
      }
      const workspace = options.workspace ?? defaultWorkspace;
      const sessionSnapshots = await Promise.all(
        (await dependencies.sessionService.listSessions(workspace)).map((session) => {
          const info = readSessionInfo(session);
          return dependencies.sessionService.readSession({ ...workspace, sessionId: info.id });
        }),
      );
      const chats = await Promise.all(
        sessionSnapshots.map((snapshot) => {
          const info = readSessionInfo(snapshot);
          return createPortableChatFromPcConversation({
            sourceDeviceId: options.source.deviceId,
            session: info,
            messages: readMessages(snapshot),
          });
        }),
      );
      const settings = projectPcSettings(await dependencies.settingService.get());
      const providerView = await dependencies.providerSettingsService.getView();
      const providers = projectProviderView(providerView);
      const selectedProviders = options.apiKeyProviderIds
        ? new Set(options.apiKeyProviderIds)
        : new Set(providers.map((provider) => provider.providerId));
      const secretsApiKeys: Record<string, string> = {};
      if (options.includeApiKeys) {
        for (const provider of providers) {
          if (!selectedProviders.has(provider.providerId)) continue;
          const viewProvider =
            isRecord(providerView) && Array.isArray(providerView.providers)
              ? providerView.providers.find(
                  (candidate) =>
                    isRecord(candidate) && candidate.providerId === provider.providerId,
                )
              : undefined;
          const access =
            isRecord(viewProvider) && isRecord(viewProvider.effectiveConfig)
              ? viewProvider.effectiveConfig.access
              : undefined;
          const inlineKey =
            isRecord(access) && access.type === "api-key" ? readString(access, "apiKey") : null;
          const value =
            (await dependencies.credentialService.load(
              `provider-api-key:${provider.providerId}`,
            )) ?? inlineKey;
          if (value) secretsApiKeys[provider.providerId] = value;
        }
      }
      const secretSection: OortyPortableSecretSection | undefined =
        Object.keys(secretsApiKeys).length > 0 ? { apiKeys: secretsApiKeys } : undefined;
      const sections: DeviceMigrationSections = {
        chats: chats.map((chat) => oortyPortableChatProjectionSchema.parse(chat)),
        settings: oortyPortableSettingsProjectionSchema.parse(settings),
        providers: providers.map((provider) =>
          oortyPortableProviderProjectionSchema.parse(provider),
        ),
        ...(secretSection ? { secretsApiKeys: secretSection } : {}),
      };
      const descriptors = [
        await sectionDescriptor("settings.nonSecret", sections.settings, 1),
        await sectionDescriptor(
          "providers.nonSecret",
          sections.providers,
          sections.providers.length,
        ),
        await sectionDescriptor("chats", sections.chats, sections.chats.length),
        ...(sections.secretsApiKeys
          ? [
              await sectionDescriptor(
                "secrets.apiKeys",
                sections.secretsApiKeys,
                Object.keys(sections.secretsApiKeys.apiKeys).length,
              ),
            ]
          : []),
      ];
      const manifest = oortyDeviceMigrationManifestSchema.parse({
        protocol: "oorty.device-migration",
        protocolVersion: 1,
        transferId: options.transferId,
        direction: options.direction,
        source: options.source,
        target: options.target,
        createdAt: new Date().toISOString(),
        sections: descriptors,
        exclusions: createExclusions(),
        conflictPolicy: {
          chats: "stable-id-merge",
          settings: "field-level-merge",
          secrets: "destination-wins",
        },
      });
      return { manifest, manifestHash: await hashOortyDeviceMigrationJson(manifest), sections };
    },

    async importSections(options) {
      const manifest = oortyDeviceMigrationManifestSchema.parse(options.manifest);
      const consent = oortyDeviceMigrationConsentSchema.parse(options.consent);
      const manifestHash = await hashOortyDeviceMigrationJson(manifest);
      if (manifestHash !== consent.manifestSha256) {
        throw new Error("migration consent does not match manifest");
      }
      if (consent.transferId !== manifest.transferId) {
        throw new Error("migration consent transfer does not match manifest");
      }
      if (
        consent.sourceDeviceId !== manifest.source.deviceId ||
        consent.targetDeviceId !== manifest.target.deviceId
      ) {
        throw new Error("migration consent endpoint does not match manifest");
      }
      if (Date.parse(consent.expiresAt) <= Date.now()) {
        throw new Error("migration consent has expired");
      }
      const manifestSectionIds = new Set(manifest.sections.map((section) => section.sectionId));
      if (consent.selectedSectionIds.some((sectionId) => !manifestSectionIds.has(sectionId))) {
        throw new Error("migration consent selects an unoffered section");
      }
      if (consent.apiKeys.status === "granted" && !options.sections.secretsApiKeys?.apiKeys) {
        throw new Error("migration consent grants unavailable API keys");
      }
      if (
        consent.apiKeys.status === "granted" &&
        consent.apiKeys.providerIds.some(
          (providerId) => !options.sections.secretsApiKeys?.apiKeys?.[providerId],
        )
      ) {
        throw new Error("migration consent names an unavailable API key");
      }
      if (appliedTransfers.has(consent.transferId)) {
        return { alreadyApplied: true, appliedSectionIds: [], conflicts: [] };
      }
      if (consent.selectedSectionIds.includes("chats")) {
        await verifySection(
          manifest,
          "chats",
          options.sections.chats,
          options.sections.chats.length,
        );
      }
      if (consent.selectedSectionIds.includes("settings.nonSecret")) {
        await verifySection(manifest, "settings.nonSecret", options.sections.settings, 1);
      }
      if (consent.selectedSectionIds.includes("providers.nonSecret")) {
        await verifySection(
          manifest,
          "providers.nonSecret",
          options.sections.providers,
          options.sections.providers.length,
        );
      }
      if (consent.apiKeys.status === "granted" && options.sections.secretsApiKeys) {
        await verifySection(
          manifest,
          "secrets.apiKeys",
          options.sections.secretsApiKeys,
          Object.keys(options.sections.secretsApiKeys.apiKeys).length,
        );
      }
      const workspace = options.workspace ?? defaultWorkspace;
      const appliedSectionIds: string[] = [];
      if (consent.selectedSectionIds.includes("chats")) {
        await verifySection(
          manifest,
          "chats",
          options.sections.chats,
          options.sections.chats.length,
        );
        for (const chat of options.sections.chats) {
          await dependencies.sessionService.createSession({
            ...workspace,
            importedHistory: toPcImportedHistory(oortyPortableChatProjectionSchema.parse(chat)),
          });
        }
        appliedSectionIds.push("chats");
      }
      if (consent.selectedSectionIds.includes("settings.nonSecret")) {
        await verifySection(manifest, "settings.nonSecret", options.sections.settings, 1);
        const settings = oortyPortableSettingsProjectionSchema.parse(options.sections.settings);
        const patch: Record<string, unknown> = {};
        if (settings.locale) patch.locale = settings.locale;
        if (settings.featureFlags?.showReasoning !== undefined)
          patch.messageStreamShowReasoning = settings.featureFlags.showReasoning;
        if (settings.featureFlags?.showTokenUsage !== undefined)
          patch.proactiveSuggestionsEnabled = settings.featureFlags.showTokenUsage;
        if (Object.keys(patch).length > 0) await dependencies.settingService.update(patch);
        appliedSectionIds.push("settings.nonSecret");
      }
      if (consent.selectedSectionIds.includes("providers.nonSecret")) {
        await verifySection(
          manifest,
          "providers.nonSecret",
          options.sections.providers,
          options.sections.providers.length,
        );
        appliedSectionIds.push("providers.nonSecret");
      }
      if (consent.apiKeys.status === "granted" && options.sections.secretsApiKeys) {
        await verifySection(
          manifest,
          "secrets.apiKeys",
          options.sections.secretsApiKeys,
          Object.keys(options.sections.secretsApiKeys.apiKeys).length,
        );
        for (const providerId of consent.apiKeys.providerIds) {
          const value = options.sections.secretsApiKeys.apiKeys[providerId];
          if (value) {
            if (dependencies.providerSettingsService.persistApiKey) {
              await dependencies.providerSettingsService.persistApiKey(providerId, value);
            } else {
              await dependencies.credentialService.save(`provider-api-key:${providerId}`, value);
            }
          }
        }
        appliedSectionIds.push("secrets.apiKeys");
      }
      appliedTransfers.add(consent.transferId);
      return { alreadyApplied: false, appliedSectionIds, conflicts: [] };
    },
  };
}
