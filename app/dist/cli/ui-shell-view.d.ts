/**
 * cli/ui-shell-view.ts —— PC 端本地窗口壳的**窗口视图 HTML**（自 `cli/ui-shell.ts` 按职责分出；纯函数，无副作用）
 *
 * 拆分口径（`fix-lines`，400 行红线）：**页面拼装**从壳里搬出来成 `renderViewHtml(view)`；
 * 壳把实跑出来的读数（世界门、接线、必答项、插件清单…）当参数传进来。
 * 输出与拆分前**逐字节相同**：本文件只做字符串拼接，不读文件、不联网、不改任何状态。
 * ⚠️ 首行标签顺序即页面顺序；`check-ui-line.mjs` 的原样锚（`装了什么看得见（D2／U-07`、`本页**不放退出按钮**`…）
 * 仍落在 `cli/ui-shell.ts` 里（那里是**数据**），本文件只负责**渲染**。
 */
/** 必答项（V1–V8）的一行。 */
export interface RequiredItem {
    readonly id: string;
    readonly what: string;
    readonly reading: unknown;
}
/** 世界门的三条拒绝读数（形状＝`core/compile/world.js` 的 `WorldValidation` 判定的**子集**：只读 code/message）。 */
interface WorldRefusal {
    readonly code: string | null;
    readonly message: string | null;
}
/** 界面上四类（C3）的一行。 */
interface CategoryItem {
    readonly key: string;
    readonly name: string;
    readonly content: string;
    readonly landsOn: string;
}
/** 渲染窗口视图所需的**全部**读数（都由壳跑出来，本文件不自己取数）。 */
export interface ViewInput {
    readonly worldSection: string;
    readonly worldMissingBoth: WorldRefusal;
    readonly worldMissingNature: WorldRefusal;
    readonly worldMissingCiv: WorldRefusal;
    readonly worldComplete: {
        readonly ok: boolean;
    };
    readonly worldWriteStatus: number;
    readonly worldRefusedStatus: number;
    readonly worldMissingCivRefusedStatus: number;
    readonly worldNatureReadBack: string | undefined;
    readonly worldCivReadBack: string | undefined;
    readonly worldNatureAtConfirm: string | undefined;
    readonly compiledFingerprint: unknown;
    readonly requiredItems: readonly RequiredItem[];
    readonly restartAfterConfirmCode: string | null;
    readonly pluginsStatus: number;
    readonly installedList: readonly Record<string, unknown>[] | null;
    readonly categories: readonly CategoryItem[];
}
/** 页面主体（改写前 `ui-shell.ts` 里那段 `viewHtml` 数组拼接的**逐字迁移**）。 */
export declare function renderViewHtml(view: ViewInput): string;
export {};
