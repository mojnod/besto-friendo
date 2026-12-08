export const THEME_REQUEST_TIMEOUT_MS = 15_000;

/** Release callers even if an auth lock or transport never settles; late results cannot update the store. */
export function themeRequest<T>(action: (signal: AbortSignal) => PromiseLike<T>, timeoutMs = THEME_REQUEST_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Theme sync timed out. Your themes are kept on this device. Try again when connected."));
      controller.abort();
    }, timeoutMs);
  });
  return Promise.race([timeout, Promise.resolve().then(() => action(controller.signal))]).finally(() => clearTimeout(timer));
}
