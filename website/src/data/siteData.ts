export type RoutePath = '/' | '/privacy' | '/terms';

export interface NavItem {
  label: string;
  href: `#${string}`;
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Platforms', href: '#platforms' },
  { label: 'Models', href: '#models' },
  { label: 'Memory', href: '#memory' },
  { label: 'Sync', href: '#sync' },
  { label: 'Changelog', href: '#changelog' },
  { label: 'FAQ', href: '#faq' },
];

export const LINKS = {
  githubRepo: 'https://github.com/Sednium-Technologies/OORTY',
  releasesLatest: 'https://github.com/Sednium-Technologies/OORTY/releases/latest',
  releasesAll: 'https://github.com/Sednium-Technologies/OORTY/releases',
  license: 'https://github.com/Sednium-Technologies/OORTY/blob/main/pc/LICENSE',
  issues: 'https://github.com/Sednium-Technologies/OORTY/issues',
  desktopSource: 'https://github.com/Sednium-Technologies/OORTY/tree/main/pc/apps/oorty-desktop-tauri',
  androidSource: 'https://github.com/Sednium-Technologies/OORTY/tree/main/mobile',
  sednium: 'https://sednium.com',
  donate: 'https://www.sednium.com/donate',
  aif: 'https://ai.sednium.com',
  kryptonide: 'https://kryptonide.sednium.com',
  onyxchat: 'https://onyxchat.sednium.com',
  rosette: 'https://rosette.sednium.com',
  nyx26: 'https://huggingface.co/Bhoidy/nyx-26',
  nyx36m: 'https://huggingface.co/Bhoidy/nyx-36m',
  supportEmail: 'mailto:support@sednium.com',
  securityEmail: 'mailto:support@sednium.com?subject=Security%20report',
};

export interface PlatformSpec {
  id: 'desktop' | 'android';
  tabLabel: string;
  tabDetail: string;
  version: string;
  platformTag: string;
  title: string;
  summary: string;
  capabilities: { heading: string; detail: string }[];
  targetsTitle: string;
  targets: string[];
  highlightsTitle: string;
  highlights: string[];
  downloadLabel: string;
  downloadUrl: string;
  sourceLabel: string;
  sourceUrl: string;
}

export const PLATFORMS: PlatformSpec[] = [
  {
    id: 'desktop',
    tabLabel: 'Desktop',
    tabDetail: '(Windows, macOS, Linux)',
    version: 'v3.5.0',
    platformTag: 'Windows · macOS · Linux',
    title: 'Run AI privately on your computer.',
    summary:
      'Chat with offline models, generate images, work with coding assistants, and keep all of your conversations saved as files on your own drive.',
    capabilities: [
      {
        heading: 'Fast offline chat and writing.',
        detail:
          'Download compact models once and run them directly on your computer with no account or internet connection required.',
      },
      {
        heading: 'Uses models you already have.',
        detail:
          'Automatically detects local models from Ollama or LM Studio, or lets you connect your own API keys when you want cloud models.',
      },
      {
        heading: 'Built for everyday coding.',
        detail:
          'Work alongside terminal coding assistants and review changes clearly in one workspace.',
      },
    ],
    targetsTitle: 'Available Installers',
    targets: [
      'Windows (.exe, .msi)',
      'macOS (.dmg)',
      'Linux (.AppImage, .deb, .rpm)',
    ],
    highlightsTitle: 'Included on Desktop',
    highlights: [
      'Offline text and image models',
      'Plain Markdown chat files',
      'AIF 4.5 long-term memory',
      'QR Wi-Fi sync with Android',
      'Automatic GitHub updates',
    ],
    downloadLabel: 'Download Desktop App',
    downloadUrl: LINKS.releasesLatest,
    sourceLabel: 'View Desktop source',
    sourceUrl: LINKS.desktopSource,
  },
  {
    id: 'android',
    tabLabel: 'Android',
    tabDetail: '(ARM64 APK)',
    version: 'v3.5.0',
    platformTag: 'ARM64 APK',
    title: 'Take your offline AI workspace anywhere.',
    summary:
      'Run text and image models right on your phone or tablet. Chat without mobile data, talk hands-free with voice mode, and sync chats with your computer over Wi-Fi.',
    capabilities: [
      {
        heading: 'Offline text and image models.',
        detail:
          'Run MiniCPM 5 1B, LFM 3, and Nyx Image directly on your phone for private chat, writing, and pixel art generation.',
      },
      {
        heading: 'Voice input and memory checks.',
        detail:
          'Speak your prompts with built-in voice mode and see available device RAM before downloading or opening a model.',
      },
      {
        heading: 'Safe local key storage.',
        detail:
          'If you choose to add external API keys, they stay encrypted inside your phone using Android security.',
      },
    ],
    targetsTitle: 'Supported Devices',
    targets: [
      'Android 8.0 or newer',
      'ARM64 phones & tablets',
      'Signed Release APK',
    ],
    highlightsTitle: 'Included on Android',
    highlights: [
      'Offline chat and image generation',
      'Built-in model downloads',
      'Voice input & live voice mode',
      'QR Wi-Fi sync with Desktop',
      'Automatic GitHub updates',
    ],
    downloadLabel: 'Download Android APK',
    downloadUrl: LINKS.releasesLatest,
    sourceLabel: 'View Android source',
    sourceUrl: LINKS.androidSource,
  },
];

export interface LocalModelSpec {
  badge: string;
  footprint: string;
  name: string;
  formats: string;
  summary: string;
  links?: { label: string; url: string }[];
  featured?: boolean;
}

export const LOCAL_MODELS: LocalModelSpec[] = [
  {
    badge: 'Compact Text',
    footprint: '~650 MB · 4 GB+ RAM',
    name: 'MiniCPM 5 1B',
    formats: 'Phones & Laptops',
    summary: 'Fast, compact text model for offline chat on phones and laptops.',
  },
  {
    badge: 'Everyday Text',
    footprint: '1.1–1.5 GB · 6 GB+ RAM',
    name: 'LFM 3 (1.7B / 2B)',
    formats: 'Desktop & Android',
    summary: 'Lightweight language model for everyday writing, Q&A, and coding.',
    featured: true,
  },
  {
    badge: 'On-Device Images',
    footprint: '90–140 MB',
    name: 'Nyx Image',
    formats: 'Desktop & Android',
    summary:
      "Sednium's own on-device image generation models for creating pixel art and sprites completely offline.",
    links: [
      { label: 'Nyx-26', url: LINKS.nyx26 },
      { label: 'Nyx-36M', url: LINKS.nyx36m },
    ],
  },
];

export interface ChangelogEntry {
  version: string;
  target: string;
  platformChip: string;
  title: string;
  releaseUrl: string;
  linkLabel: string;
  isLatest?: boolean;
  items: { kind: 'Added' | 'Changed'; text: string }[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: 'v3.5.0',
    target: 'Desktop',
    platformChip: 'Windows · macOS · Linux',
    title: 'Faster desktop app and automatic updates',
    releaseUrl: LINKS.releasesLatest,
    linkLabel: 'Latest Release',
    isLatest: true,
    items: [
      {
        kind: 'Added',
        text: 'Rebuilt desktop app with faster startup, lighter memory use, and smoother responsiveness.',
      },
      {
        kind: 'Added',
        text: 'Automatic updates that check GitHub Releases and verify each file before installing.',
      },
      {
        kind: 'Added',
        text: 'AIF 4.5 long-term memory, Nyx Image generation, and terminal coding assistant support.',
      },
      {
        kind: 'Changed',
        text: 'Cleaner desktop interface with automatic detection for local Ollama and LM Studio models.',
      },
    ],
  },
  {
    version: 'v3.5.0',
    target: 'Android',
    platformChip: 'ARM64 APK',
    title: 'New offline models, Nyx Image, and safer updates',
    releaseUrl: LINKS.releasesLatest,
    linkLabel: 'Release APK',
    isLatest: true,
    items: [
      {
        kind: 'Added',
        text: 'Offline support for MiniCPM 5 1B, LFM 3 (1.7B / 2B), and Sednium Nyx Image (Nyx-26 / Nyx-36M).',
      },
      {
        kind: 'Added',
        text: 'Built-in app updater that checks GitHub Releases and verifies each download before installing.',
      },
      {
        kind: 'Changed',
        text: 'Clearer device memory status bar, helpful starter prompts, and simpler model switching.',
      },
    ],
  },
  {
    version: 'v3.14.0',
    target: 'Desktop & Android',
    platformChip: 'Wi-Fi Sync',
    title: 'Direct Wi-Fi sync between computer and phone',
    releaseUrl: `${LINKS.releasesAll}/tag/v3.14.0`,
    linkLabel: 'Release Notes',
    items: [
      {
        kind: 'Added',
        text: 'Scan a QR code to sync your chats directly between your computer and phone over local Wi-Fi.',
      },
      {
        kind: 'Added',
        text: 'Plain Markdown chat storage so you can open or back up your history in any text editor.',
      },
    ],
  },
];

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'platforms',
    question: 'What devices does Oorty run on?',
    answer:
      'Oorty runs on Windows, macOS, and Linux computers, as well as Android phones and tablets running Android 8.0 or newer (ARM64).',
  },
  {
    id: 'models',
    question: 'Which AI models can I run offline?',
    answer:
      'Oorty supports MiniCPM 5 1B and LFM 3 (1.7B and 2B) for offline chat, writing, and coding, plus Sednium Nyx Image (Nyx-26 and Nyx-36M) for on-device image generation. On desktop, Oorty also finds models you already have in Ollama or LM Studio.',
  },
  {
    id: 'aif',
    question: 'How does Oorty save my chats and memory?',
    answer:
      'Every conversation is saved on your own device as a plain Markdown file inside Documents/Oorty/chats/. Oorty also supports AIF 4.5 (ai.sednium.com) to store long-term memory locally so your assistant can remember helpful context across sessions.',
  },
  {
    id: 'sync',
    question: 'How does Wi-Fi sync work between desktop and Android?',
    answer:
      'Open Oorty on your computer to show a temporary QR code, then scan it with the Android app on the same Wi-Fi network. Your chats sync directly between your devices with no cloud servers involved.',
  },
  {
    id: 'updates',
    question: 'How do updates work?',
    answer:
      'Desktop and Android check GitHub Releases for new versions and verify each update file before installing it.',
  },
  {
    id: 'offline',
    question: 'Do I need an account or an internet connection?',
    answer:
      'No account is needed. Once you download a model, chatting, memory, and Wi-Fi sync all work offline. Internet is only used when downloading new models, checking for updates, or using optional cloud API keys you enter yourself.',
  },
  {
    id: 'support',
    question: 'Where can I report bugs or ask for help?',
    answer:
      'Open an issue on GitHub (github.com/Sednium-Technologies/OORTY/issues) or email support@sednium.com. For security reports, include "Security" in the email subject.',
  },
];

export const FOOTER_PROJECTS = [
  { label: 'Kryptonide', url: LINKS.kryptonide },
  { label: 'OnyxChat', url: LINKS.onyxchat },
  { label: 'Rosette Gateway', url: LINKS.rosette },
  { label: 'AIF 4.5', url: LINKS.aif },
  { label: 'Sednium', url: LINKS.sednium },
  { label: 'Oorty GitHub', url: LINKS.githubRepo },
];
