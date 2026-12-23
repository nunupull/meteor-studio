export interface AdaptiveFrameLoopOptions {
  /** Renders a frame and returns true if continuous animation should keep running next frame. */
  draw: () => boolean;
  /** Lightweight check used while idle (visible) to detect audio playback or signal resuming. */
  shouldWake?: () => boolean;
  /** Idle wake-up probe interval in ms while visible and silent (0 wakeups while hidden). */
  idlePollMs?: number;
  /** Optional platform overrides for deterministic unit testing. */
  env?: {
    isHidden: () => boolean;
    onVisibilityChange: (cb: () => void) => () => void;
    requestFrame: (cb: () => void) => number;
    cancelFrame: (id: number) => void;
    setIntervalFn: (cb: () => void, ms: number) => number;
    clearIntervalFn: (id: number) => void;
  };
}

export interface AdaptiveFrameLoopHandle {
  /** Schedule an immediate single render (and resume rAF if draw() reports active animation). */
  triggerDraw: () => void;
  /** Tear down all timers, rAF handles, and visibility listeners. */
  dispose: () => void;
}

function createBrowserEnv(): NonNullable<AdaptiveFrameLoopOptions['env']> {
  return {
    isHidden: () => typeof document !== 'undefined' && document.hidden,
    onVisibilityChange: (cb) => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (id) => window.cancelAnimationFrame(id),
    setIntervalFn: (cb, ms) => window.setInterval(cb, ms),
    clearIntervalFn: (id) => window.clearInterval(id)
  };
}

/**
 * Adaptive demand-driven canvas scheduler:
 * - Runs at full display refresh rate only while visible AND actively animating.
 * - Drops to 0 rAF calls when idle/settled or when the window/tab is hidden.
 * - Immediately wakes on explicit triggerDraw(), visibility restore, or audio signal resumption.
 */
export function createAdaptiveFrameLoop(opts: AdaptiveFrameLoopOptions): AdaptiveFrameLoopHandle {
  const env = opts.env ?? createBrowserEnv();
  const idlePollMs = opts.idlePollMs ?? 250;
  let rafId = 0;
  let pollId = 0;
  let disposed = false;

  const stopRaf = () => {
    if (rafId) {
      env.cancelFrame(rafId);
      rafId = 0;
    }
  };

  const stopPoll = () => {
    if (pollId) {
      env.clearIntervalFn(pollId);
      pollId = 0;
    }
  };

  const startIdlePoll = () => {
    if (disposed || pollId || !opts.shouldWake || env.isHidden()) return;
    pollId = env.setIntervalFn(() => {
      if (disposed || env.isHidden()) {
        stopPoll();
        return;
      }
      if (opts.shouldWake?.()) {
        stopPoll();
        scheduleFrame();
      }
    }, idlePollMs);
  };

  const step = () => {
    rafId = 0;
    if (disposed || env.isHidden()) {
      stopPoll();
      return;
    }
    const keepAnimating = opts.draw();
    if (keepAnimating && !disposed && !env.isHidden()) {
      rafId = env.requestFrame(step);
    } else if (!disposed && !env.isHidden()) {
      startIdlePoll();
    }
  };

  const scheduleFrame = () => {
    if (disposed || rafId || env.isHidden()) return;
    stopPoll();
    rafId = env.requestFrame(step);
  };

  const unsubVis = env.onVisibilityChange(() => {
    if (disposed) return;
    if (env.isHidden()) {
      stopRaf();
      stopPoll();
    } else {
      scheduleFrame();
    }
  });

  scheduleFrame();

  return {
    triggerDraw: () => {
      if (disposed) return;
      if (!env.isHidden()) scheduleFrame();
    },
    dispose: () => {
      disposed = true;
      stopRaf();
      stopPoll();
      unsubVis();
    }
  };
}

/**
 * Visibility-aware polling helper: pauses interval ticks while document.hidden is true
 * and triggers an immediate catch-up tick when returning to the foreground.
 */
export function createVisibilityAwareInterval(
  fn: () => void,
  intervalMs: number,
  runImmediately = true
): () => void {
  let timerId = 0;
  let disposed = false;

  const stop = () => {
    if (timerId) {
      window.clearInterval(timerId);
      timerId = 0;
    }
  };

  const start = (immediate: boolean) => {
    if (disposed || document.hidden) return;
    if (immediate) fn();
    if (!timerId) {
      timerId = window.setInterval(() => {
        if (!disposed && !document.hidden) fn();
      }, intervalMs);
    }
  };

  const onVis = () => {
    if (disposed) return;
    if (document.hidden) stop();
    else start(true);
  };

  document.addEventListener('visibilitychange', onVis);
  start(runImmediately);

  return () => {
    disposed = true;
    stop();
    document.removeEventListener('visibilitychange', onVis);
  };
}
