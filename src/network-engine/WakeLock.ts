export class WakeLock {
  private sentinel?: WakeLockSentinel;
  private active = false;

  constructor(private readonly onError: (error: Error) => void) {}

  private readonly onVisibility = (): void => {
    if (this.active && document.visibilityState === 'visible') void this.acquire();
  };

  async start(): Promise<void> {
    if (this.active || typeof document === 'undefined') return;
    this.active = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    await this.acquire();
  }

  private async acquire(): Promise<void> {
    if (!this.active || this.sentinel || document.visibilityState !== 'visible' ||
        typeof navigator === 'undefined' || !navigator.wakeLock) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.active) {
        await sentinel.release();
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = undefined;
      });
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async stop(): Promise<void> {
    this.active = false;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    const sentinel = this.sentinel;
    this.sentinel = undefined;
    if (sentinel) await sentinel.release();
  }
}
