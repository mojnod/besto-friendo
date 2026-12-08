export function fakeClock() {
  let now = 0, next = 0;
  const timers = new Map();
  const flush = async () => { for (let i = 0; i < 24; i++) await Promise.resolve(); };
  const setTimeout = (callback, delay = 0) => { timers.set(++next, { at: now + delay, callback }); return next; };
  return {
    now: () => now, setTimeout, clearTimeout: (id) => timers.delete(id), flush,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    async advance(ms) {
      const end = now + ms;
      await flush();
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        now = due[1].at; timers.delete(due[0]); due[1].callback(); await flush();
      }
      now = end; await flush();
    },
    timers,
  };
}
