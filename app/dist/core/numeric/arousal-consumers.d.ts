/**
 * core/numeric/arousal-consumers.ts —— `emo_arousal` 的**三个**消费者（内容锚）
 *
 * 出处（原样句，按内容锚检索；行号仅作注释）：`派生量与动力学.md` L159
 * 「它的三个消费者已经在用:句长(3.1)、动作密度(3.2)、注意力焦点(三部分架构 8.2)。」
 *
 * ⚠️ 不取任何数值：个数＝原句「三个」；名字与出处标签＝原句逐字。
 */
/** 原句整行（内容锚：检件按这一唯一子串检索资产，不靠行号）。 */
export declare const AROUSAL_CONSUMER_SENTENCE = "\u5B83\u7684\u4E09\u4E2A\u6D88\u8D39\u8005\u5DF2\u7ECF\u5728\u7528:\u53E5\u957F(3.1)\u3001\u52A8\u4F5C\u5BC6\u5EA6(3.2)\u3001\u6CE8\u610F\u529B\u7126\u70B9(\u4E09\u90E8\u5206\u67B6\u6784 8.2)\u3002";
/** 一个消费者一行：名字＋出处标签（原句括号内）＋整段引文＋资产行号。 */
export interface ArousalConsumer {
    readonly name: string;
    readonly where: string;
    readonly quote: string;
    readonly source: string;
}
/** 个数＝原句「三个」。 */
export declare const AROUSAL_CONSUMER_COUNT = 3;
export declare const AROUSAL_CONSUMERS: readonly ArousalConsumer[];
export declare function arousalConsumerViolations(rows?: readonly ArousalConsumer[]): readonly string[];
export declare function assertArousalConsumers(rows?: readonly ArousalConsumer[]): void;
export declare function arousalConsumerOf(name: string, rows?: readonly ArousalConsumer[]): ArousalConsumer;
