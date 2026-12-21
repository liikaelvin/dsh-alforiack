/**
 * core/memory/schema.ts —— **记忆的单一尺子**（现行数据结构：`app/data/memory-schema.json`）
 *
 * ## 尺子只留一套（X1 收口）
 * 出处：`team/spec-memory.md` §2（唯一尺子）／§2.1（小抄 9 格：8 格 ＋ `tokens[]`）／
 *   §2.2（回忆 12 格 ＋ 演化占位 7 项）／§2.3（词元取前 8）。
 * B2 遗留（B2 自陈的「两套尺子」）：本文件当时是**追加**落笔（「上部九字段表一字未改，末尾追加」）⇒
 *   同一文件里并存两套字段表，且**没写哪套权威**。
 * X1 处置：**旧九字段表整段删除**（它是资产 `记忆系统.md` L204–216 的登记表，不是现行数据结构），
 *   本文件只留 `app/data/memory-schema.json` 这一套；格数／界／枚举**全部从该 JSON 读**。
 * 防再追加：`loadMemorySchema()` 里跑 `assertFieldTablesExclusive()` —— 旧表一旦被追加回来
 *   （旧表行数 > 0）而现行尺子也在 ⇒ **抛错**。
 *
 * ## 数值纪律（R9）
 * 本文件**不写任何界**（min／max／maxLength／minItems／maxItems／pattern／enum 的取值）：一律从 JSON 读；
 * 文档未载的界在 JSON 里是 `null`／`gap`，校验器**见 null 就不查**（不补默认界）。
 * 三个格数 8／12／7 是 §2.1／§2.2 的**文档原数**，不是标定值。
 *
 * ## 旧表符号（只为编译兼容，零行、取行即抛）
 * `field-hosts.ts`／`field-contract.ts` 仍 import 旧表的两个符号，而这两件不在本单写域 ⇒
 * 此处保留**同名符号但零行**：任何按旧表做的判定都必须改读 `loadMemorySchema()`（已单列未决项）。
 */
/**
 * @deprecated 旧「记忆碎片」字段表已整段删除（X1）。此处只留**符号名**给 `field-hosts.ts`／
 * `field-contract.ts` 编译，**恒为零行**；按旧表做的判定一律须改读 `loadMemorySchema()`。
 */
export declare const MEMORY_FRAGMENT_FIELD_NAMES: readonly string[];
/**
 * @deprecated 旧表已删 ⇒ 没有行可取（取行即抛，不返回空行顶替）。
 * 现行字段名请走 `blockFieldNames(loadMemorySchema().blocks.<key>)`。
 */
export declare function fieldRowOf(field: string): never;
/** 旧表一被追加回来就要报的错（消息里点名处置口径，不写「无影响」之类断言）。 */
export declare function assertFieldTablesExclusive(legacyRowCount: number, rulerBlockCount: number): void;
/** 尺子文件（与仓内既有 `app/data/*.json` 读法一致：相对仓根）。 */
export declare const MEMORY_SCHEMA_FILE = "app/data/memory-schema.json";
/** 三个块的键（＝`blocks` 下的键名）。 */
export type SchemaBlockKey = 'slip' | 'recall' | 'evolution';
/** `team/spec-memory.md` §2.1 的格数（文档原数，不是标定值）：小抄 9 格＝这 8 格 ＋ 附加格 `tokens[]`。 */
export declare const SLIP_FIELD_COUNT = 8;
/** `team/spec-memory.md` §2.2 的格数（文档原数）。 */
export declare const RECALL_FIELD_COUNT = 12;
/** `team/spec-memory.md` §2.2 的演化占位项数（forgetting／activation／recallCount／firstAt／lastAt／occurrences／tier）。 */
export declare const EVOLUTION_FIELD_COUNT = 7;
/** 字段类型（尺子里的 `type` 取值域）。 */
export type SchemaFieldType = 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array';
/** 闭区间；任一端为 `null` ＝该端不设界（文档未载）。 */
export interface SchemaRange {
    readonly min: number | null;
    readonly max: number | null;
}
/** 一个格的尺子。 */
export interface SchemaField {
    readonly name: string;
    readonly type: SchemaFieldType;
    readonly required: boolean;
    readonly range?: SchemaRange | null;
    readonly pattern?: string | null;
    readonly maxLength?: number | null;
    readonly minItems?: number | null;
    readonly maxItems?: number | null;
    readonly enum?: readonly string[] | null;
    readonly items?: {
        readonly type: SchemaFieldType;
    };
    readonly fields?: readonly SchemaField[];
    readonly note?: string;
    readonly gap?: string;
}
/** 一块（小抄／回忆／演化占位）。 */
export interface SchemaBlock {
    readonly label: string;
    readonly fieldCount: number;
    readonly source: string;
    readonly fields: readonly SchemaField[];
    /** §2.x 用「＋」附在格数之后的附加格（现为 `tokens[]`）。 */
    readonly attached?: readonly SchemaField[];
    readonly optional?: boolean;
}
/** 尺子整体。 */
export interface MemorySchema {
    readonly schema: string;
    readonly source: string;
    readonly blocks: {
        readonly slip: SchemaBlock;
        readonly recall: SchemaBlock;
        readonly evolution: SchemaBlock;
    };
}
/**
 * 读尺子。**缺文件／形状不符即抛**（不兜底、不补默认尺子）。
 * 同时自检两件：① **单一尺子**——旧字段表若被追加回来（行数 > 0）而同一次读取又拿到现行尺子
 * ⇒ `assertFieldTablesExclusive` 抛错；② 声明的 `fieldCount` 必须等于实际格数，且三块格数
 * 必须等于 §2.1／§2.2 的文档原数。
 */
export declare function loadMemorySchema(file?: string): MemorySchema;
/** 尺子自检（格数＝文档原数；名字不得重复）。 */
export declare function assertSchemaShape(schema: MemorySchema, where?: string): void;
/** 一格里允许出现的全部键名（必填格 ＋ 附加格）。 */
export declare function blockFieldNames(block: SchemaBlock): string[];
/**
 * 校验一条记录属于某一块。
 *
 * - **缺字段** ⇒ `缺字段:<块>.<格>`；
 * - **越界** ⇒ `越界:<块>.<格>…`（区间／长度／条数／枚举）；
 * - **多余字段** ⇒ `多余字段:<块>.<格>…`；
 * - 演化占位的七项 `required=false`：**缺席合法**，出现即照尺子校验（缺席≠0，不补默认值）。
 *
 * 返回原对象（已通过校验），便于链式使用。
 */
export declare function validateBlockRecord(schema: MemorySchema, key: SchemaBlockKey, value: unknown): Record<string, unknown>;
/** 校验一条小抄（§2.1 的小抄 9 格：8 格 ＋ `tokens`）。 */
export declare function validateSlip(value: unknown, schema?: MemorySchema): Record<string, unknown>;
/** 校验一条回忆（§2.2 的 12 格 ＋ tokens）。 */
export declare function validateRecall(value: unknown, schema?: MemorySchema): Record<string, unknown>;
/** 校验演化占位（七项皆可缺席；不许出现尺子外的键）。 */
export declare function validateEvolution(value: unknown, schema?: MemorySchema): Record<string, unknown>;
/**
 * 批量校验一组记录：任一条不合 ⇒ 抛错并带序号（**不跳过坏条**、不收集后静默继续）。
 */
export declare function validateAll(schema: MemorySchema, key: SchemaBlockKey, values: readonly unknown[]): Record<string, unknown>[];
