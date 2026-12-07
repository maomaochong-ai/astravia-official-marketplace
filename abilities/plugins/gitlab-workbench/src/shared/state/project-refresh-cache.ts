/**
 * 同一个项目在短时间内的重复刷新。
 *
 * 每个挂着活动面板的对话都会各自 run 一次 load()：开 4 个对话就是 4 倍请求，而它们要的是同一份
 * 数据。这里记「这个项目上次成功取数的时间」，共享给所有面板实例。
 */
const LAST_FETCH = new Map<string, number>();

/** 30 秒内已经取过就不要重复取（切回面板时立刻有感，但不会打穿接口）。 */
export const REFRESH_WINDOW_MS = 30_000;

export function recentlyFetched(key: string): boolean {
    const at = LAST_FETCH.get(key);
    return at !== undefined && Date.now() - at < REFRESH_WINDOW_MS;
}

export function markFetched(key: string): void {
    LAST_FETCH.set(key, Date.now());
}
