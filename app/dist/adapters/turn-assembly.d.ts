import { type Atom } from '../core/memory/atom.js';
import { TurnContext } from '../core/turn-context.js';
import type { PipelineResult } from '../core/pipeline.js';
import type { Snapshot } from '../core/snapshot.js';
/** 真实运行目录（简报口径：`app/runtime/memory.json` 与 `app/runtime/turns/`）。
 *  〔deps-fix〕纯常量搬到 `core/persist/paths.ts`（唯一事实源），本件转发既有导出名。 */
import { RUNTIME_MEMORY_FILE, RUNTIME_TURNS_DIR } from '../core/persist/paths.js';
export { RUNTIME_MEMORY_FILE, RUNTIME_TURNS_DIR };
/** 轮末回合对象：`turn`＝写回后的断面回合号；`input`＝本轮原样输入；指纹＝写回后断面正文的 sha256（团队构造）。 */
export declare function turnContextOf(after: Snapshot, result: PipelineResult, sentence: string): TurnContext;
/** 回合对象 → 一条小抄 ＋ 两个落点（`atomOf` 顺手把 `shock`／`arousal` 写回同一个 ctx）。 */
export interface TurnAtomRecord {
    readonly atom: Atom;
    readonly memoryPath: string;
    readonly atomsTotal: number;
    readonly turnPath: string;
    readonly pruned: readonly string[];
}
/**
 * 〔① 时间快照〕把「此刻」一行**补进已写好的本轮回合文件**（不改其它格、不新建文件）。
 *
 * 为什么在写完之后补：回合文件由 `recordTurnAtom → writeTurnContext` 一次写成；
 * 这一行是提示词装配的产物，落点同一份文件但来源不同 ⇒ 只做读改写，不搬进 pipeline。
 * 读不到／写不进 ⇒ 返回 gap（不静默、不假装写上了）。
 */
export declare function stampTurnFileNowText(turnsDir: string, turn: number, nowText: string): {
    readonly path: string;
    readonly written: boolean;
    readonly gap: string | null;
};
/**
 * 〔④ 编辑／重生成〕把 `fromTurn`（含）之后的回合文件**先备份再删掉**（截断就必须留副本）。
 *
 * 为什么在 adapter 层：这是"盘上的轮档"操作，不是纯判据；判据在 `core/conversation-edit.ts`。
 * 读不到目录／复制失败 ⇒ 抛（不静默截断，宁可这一轮失败也不丢档）。
 */
export declare function backupAndTruncateTurns(turnsDir: string, fromTurn: number, backupRoot: string): {
    readonly backupDir: string;
    readonly backedUp: readonly string[];
    readonly removed: readonly string[];
};
export declare function recordTurnAtom(ctx: TurnContext, files?: {
    readonly memoryFile?: string;
    readonly turnsDir?: string;
}): TurnAtomRecord;
