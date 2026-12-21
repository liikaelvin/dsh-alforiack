import { type CognitionEntry, type CognitionState } from '../core/cognition-store.js';
import { type LexiconQueryInput, type LexiconQueryResult, type LexiconRememberInput, type LexiconReject } from '../core/lexicon-tools.js';
/** 表文件（相对工作区根；产品 `/turn` 的 cwd 即工作区根，与 `app/runtime/**` 其余件同口径）。 */
export declare const LEXICON_TABLE_FILE = "app/runtime/cognition-lexicon.json";
/** 出生自带的那份语言经验（`app/data`，只读；表文件不在时它就是表的初始内容）。 */
export declare const LEXICON_SEED_FILE = "app/data/cognition-seed.json";
/** 表文件的 schema 标记（只为可辨认；读侧不按版本分支，坏形状即抛）。 */
export declare const LEXICON_TABLE_SCHEMA = "cognition-lexicon/v1";
export declare function lexiconTableFile(root?: string): string;
export declare function lexiconSeedFile(root?: string): string;
/** **装载**：表文件在 ⇒ 读它；不在 ⇒ 读 seed（＝初始内容）。整层过 `validateState`。 */
export declare function readLexiconTable(tableFile?: string, seedFile?: string): CognitionState;
export declare function writeLexiconTable(file: string, state: CognitionState): {
    readonly chars: number;
};
/** `/turn` 的**装配点**用它：给工作区根 ⇒ 认知层状态（表在/不在都成立；坏就抛）。 */
export declare function loadLexiconLayer(root?: string): CognitionState;
/** 「查说法」的落盘侧：装载表 → `core/lexicon-tools.ts:queryLexeme`（检索与视图都在 core，本件只搬运）。 */
export declare function queryLexicon(input: LexiconQueryInput, options?: {
    readonly root?: string;
    readonly tableFile?: string;
    readonly seedFile?: string;
}): LexiconQueryResult & {
    readonly store: {
        readonly file: string;
        readonly entries: number;
    };
};
/** 写回执（`spec-tool-gateway.md` §二「写」：`{ok, id, before, after}` ＋ 落点读数）。 */
export interface LexiconRememberReceipt {
    readonly ok: true;
    readonly id: string;
    /** 覆盖前的那一条（新增 ⇒ `null`）。 */
    readonly before: CognitionEntry | null;
    readonly after: CognitionEntry;
    readonly overwritten: boolean;
    readonly inherited: readonly string[];
    readonly written: {
        readonly path: string;
        readonly chars: number;
        readonly entries: number;
    };
}
/** 记说法不成立时的回执：与 `LexiconReject` 同形 ＋ 落点读数（**没写**，文件按当前状态给出）。 */
export interface LexiconRememberFailure extends LexiconReject {
    readonly written: {
        readonly path: string;
        readonly chars: 0;
        readonly entries: number;
    };
}
/**
 * **记说法**：请求式 upsert。校验不过 ⇒ **不写**，回 `{ok:false, reason, detail}`；
 * 通过 ⇒ `patch`（同 id 覆盖，不并存）→ 原子写 → **回读校验** ⇒ 回执。
 */
export declare function rememberLexicon(input: LexiconRememberInput, options: {
    readonly root?: string;
    readonly tableFile?: string;
    readonly seedFile?: string;
    readonly now: number;
}): LexiconRememberReceipt | LexiconRememberFailure;
