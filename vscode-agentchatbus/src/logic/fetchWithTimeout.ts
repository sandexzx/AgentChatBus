export function fetchWithTimeout(
    url: string,
    init: RequestInit | undefined,
    timeoutMs: number,
    label: string,
    fetchImpl?: typeof fetch,
): Promise<Response>;
export function fetchWithTimeout<T>(
    url: string,
    init: RequestInit | undefined,
    timeoutMs: number,
    label: string,
    fetchImpl: typeof fetch | undefined,
    consume: (response: Response) => Promise<T>,
): Promise<T>;
export async function fetchWithTimeout<T>(
    url: string,
    init: RequestInit | undefined,
    timeoutMs: number,
    label: string,
    fetchImpl: typeof fetch = fetch,
    consume?: (response: Response) => Promise<T>,
): Promise<Response | T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const signal = init?.signal
        ? AbortSignal.any([init.signal, controller.signal])
        : controller.signal;

    try {
        const response = await fetchImpl(url, { ...init, signal });
        // Keep the timeout active while reading the body when requested.
        return consume ? await consume(response) : response;
    } catch (error) {
        if (controller.signal.aborted && signal.reason === controller.signal.reason) {
            throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s fetching ${label}`);
        }
        throw error;
    } finally {
        clearTimeout(timeout);
    }
}
