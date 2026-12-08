/** Action-aware notice expiration with stale-request and pause/resume guards. */
export class NoticeTimer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private active = false;
  private paused = false;
  private duration = 0;
  private deadline = 0;
  private remaining = 0;
  constructor(private options: {
    expire: () => void;
    recommend?: (milliseconds: number) => Promise<number>;
    now?: () => number;
    schedule?: typeof setTimeout;
    cancel?: typeof clearTimeout;
  }) {}
  private now() { return (this.options.now ?? Date.now)(); }
  private cancel() {
    if (this.timer !== null) (this.options.cancel ?? clearTimeout)(this.timer);
    this.timer = null;
  }
  private arm() {
    this.cancel();
    if (!this.active || this.paused) return;
    const generation = this.generation;
    this.timer = (this.options.schedule ?? setTimeout)(() => {
      if (generation !== this.generation || this.paused || !this.active) return;
      this.timer = null;
      this.active = false;
      this.options.expire();
    }, Math.max(0, this.deadline - this.now()));
  }
  start(hasAction: boolean) {
    const generation = ++this.generation;
    this.active = true;
    this.paused = false;
    this.duration = hasAction ? 8000 : 5000;
    this.deadline = this.now() + this.duration;
    this.arm();
    void this.options.recommend?.(this.duration).then(value => {
      if (generation !== this.generation || !this.active || !Number.isFinite(value)) return;
      const extension = Math.max(this.duration, value) - this.duration;
      this.duration += extension;
      if (this.paused) this.remaining += extension;
      else { this.deadline += extension; this.arm(); }
    }).catch(() => undefined);
  }
  clear() {
    ++this.generation;
    this.active = false;
    this.paused = false;
    this.cancel();
  }
  /** Resume returns false if a newer notice replaced the one being acted on. */
  pause(): () => boolean {
    const generation = this.generation;
    if (this.active && !this.paused) {
      this.remaining = Math.max(0, this.deadline - this.now());
      this.paused = true;
      this.cancel();
    }
    return () => {
      if (generation !== this.generation || !this.active) return false;
      if (this.paused) { this.paused = false; this.deadline = this.now() + this.remaining; this.arm(); }
      return true;
    };
  }
}
