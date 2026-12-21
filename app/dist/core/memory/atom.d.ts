/**
 * core/memory/atom.ts —— **小抄（短期）8 格 ＋ `tokens`**（B3；口径 `team/spec-memory.md` §2.1）
 * 8 格＝`id／when／who／where／what／feeling／shock／arousal`（`ATOM_KEYS`，逐字同序）；`tokens[]` 是 §2.1 用「＋」附在后面的第 9 项（`ATOM_TOKEN_KEY`），**不计入 8 格**。
 * **已砍**：`turn`（不用）、`consumed／consumedInto`（压缩后直接删小抄）⇒ 本件不产出、不再留可改格。
 * `id`＝`atom-<epoch>-<序号>`：`epoch`＝`when`（unix 秒，只取输入给的 `atEpochSeconds`／`epochSeconds`／数字 `when`）；序号＝`ctx.atoms` 里同一 `epoch` 已有条数（从 0 起）。
 *   时刻缺或非整数 ⇒ **id 造不出**（不拿轮号冒充、不造时刻、不取 `Date.now()`）⇒ `id=null`，如实暴露上游缺 `at`。
 * `who{speaker,kind}`（**F1 口径**）：`kind ∈ SPEAKER_KINDS`（user／world／agent／plugin／role），不在集合 ⇒ `null`（不猜）。
 *   映射表（`WHO_MAP`）：世界（`world.said`／休眠／复苏）⇒ `{speaker:'世界',kind:'world'}`；用户 ⇒ `{speaker:<用户名字>,kind:'user'}`；
 *   她自己（主动意识）⇒ `{speaker:'她',kind:'role'}`；插件／其他 agent ⇒ `{speaker:<名字>,kind:'plugin'|'agent'}`。
 *   **不许把代码标识符写进 `speaker`**（`SPEAKER_CODE_IDENTIFIERS`）：`user`／`agent`／`plugin`／`world`／`role`（含 `world.said` 这种事件名前缀）
 *   一律先按标识符解成 `kind`，再换成名字；名字取不到 ⇒ **抛错点名缺哪一维**（不拿标识符顶、不静默写标识符）。
 *   名字来源（团队构造）：`who.name`／`who.displayName` → 顶层同名键（`input.userName`／`input.user_name`／`input.agentName`／`input.pluginName`／`input.from`）
 *   → `input.archive.user_name`（＝`character.archive.user_name`）／`input.character.archive.user_name`。`world`／`role` 两位是定值、不查名字。
 * `where{weather,daypart}` 原样取输入（缺 ⇒ `null`，不推天气／时段）。
 * `what`＝`input.what`／`input.sentence`，≤尺子 `maxLength`（缺 ⇒ `WHAT_MAX_CHARS`），超长截断并以 `…` 收尾。
 * `feeling`＝`ctx.composed` 值最高的两维（同值按维名升序）；`shock`＝`shockOf`（**R4：以评价层为准，恒为 true／false**，见该函数）／`arousal`＝`recordArousal`（两者写回 `ctx`；arousal 缺 ⇒ `null`，不补 0）。
 * `tokens`＝**B1 `token-index.extractTokens`** 抽取（不另写一套），上限取尺子 `maxItems`（缺 ⇒ B1 `TOKEN_TOP`）；**不补足、不凑数**（空数组合法）。
 *   简报「3–8」的下界 3 在尺子（`minItems:0`）与 §2.1／§2.3 均无出处 ⇒ 不据它报错，只如实计数（报告未决项 #1）。
 * 校验走 **B2 `schema.ts` 的 `validateSlip`**：入口 `assertAtom`（抛）／`atomGaps`（同一次校验，返回原因不抛）。`atomOf` 不内联校验：
 *   `when` 缺时尺子必抛（内联会把合法轮变红）；`shock` 已由 `shockOf` 保住布尔（R4：评价层给结论，**任何情况都不再有「判不了」**）。
 * `input.*` 键名是**团队构造**；缺键一律 `null`，**不填默认值**。写入后**不可改**：原子就地冻结。
 */
import { type TurnContext } from '../turn-context.js';
import { type MemorySchema } from './schema.js';
/** 8 格（逐字、同序）。 */ export declare const ATOM_KEYS: readonly ["id", "when", "who", "where", "what", "feeling", "shock", "arousal"];
/** §2.1 附加格（不计入 8 格）。 */ export declare const ATOM_TOKEN_KEY = "tokens";
/** `id` 前缀（`atom-<epoch>-<序号>`）。 */ export declare const ATOM_ID_PREFIX = "atom";
/** `who.kind` 的五个取值（简报 F1：`world` 必须能记——世界消息不许记成 `user`）。 */
export declare const SPEAKER_KINDS: readonly ["user", "world", "agent", "plugin", "role"];
export type SpeakerKind = (typeof SPEAKER_KINDS)[number];
/** **代码标识符**：这些串**不许**原样进 `who.speaker`（F1 硬口径；`world.said` 这种带后缀的事件名同判）。 */
export declare const SPEAKER_CODE_IDENTIFIERS: readonly ["user", "world", "agent", "plugin", "role"];
/** 两位**定值**说话人（简报 F1 给定原值，不查名字）：世界／她自己。 */
export declare const FIXED_SPEAKER_NAMES: {
    readonly world: "世界";
    readonly role: "她";
};
/**
 * 用户**没填名字**时的中性称呼（名字可空：`docs/ui-redesign.md` §5.2「名字可以空」，
 * `archive-form.json` 的 `user_name` 已按 2026-12-03 口径改为选填）。
 *
 * 为什么是「你」：全产品对用户一律称「你」（界面、提示词、`state-user` 块都这么写）；
 * 这里是**中性称呼**，不是替他编一个名字——拿标识符 `user` 顶值仍然禁止。
 */
export declare const NAMELESS_USER_SPEAKER = "\u4F60";
/** 映射表（对外公布的一行一映射；与 `whoOf` 同源，报告直接引它）。 */
export declare const WHO_MAP: Readonly<{
    readonly world: "{ speaker: \"世界\", kind: \"world\" }";
    readonly user: "{ speaker: <用户名字>, kind: \"user\" }";
    readonly role: "{ speaker: \"她\", kind: \"role\" }";
    readonly plugin: "{ speaker: <名字或来源>, kind: \"plugin\" }";
    readonly agent: "{ speaker: <名字或来源>, kind: \"agent\" }";
}>;
/** 冲击判据线（**单一事实源＝`core/numeric/shock.ts`**；本处只再导出，不再另存一份数）。 */ export declare const SHOCK_THRESHOLDS: import("../numeric/shock.js").ShockThresholds;
/** `what` 兜底上限（尺子给了 `maxLength` 就用尺子的）。 */ export declare const WHAT_MAX_CHARS = 120;
export interface AtomWho {
    readonly speaker: string | null;
    readonly kind: SpeakerKind | null;
}
export interface AtomWhere {
    readonly weather: string | null;
    readonly daypart: string | null;
}
export interface Atom {
    readonly id: string | null;
    readonly when: number | null;
    readonly who: AtomWho;
    readonly where: AtomWhere;
    readonly what: string | null;
    readonly feeling: readonly string[];
    readonly shock: boolean;
    readonly arousal: number | null;
    readonly tokens: readonly string[];
}
/** 尺子（只读一次；缺文件／形状不符 ⇒ 抛，不兜底）。 */ export declare function schemaOf(): MemorySchema;
/** 对外入口：按同一张映射表解一条 `who`（自测／核验直接用，不另写一套对照表）。 */
export declare function mapWho(input: Readonly<Record<string, unknown>>): AtomWho;
/** 一回合 → 一张小抄（读 `ctx`；**冲击结论与唤醒顺手写回 `ctx`**；`ctx.addAtom(atomOf(ctx))` 由调用方决定收不收）。 */
export declare function atomOf(ctx: TurnContext, arousal?: number | null): Atom;
/** 按 B2 尺子校验一条小抄：不合即抛（缺字段／多余字段／越界，点名到格）。 */
export declare function assertAtom(atom: Atom, schema?: MemorySchema): Atom;
/** 同一次尺子校验但**不抛**：返回逐条原因（`[]`＝通过）。产品路径记 gap 用。 */
export declare function atomGaps(atom: Atom, schema?: MemorySchema): string[];
