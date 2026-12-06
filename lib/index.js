/**
 * dsh-remote-keymap — 宿主侧（占位）。
 *
 * 这个插件的全部工作在浏览器里（监听按键、改草稿、触发语音），宿主不需要状态，
 * 所以这里只导出一个空的 apply，满足 DSH 对 bundle 入口的要求。
 */
export function apply() {}
