/** 把链文件投影到旧反馈台账（幂等；只写这一份文件）。 */
export declare function syncExpectationProjection(input: {
    readonly at: number;
    readonly chainFile?: string;
    readonly storeFile?: string;
    readonly paramsFile?: string;
}): {
    readonly records: number;
    readonly written: boolean;
};
