/**
 * core/cognition/material.ts —— **认知层当「解释模板」的那一段材料**（H94·cw2）
 *
 * ## 出处（口径不在本件）
 * - `team/spec-cognition.md` §1–§3：认知层与记忆层是**两个集合、中间有交集**；交集条目只存引用
 *   （`CognitionSelection { id, memoryId, role }`，**没有** `text`／`detail`），内容一律经记忆只读视图现取；
 *   「记忆管生死，认知管选用」⇒ 本件**只读**记忆（`MemoryReadView.get／ids`，签名上没有写入口）。
 * - `team/spec-cognition.md` §3「当前引用」（`current`：槽位 → `CognitionSelection.id`）＝本段的**唯一取材口**；
 *   本件**不读**独有部分（`statements`）——那是「规矩／模板／立场」，不是这一轮取用的交集材料（PLAN §5 T3）。
 * - 「当解释模板」＝把当前引用作为**材料**递进提示词，**不给结论**：产出一律是
 *   「条目原文 ＋ 角色（概念点／细节）」这种事实行，没有任何指令行、判断行。
 *
 * ## 三条纪律（判据见 `app/_tmp/h94cw2/cw2-check.mjs`）
 * 1. **只递材料不递结论**：每行要么是段头，要么是 `- [槽位／角色] 原文` 的事实行；
 *    本件不写「所以你应该…」「建议…」这类行（措辞＝**团队构造**，文档未载）。
 * 2. **空集 ⇒ `null`**：没有任何当前引用／槽位清单为空 ⇒ 本轮**没有这段材料**，
 *    **不写「（无认知）」占位**（与涌现那格的「（本轮无涌现）」不同——那是既有口径，不照搬到新键）。
 * 3. **缺注入即抛**：`CognitionState` 形状不对、视图缺 `get`／`ids`、槽位清单非法、声明的槽位没有当前引用、
 *    现取到的原文是空串 ⇒ 一律抛并**点名**，不静默跳过、不拿空串顶。
 *
 * ## 不做什么
 * - **不写记忆**：本件收的是 `MemoryReadView`；视图上若还带 `store`／`update`／`delete` 之类写入口 ⇒ 抛
 *   （`spec-cognition.md:44`「签名级事实」——认知侧只暴露 `MemoryReadView { get(id), ids() }`）。
 * - **不写认知状态**：`selectCurrent`／`writeCognitionUnique` 不在这里调用；状态由调用方持有（本层纯读）。
 * - **不含任何数值**：本件没有阈值、没有条数上限（文档未载 ⇒ 不自定）。
 */
import { type CognitionState } from './index.js';
import type { MemoryReadView } from '../../types/cognition.js';
/** 段头（渲染形态，**团队构造**）：材料自带段头，调用方只搬字面（同涌现材料「不加子块头」的做法）。 */
export declare const COGNITION_SEGMENT_TITLE = "\u3010\u8BA4\u77E5\u3011";
/** 一段认知材料（材料正文＋它取用了哪些槽位／哪些记忆条目）。 */
export interface CognitionMaterial {
    /** 进提示词的那段正文（段头 ＋ 事实行；**原文照搬**，不改写、不模糊化）。 */
    readonly text: string;
    /** 本轮取用的槽位（顺序＝入参顺序；缺省时＝`current` 的键序）。 */
    readonly slots: readonly string[];
    /** 本轮读穿的记忆 id（去重后保序；供核验「只读、没写」用）。 */
    readonly memoryIds: readonly string[];
}
/** 入参：`state`＋只读视图；`slots` 缺省＝`state.current` 的键（**派生，不发明**）。 */
export interface CognitionMaterialDeps {
    readonly state: CognitionState;
    readonly view: MemoryReadView;
    readonly slots?: readonly string[];
}
/**
 * 组一段**认知材料**（只读记忆、只给材料）。
 *
 * - 槽位缺省＝`readCognition(state).current` 的键（派生，不自选槽位）；
 * - 每个槽位经既有 `resolveCurrent` **读穿**记忆取字（认知侧不留副本）；
 * - **空集**（没有任何当前引用）⇒ 返回 `null`；
 * - 声明的槽位在 `current` 里查无此项、原文是空串、角色值不认识 ⇒ 抛并点名（缺注入即抛）。
 */
export declare function buildCognitionMaterial(deps: CognitionMaterialDeps): CognitionMaterial | null;
