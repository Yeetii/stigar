let activeCount = $state(0);

export const nativePickerGuard = {
    begin() {
        activeCount += 1;
    },
    end() {
        activeCount = Math.max(0, activeCount - 1);
    },
    get active() {
        return activeCount > 0;
    },
};
