export function assertCiphertextAtRest(record) {
    if (record.ciphertext.trim() === '')
        throw new Error('L629:备份以**密文**落盘 ⇒ 没有密文的"备份"不成立');
    if (record.plaintext !== undefined)
        throw new Error('L634:不可读必须靠密码学,不能靠权限位 ⇒ 明文不得随备份落盘');
    return record;
}
export function assertKeySeparated(placement) {
    if (placement.inAppConfig)
        throw new Error('L630:钥匙位置**与运行环境分离** ⇒ 不在应用配置');
    if (placement.runtimeReadable)
        throw new Error('L630:钥匙位置**与运行环境分离** ⇒ 不在运行时可读的位置');
    return placement;
}
/** L631「没有解密路径。**代码里没有这条分支**」＋L632「显式的、独立的、走钥匙的**管理操作**」。 */
export function decryptPathVerdict(mode, placement) {
    if (mode !== '飞升后查阅')
        throw new Error('L631:正常模式没有解密路径(代码里没有这条分支)⇒ 未载的模式即拒');
    assertKeySeparated(placement);
    return { code: 'explicit-admin-operation' };
}
/** **D14 · §10.3**：L653「钥匙出现的时刻  =  她停止运行的时刻」／L676「钥匙只在飞升之后出现」。 */
export function keyAppearanceVerdict(herStopRunning, placement) {
    if (!herStopRunning)
        throw new Error('L653:钥匙出现的时刻 = 她停止运行的时刻 ⇒ 她还在运行就没有钥匙');
    assertKeySeparated(placement);
    return { code: 'key-appears-at-ascension' };
}
export function assertSafeDeathRecord(records) {
    if (records.length !== 1)
        throw new Error('L684:留下的**只有一条** `safe_death_record`(L680 不要独立的死亡记录)');
    const record = records[0];
    if (!Number.isFinite(record.ascendedAtEpochSeconds) || record.ascendedAtEpochSeconds <= 0) {
        throw new Error('L684:记录**飞升的时间戳** ⇒ 缺失／非有限即拒');
    }
    if (Object.keys(record.stateAtThatMoment).length === 0)
        throw new Error('L684:记录那一刻她的**完整状态** ⇒ 空快照不算');
    return record;
}
//# sourceMappingURL=backup-vault.js.map