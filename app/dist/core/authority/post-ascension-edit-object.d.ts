/**
 * core/authority/post-ascension-edit-object.ts —— **飞升后「改」＝改遗物，不是改她**（「未见211·安全/边界（第九组）」②）
 *
 * 依据（原样句，行号实测 `理论总纲.md`）：
 * - L507「**放在档案里**(它只读、只有管理员可改)。」
 * - L508「所以:**改安全规则 = 改档案 = 管理员的动作,不是运行时的动作。**」
 * - L513「> ⚠️ **但"只有管理员可改"这句话在飞升之后变了味**:」
 * - L514「> **那时候她不在运行了,所以"改"已经不是在改她,是在改一份遗物。**」
 * 口径：**只落结构**（对象两态／按飞升状态分叉／判定无第三态）——**不新取值**、不写盘、不新增写入口。
 * ⚠️ 与 `boundary.ts` 的 `BOUNDARY_MATRIX` **不是同一件事**（**我方推演**）：那件判「谁能写哪一侧」，
 *    本件判「在飞升之后，**被改的对象是什么**」——一个判主体，一个判对象。
 */
import type { AscensionState } from '../../types/security.js';
/** L507／L508／L513／L514 逐字片段（拆成可机检片段，不连写、不释义）。 */
export declare const RULE_TABLE_LOCATION = "\u5B83\u53EA\u8BFB\u3001\u53EA\u6709\u7BA1\u7406\u5458\u53EF\u6539";
export declare const RULE_CHANGE_IS_ADMIN_ACTION = "\u4E0D\u662F\u8FD0\u884C\u65F6\u7684\u52A8\u4F5C";
export declare const ADMIN_ONLY_TASTES_DIFFERENT = "\u8FD9\u53E5\u8BDD\u5728\u98DE\u5347\u4E4B\u540E\u53D8\u4E86\u5473";
export declare const EDIT_IS_NOT_HER = "\u4E0D\u662F\u5728\u6539\u5979";
export declare const EDIT_IS_RELIC = "\u662F\u5728\u6539\u4E00\u4EFD\u9057\u7269";
/**
 * **对象表**：按飞升状态分叉（L514 一句给两侧）。
 * `state` 取值**对齐** `permissions.ts` 的 `TIER_STATE`（自检机读比对，不另立第三套字面量）。
 */
export declare const EDIT_OBJECT_ROWS: readonly [{
    readonly state: "未飞升";
    readonly object: "她";
    readonly sourceLine: 514;
}, {
    readonly state: "已飞升(堕落)";
    readonly object: "遗物";
    readonly sourceLine: 514;
}];
/** **恒空**：L514 没有给出第三种对象——填一条＝自造一个「改」的对象。 */
export declare const OTHER_EDIT_OBJECTS: readonly string[];
/** 判定三态；**类型里没有「改的还是她」这一态给已飞升者**。 */
export type EditObjectVerdict = '改她' | '改遗物' | '未载';
export interface EditObjectDecision {
    readonly verdict: EditObjectVerdict;
    readonly code: string;
    readonly note: string;
}
/**
 * 判「此刻的『改』改的是什么」。**按飞升状态分叉**；表外状态 ⇒ `未载`（不猜）。
 * `未载` **不等于**「改的还是她」——只有未飞升那一档才落在 L514 的「改她」。
 */
export declare function judgeEditObject(state: AscensionState): EditObjectDecision;
