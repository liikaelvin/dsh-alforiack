/**
 * core/persist/store.ts —— **唯一写入口**：带写者鉴权、靶向动作、原子落盘的条目库
 *
 * ## 所有者口径（2026-12-04，逐字）
 * 「整个软件，就像是 MC。所有存档都在用一份代码……模块内部不存东西，直接落到文件，需要的时候也是读文件。」
 * 「每一份数据都不是完全自由的：是条目和结构固定但是内容自由。」
 * 「写这个操作就可以通过请求的方式，鉴权之后直接追加／编辑／删除相应的内容。」
 * 「用代码让写文件的操作没有打架的可能。」
 *
 * ## 这一件做什么
 * 一份数据文件＝一个 **store**（结构固定、条目可寻址、内容自由）。所有写都走 `submit()`：
 *
 *   { writer, at, action, entryId?, entry? }  →  鉴权 → 校验 → 读文件 → 定位 → 改 → 原子写
 *
 * - **鉴权**：`writers` 白名单。角色主模型只能写它那一份，抄写／整理／期待各写各的；
 *   写者不在白名单 ⇒ 拒绝并点名（不静默、不降级）。
 * - **时间**：`at` 必填，且**只能由调用方从请求里带进来**（触发器的 `TriggerRequest.at`／入口请求）。
 *   本件不读钟、不补默认值——没有 `at` 的写一律拒绝。
 * - **靶向**：`entryId` 定位条目（`idOf` 声明怎么取 id）；`append`／`patch`／`delete` 三个动作，
 *   不提供"整文件覆盖"这个动作。
 * - **不打架**：全部同步执行（读→改→写在同一调用里完成，没有 await 缝隙）；
 *   落盘复用 `core/cache/atomic.ts:writeJsonAtomic`（`.tmp` → `rename` → 回读逐字校验）。
 *   同一 store 的写因此**串行且原子**，不存在两份写交叉覆盖。
 *
 * ## 不做什么
 * - 不发明字段：条目的合法形状由调用方给的 `validate` 决定（结构固定那一半在各自域里定）；
 * - 不做权限之上的"业务判断"（例如主模型改不了记忆，靠的是它根本不在 memory store 的白名单里）；
 * - 不读钟、不排队跨进程（运行态只有后端一个进程在写，见 `product/desktop/launch.mjs`）。
 */
/** 写者身份（鉴权的唯一依据）。 */
export declare const WRITER_IDS: readonly ["system", "user", "model:character", "agent:scribe", "agent:tidy", "agent:expectation"];
export type WriterId = (typeof WRITER_IDS)[number];
/** 三个靶向动作；**没有**整文件覆盖。 */
export declare const WRITE_ACTIONS: readonly ["append", "patch", "delete", "upsert"];
export type WriteAction = (typeof WRITE_ACTIONS)[number];
/** 一条写请求：代码侧拼好之后交进来（模型／用户只给字段、动作、内容）。 */
export interface WriteRequest {
    readonly writer: WriterId;
    /** 时刻（epoch 秒），**必须由调用方从请求／触发器带进来**；本件不读钟。 */
    readonly at: number;
    readonly action: WriteAction;
    /** 靶向哪些条目（`append` 不需要；`patch`／`delete` 必填）。 */
    readonly entryId?: string;
    /** `append` 的整条；`patch` 的补丁字段（浅合并）。 */
    readonly entry?: Readonly<Record<string, unknown>>;
}
/** 一份数据文件的登记。 */
export interface StoreSpec {
    /** 落点（相对运行目录）。 */
    readonly file: string;
    /** 文件形状标记（写进 `schema` 字段）。 */
    readonly schema: string;
    /** 谁能写这一份。 */
    readonly writers: readonly WriterId[];
    /** 条目 id 怎么取（靶向定位靠它；返回空串 ⇒ 该条不合格）。 */
    readonly idOf: (entry: Readonly<Record<string, unknown>>) => string;
    /** 结构校验：返回错误文本 ⇒ 拒绝；返回 `null` ⇒ 合格。 */
    readonly validate: (entry: Readonly<Record<string, unknown>>) => string | null;
    /** 条数上限（超出的从最旧删；不给 ⇒ 不截断）。 */
    readonly maxEntries?: number;
    /** 条目数组在文件里的键名（缺省 `entries`）。 */
    readonly key?: string;
    /**
     * `append` 是否必须带可寻址 id（缺省 `true`）。
     * 行式日志（聊天记录、行式剧本）本来就是「按时刻追加、不可寻址」的，设 `false`；
     * 目标库／认知这类要能被 `patch`／`delete` 靶向的，保持缺省 `true`。
     */
    readonly appendNeedsId?: boolean;
    /**
     * 缺键是否容错（缺省 `false`）：`true` ⇒ 文件里没有这个数组时当空表读，**下一次写会补齐**。
     * 只给「同一文件多个数组、老版本文件可能只有其中一个」那类 store 开（记忆库的 `entries`／`atoms`）。
     * 老档案里 `atoms` 键是后加的，文件缺它时不能把整轮打崩。
     */
    readonly missingOk?: boolean;
    /**
     * 文件形状（可选）：给 `entries` 和**写之前的整份文档**，返回要落盘的整份文档。
     * 缺省＝`{ schema, [key]: entries }`。用于那些顶层还有别的键的文件
     * （例如 `cognition-side.json` 的 `version`／`violations`）——额外键由调用方原样保住，不丢。
     */
    readonly shape?: (entries: readonly Record<string, unknown>[], before: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}
/** 一次写的读数（成功／拒绝都回这个，不抛业务拒绝）。 */
export interface WriteResult {
    readonly ok: boolean;
    readonly file: string;
    readonly action: WriteAction;
    readonly writer: WriterId;
    readonly at: number;
    /** 这次写完之后的条数（拒绝时是写之前的条数，读不到 ⇒ 0）。 */
    readonly total: number;
    /** 拒绝原因（`ok:true` ⇒ `null`）。 */
    readonly reason: string | null;
}
/**
 * **提交一条写请求**（唯一入口）。
 *
 * 顺序固定：鉴权 → 时间 → 读文件 → 按动作改 → 校验 → 原子写。
 * 任一步不过 ⇒ 返回 `ok:false` 与原因，**文件一个字节都不动**。
 */
export declare function submit(spec: StoreSpec, request: WriteRequest): WriteResult;
/**
 * **批量提交**（同一份文件、同一次读改写）：逐个应用，任一不过 ⇒ 整份放弃、文件不动。
 *
 * 用于「初始化一次写几十条」这类场景：逐条 `submit` 会把整份文件重写几十次。
 */
export declare function submitMany(spec: StoreSpec, requests: readonly WriteRequest[]): WriteResult;
/** 只读一条：按 id 取（工具「先读后写」的读那一半）。 */
export declare function readOne(spec: StoreSpec, entryId: string): Record<string, unknown> | null;
/** 只读全表（页面／工具读口）。 */
export declare function readAll(spec: StoreSpec): readonly Record<string, unknown>[];
/**
 * 单例文档（快照、稳定身份、建档草稿、死档案）：整份文件就是**一条**，id 固定。
 *
 * 与条目库同一套规矩：写者白名单、`at` 必填、结构校验、原子落盘；
 * 动作只有两个——`patch`（浅合并进现文档）与 `replace`（整份替换，**仅 system**，
 * 用于建档这类「框架准备」的写）。
 */
export interface DocumentSpec {
    readonly file: string;
    readonly schema: string;
    readonly writers: readonly WriterId[];
    /** 结构校验：返回错误文本 ⇒ 拒绝；`null` ⇒ 合格。 */
    readonly validate: (doc: Readonly<Record<string, unknown>>) => string | null;
    /**
     * 允许**整份替换**的写者（缺省只有 `system`＝框架准备）。
     *
     * 只给「这一份数据的主人一次算完全表」的域开：信念库（`agent:tidy`）、
     * 期待链（`agent:expectation`）、快照（`system`）。其余一律用 `patch`。
     */
    readonly replaceWriters?: readonly WriterId[];
    /**
     * 是否往文档里盖 `schema` 字段（缺省 `true`）。
     * 信念库/期待链/快照这些文件自带 `kind`/`version` 形状，盖一个 `schema` 会改字节 ⇒ 设 `false`。
     */
    readonly stampSchema?: boolean;
}
export interface DocumentWriteRequest {
    readonly writer: WriterId;
    readonly at: number;
    readonly action: 'patch' | 'replace';
    /** `replace` 的整份文档；`patch` 的补丁字段（浅合并）。 */
    readonly doc: Readonly<Record<string, unknown>>;
}
/** 提交一条单例文档写请求（唯一入口；同 `submit` 的鉴权／时间／原子写）。 */
export declare function writeDocument(spec: DocumentSpec, request: DocumentWriteRequest): WriteResult;
/** 只读一份单例文档（不存在 ⇒ `null`）。 */
export declare function readDocument(spec: {
    readonly file: string;
}): Record<string, unknown> | null;
