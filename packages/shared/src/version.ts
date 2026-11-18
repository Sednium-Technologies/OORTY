// 由各 bundler 通过 define 注入，避免运行时 JSON import 的跨 bundler 兼容问题。
// 非构建环境（如 e2e 测试的 mocha）下 define 不存在，
// 用 typeof 检查 + fallback 避免 ReferenceError。
declare const __ZCODE_VERSION__: string;
declare const __ZCODE_COMMIT__: string;
declare const __ZCODE_BUILD_TIME__: string;
declare const __ZCODE_LOCAL_DEVELOPMENT_RUNTIME__: boolean;

export const ZCODE_VERSION: string =
  typeof __ZCODE_VERSION__ !== "undefined" ? __ZCODE_VERSION__ : "0.0.0-dev";
export const ZCODE_COMMIT: string =
  typeof __ZCODE_COMMIT__ !== "undefined" ? __ZCODE_COMMIT__ : "unknown";
export const ZCODE_BUILD_TIME: string =
  typeof __ZCODE_BUILD_TIME__ !== "undefined" ? __ZCODE_BUILD_TIME__ : "unknown";

/**
 * 是否本地开发运行时（编译期常量，由 bundler define 折叠）。
 *
 * Bug 原因：主进程/Host 此前用 `process.env.NODE_ENV !== "production"` 判定开发态，
 * 但打包产物不会注入 NODE_ENV（electron-builder 只在自己的构建进程里设置它），
 * 因此发布包里这个判断恒为 true——高频 debug 日志在生产环境持续落盘。
 * 修复依据：改成编译期折叠的常量，与 renderer 既有的
 * `__ZCODE_LOCAL_DEVELOPMENT_RUNTIME__` 口径一致，缺失 define 时按"开发态"保守放行，
 * 保证非构建环境（e2e 直接跑源码）行为不变。
 */
export const IS_LOCAL_DEVELOPMENT_RUNTIME: boolean =
  typeof __ZCODE_LOCAL_DEVELOPMENT_RUNTIME__ !== "undefined"
    ? __ZCODE_LOCAL_DEVELOPMENT_RUNTIME__
    : true;
