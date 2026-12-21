/** 内存状态格（缺省实现；`initial` 可指一份起始状态，测试塞它就够了）。 */
export function createMemoryStateStore(initial = null) {
    let held = initial;
    return {
        read: () => held,
        write: (state) => {
            held = state;
        },
    };
}
//# sourceMappingURL=state.js.map