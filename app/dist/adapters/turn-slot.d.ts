/** 前台一轮的闸：拿不到就排队；`body` 抛错也一定归还。 */
export declare function withTurnSlot<T>(log: (line: string) => void, body: () => Promise<T>): Promise<T>;
