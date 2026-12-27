// Samples per frame follow the machine: more while frames come at display rate, fewer when a
// frame is slow, however slow it is. A gap in which the page was hidden (the browser pauses
// requestAnimationFrame in a background tab) or in which rendering was stopped is not a frame
// time: the caller passes paused = true for it, and the gap is ignored.
export const PACE = { min: 4, max: 512, start: 16, fast: 20, slow: 28, fastFrames: 3 };

export function createPacer() {
  return { spf: PACE.start, fastRun: 0 };
}

// dt: time since the previous frame, in ms. Returns the new samples per frame.
export function pace(p, dt, paused = false) {
  if (paused || !(dt > 0)) { p.fastRun = 0; return p.spf; }
  if (dt < PACE.fast) {
    if (++p.fastRun >= PACE.fastFrames) { p.spf = Math.min(PACE.max, Math.ceil((p.spf * 1.25) / 4) * 4); p.fastRun = 0; }
    return p.spf;
  }
  p.fastRun = 0;
  if (dt > PACE.slow) {
    // the slower the frame, the larger the cut, down to a quarter at once
    const f = Math.max(0.25, Math.min(0.7, PACE.slow / dt));
    p.spf = Math.max(PACE.min, Math.floor((p.spf * f) / 4) * 4);
  }
  return p.spf;
}
