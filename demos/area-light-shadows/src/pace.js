// Samples per batch follow the GPU: more while a batch is finished quickly, fewer when it is slow,
// however slow it is. What is timed is the work itself, from its submission to its completion, and
// not the gap between two frames: a browser can hold frames back for reasons of its own (seen: one
// frame per 533 ms for 12 ms of work), and cutting the samples then only makes the page slower.
// A batch that says nothing about the machine (shader compilation, hidden tab) is passed with
// paused = true and ignored.
export const PACE = { min: 4, max: 512, start: 16, fast: 16, slow: 28, fastFrames: 3 };

export function createPacer() {
  return { spf: PACE.start, fastRun: 0 };
}

// dt: time the GPU took for the last batch, in ms. Returns the new samples per batch.
export function pace(p, dt, paused = false) {
  if (paused || !(dt > 0)) { p.fastRun = 0; return p.spf; }
  if (dt < PACE.fast) {
    if (++p.fastRun >= PACE.fastFrames) { p.spf = Math.min(PACE.max, Math.ceil((p.spf * 1.25) / 4) * 4); p.fastRun = 0; }
    return p.spf;
  }
  p.fastRun = 0;
  if (dt > PACE.slow) {
    // the slower the batch, the larger the cut, down to a quarter at once
    const f = Math.max(0.25, Math.min(0.7, PACE.slow / dt));
    p.spf = Math.max(PACE.min, Math.floor((p.spf * f) / 4) * 4);
  }
  return p.spf;
}

// Resolves once the GPU has finished everything submitted so far.
export function gpuDone(renderer) {
  const b = renderer.backend;
  if (b.isWebGPUBackend) return b.device.queue.onSubmittedWorkDone();
  const gl = b.gl;
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return new Promise((resolve) => {
    const poll = () => {
      if (gl.isContextLost() || gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(sync); resolve(); }
      else setTimeout(poll, 2);
    };
    setTimeout(poll, 0);
  });
}
