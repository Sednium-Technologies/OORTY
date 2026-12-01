import type { Locale } from "@oorty/shared";
import { DEFAULT_LOCALE } from "@oorty/shared";

const LOCALE_PREFERENCE_KEY = "oorty-locale-preference";

const APP_ERROR_MESSAGES: Record<Locale, Record<string, string>> = {
  "en-US": {
    "appError.title": "The app ran into a problem",
    "appError.description":
      "The page error was caught, so the app does not need to fall back to a blank screen. Try again first, and refresh the app if the issue keeps happening.",
    "appError.retry": "Try again",
    "appError.reload": "Reload app",
    "appError.hint": "Diagnostic details have been recorded to help investigation.",
    "appError.details": "View component stack",
    "appError.unknown": "Unknown error",
    "appError.sectionTitle": "This section ran into a problem",
    "appError.sectionDescription":
      "The error is isolated to this section, so the rest of the app can keep running. Try this section again first, and refresh the app if the issue keeps happening.",
    "appError.sectionRetry": "Try this section again",
    "appError.sectionHint": "Diagnostic details have been recorded to help investigation.",
  },
  "zh-CN": {
    "appError.title": "应用界面出了点问题",
    "appError.description":
      "刚才的页面错误已经被拦住了，所以不会直接白屏。你可以先重试；如果问题持续，再刷新应用恢复界面。",
    "appError.retry": "重试",
    "appError.reload": "刷新应用",
    "appError.hint": "错误详情已记录到诊断日志里，方便继续排查。",
    "appError.details": "查看组件堆栈",
    "appError.unknown": "未知错误",
    "appError.sectionTitle": "这块界面出了点问题",
    "appError.sectionDescription":
      "错误已经限制在当前区域，其它功能可以继续使用。你可以先重试这个区域；如果问题持续，再刷新应用。",
    "appError.sectionRetry": "重试此区域",
    "appError.sectionHint": "错误详情已记录到诊断日志里，方便继续排查。",
  },
};

function resolveBoundaryLocale(): Locale {
  if (typeof localStorage !== "undefined" && typeof localStorage.getItem === "function") {
    try {
      const storedPreference = localStorage.getItem(LOCALE_PREFERENCE_KEY);
      if (storedPreference === "zh-CN" || storedPreference === "en-US") {
        return storedPreference;
      }
    } catch {
      // 在 Node 测试环境里，可能出现“localStorage 对象存在但能力不完整/不可读”的场景。
      // 错误边界若不兜底会在 fallback 渲染期再次崩溃，这里吞掉存储层异常并继续回退。
    }
  }

  if (typeof navigator !== "undefined") {
    return navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
  }

  return DEFAULT_LOCALE;
}

export function formatBoundaryMessage(id: string): string {
  const locale = resolveBoundaryLocale();
  const messages = APP_ERROR_MESSAGES[locale] ?? APP_ERROR_MESSAGES[DEFAULT_LOCALE];
  return messages[id] ?? id;
}
