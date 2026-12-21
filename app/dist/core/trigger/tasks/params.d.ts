/**
 * core/trigger/tasks/params.ts —— **阈值取用**（只从数据件的 `params` 取，缺即抛，不补默认值）
 *
 * 五个任务判定件共用这一处：数值永远从 `app/data/trigger-config.json` 的那一格来，
 * 代码里不出现第二个间隔／时点／时区数。缺键、非数、越界 ⇒ 抛（消息带任务 id 与键名）。
 */
/** 取一个**正有限数**参数（缺／非数／≤0 ⇒ 抛）。 */
export declare function positiveParam(params: Readonly<Record<string, number>>, key: string, where: string): number;
/** 取一个**整数**参数并要求落在 `[min, max]`（闭区间；不合格 ⇒ 抛）。 */
export declare function integerParamIn(params: Readonly<Record<string, number>>, key: string, where: string, min: number, max: number): number;
