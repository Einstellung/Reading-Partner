# 纯 UI 视觉系统升级说明（UI-Only Isolation）

本分支（`feat/ui-visual-only`）在严格零领域改动的隔离边界下完成设计系统与视觉升级，所有变更限于 `src/styles.css`、`src/ui/**`、`src/i18n/messages/**`（仅新增 key）、`tests/ui/**` 与 `docs/ui/**`。

## 三态主题与零入口改动兼容

- **存储与 DOM 属性**：沿用 `localStorage["paper-tint"]`（`"0"` / `"1"` / `"dark"`）与 `<html>` 上的 `data-tint` 属性（默认移除、`data-tint="paper"`、`data-tint="dark"`）。
- **启动无闪屏**：`initPaperTint(window)` 保留原导出签名与返回值语义，并在内部调用 `initAppTheme(window)` 同步将 `"paper"` 或 `"dark"` 写上 `<html>`，从而 `src/main.tsx` 与 `src/smoke/flow-reader.tsx` 保持零改动。
- **CSS 选择器兼容**：`src/styles.css` 保留 `[data-tint="paper"]`，暗色色板使用等价的 `[data-tint='dark']`（搭配 `[data-reader-paper="white|paper|green"]` 浅纸工具栏重置与暗色 `.hljs` 覆盖），既完全匹配 `<html data-tint="dark">`，又使既有的 `paper-tint-contract.test.ts` 保持零改动并通过。

## Token、原语与组件清债

- **Token**：补全 `--status-{success,warning,info,danger}{,-bg,-border}`、三层暖阴影 `--shadow-{raised,raised-hover,overlay}`、`--duration-{fast,base,slow}`、`--text-{meta,ui,body}` 与 `@utility prose-cjk`。
- **原语与图标**：新增 `surface.tsx`、`toggle-group.tsx`、`empty-state.tsx`、`skeleton.tsx`，扩展 `badge.tsx` 状态变体与 `button.tsx` 尺寸，统一 `dialog`/`popover`/`dropdown-menu`/`select`/`alert-dialog`/`slider`/`tabs`/`toast` 阴影 token，并在 `icons.tsx` 归一化描边粗细（`ICON_STROKE_16/20/24`）。
- **视觉打磨**：清理 `src/ui/` 内硬编码灰阶、裸阴影与状态十六进制色；完善 `MarkdownRenderer.tsx` / `proseCss.ts` 中西文排版与表格/引用样式、`CoverBand.tsx` 书脊光影与四色占位、`Vestibule.tsx` 续读卡与骨架占位、`AppSidebar.tsx` 苔绿指示条与伙伴状态点。
- **门禁守护**：`tests/ui/components/design-system-ratchet.test.ts` 锁定禁用 `dark:`、三主题 WCAG 对比度、暗色 token 完整性与硬编码债务上限。
