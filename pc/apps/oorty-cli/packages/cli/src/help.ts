import { getOortyCopy, type SupportedLocale, type UiLocale } from "@oorty/i18n";

export function formatCliHelp(
  version: string,
  locale?: UiLocale,
  detectedLocale?: SupportedLocale,
): string {
  return getOortyCopy(locale, detectedLocale).cli.help(version);
}
