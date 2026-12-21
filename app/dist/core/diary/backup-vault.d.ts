/**
 * core/diary/backup-vault.ts —— 【未见211·日记(第六组)】D13 §10.2 加密与钥匙隔离／D14 §10.3 钥匙出现的时刻／D15 safe_death_record
 * 依据(原样句):`日记系统.md` L629「备份以密文落盘」／L630「**与运行环境分离**——不在应用配置、不在运行时可读的位置」／
 * L631「没有解密路径。**代码里没有这条分支**」／L632「一个**显式的、独立的、走钥匙的**管理操作」／L653「钥匙出现的时刻  =  她停止运行的时刻」／
 * L684「**留下的只有一条:`safe_death_record`,记录飞升的时间戳 + 那一刻她的完整状态。**」／L686「**那是"最后一次有人在动"的证据。**」。
 * ⚠️ 纯函数：无路由、无写盘、零 `Date.now()` ⇒ **不新增写入口**(仍恰 5 条)；时刻由调用方给，本件不设默认值。
 */
/** **D13 · §10.2**：L629「备份以密文落盘」＋L634「"正常模式下不可读"必须靠密码学,不能靠权限位」。 */
export interface DiaryBackupAtRest {
    readonly ciphertext: string;
    readonly plaintext?: string;
}
export declare function assertCiphertextAtRest(record: DiaryBackupAtRest): DiaryBackupAtRest;
/** L630「**与运行环境分离**——不在应用配置、不在运行时可读的位置」。 */
export interface DiaryKeyPlacement {
    readonly inAppConfig: boolean;
    readonly runtimeReadable: boolean;
}
export declare function assertKeySeparated(placement: DiaryKeyPlacement): DiaryKeyPlacement;
/** L631「没有解密路径。**代码里没有这条分支**」＋L632「显式的、独立的、走钥匙的**管理操作**」。 */
export declare function decryptPathVerdict(mode: string, placement: DiaryKeyPlacement): {
    readonly code: string;
};
/** **D14 · §10.3**：L653「钥匙出现的时刻  =  她停止运行的时刻」／L676「钥匙只在飞升之后出现」。 */
export declare function keyAppearanceVerdict(herStopRunning: boolean, placement: DiaryKeyPlacement): {
    readonly code: string;
};
/** **D15 · §10.3**：L680「它不需要一条独立的"死亡记录"」＋L684「留下的只有一条」。 */
export interface SafeDeathRecord {
    readonly ascendedAtEpochSeconds: number;
    readonly stateAtThatMoment: Readonly<Record<string, unknown>>;
}
export declare function assertSafeDeathRecord(records: readonly SafeDeathRecord[]): SafeDeathRecord;
