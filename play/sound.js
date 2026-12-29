// The sound of Shadow Workshop, made on the fly with Web Audio. No recording, nothing to load.
//
// While the lamp moves, a quiet chord plays. Its notes are out of tune far from a picture and fall into tune on it.
{
const SAVE = 'tetrakis-shadow-workshop-sound', KEYS = [0, 3, 5, -2, 7, 0, 5, 3, -2, 7]; // one key per level, in semitones

function build(ctx) {
  const out = ctx.createGain(), limit = ctx.createDynamicsCompressor(), wet = ctx.createConvolver(), send = ctx.createGain();
  out.connect(limit); limit.connect(ctx.destination); send.connect(wet); wet.connect(out); send.gain.value = .5;
  const rate = ctx.sampleRate, buffer = (seconds, f) => { const b = ctx.createBuffer(1, Math.round(seconds * rate), rate), d = b.getChannelData(0); f(d); return b; };
  wet.buffer = buffer(1.8, d => { let low = 0; for (let i = 0; i < d.length; i++) { low += (Math.random() * 2 - 1 - low) * .35; d[i] = low * (1 - i / d.length) ** 3; } }); // a small, soft room
  const noise = buffer(1, d => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
  // Purring: 24 soft knocks per second, louder breathing out than in. The length holds whole knocks and whole breaths, so it loops.
  const purring = buffer(3, d => { let low = 0, lower = 0; for (let i = 0; i < d.length; i++) { const t = i / rate, knock = Math.exp(-(t * 24 % 1) * 5), breath = t % 3 < 1.7 ? Math.sin(t / 1.7 * Math.PI) : .55 * Math.sin((t - 1.7) / 1.3 * Math.PI);
    low += (Math.random() * 2 - 1 - low) * .09; lower += (low - lower) * .09; d[i] = lower * knock * breath * 5; } });
  let root = 220, last = -1, stage = ctx.createGain(); stage.connect(out); stage.connect(send); // the stage carries the sounds of one level, and fades with it
  const pad = ctx.createGain(), dull = ctx.createBiquadFilter(); pad.gain.value = 0; dull.frequency.value = 500; dull.connect(pad); pad.connect(out); pad.connect(send);
  const voices = [[1, 0, .5], [3 / 2, -85, .32], [2, 60, .22], [5 / 2, 130, .16]].map(([ratio, off, level]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; g.gain.value = level; o.connect(g); g.connect(dull); o.start(); return { o, ratio, off }; });
  const purrGain = ctx.createGain(), purrSource = ctx.createBufferSource(); purrGain.gain.value = 0; purrSource.buffer = purring; purrSource.loop = true; purrSource.connect(purrGain); purrGain.connect(out); purrSource.start();

  const pluck = (ratio, at, level = .12, length = 1.4) => [[1, 1], [2, .25], [3.01, .08]].forEach(([h, l]) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = length / h; o.frequency.value = root * ratio * h;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level * l, at + .006); g.gain.exponentialRampToValueAtTime(.0001, at + t); o.connect(g); g.connect(stage); o.start(at); o.stop(at + t + .05); });
  const air = (at, length, from, to, level) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; s.loop = true; f.type = 'bandpass'; f.Q.value = .8; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + length * .35); g.gain.linearRampToValueAtTime(0, at + length); s.connect(f); f.connect(g); g.connect(stage); s.start(at); s.stop(at + length); };
  const thump = (at, level) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(190, at); o.frequency.exponentialRampToValueAtTime(70, at + .12); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + .005); g.gain.exponentialRampToValueAtTime(.0001, at + .22); o.connect(g); g.connect(stage); o.start(at); o.stop(at + .25); air(at, .09, 500, 200, level * .4); };
  // The slow voice of the whale.
  const call = (at, from, to, length, level) => { const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'triangle'; f.frequency.value = 700; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + length * .7); o.frequency.exponentialRampToValueAtTime(to * .94, at + length);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + length * .3); g.gain.linearRampToValueAtTime(0, at + length); o.connect(f); f.connect(g); g.connect(stage); o.start(at); o.stop(at + length); };
  // A bubble, a drip, a squeak: one short sliding note.
  const blip = (at, from, to, length, level) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + length); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + length * .2); g.gain.linearRampToValueAtTime(0, at + length); o.connect(g); g.connect(stage); o.start(at); o.stop(at + length); };
  const kit = { pluck, air, thump, call, blip };

  return {
    out,
    key: i => { root = 220 * 2 ** (KEYS[i % KEYS.length] / 12); last = -1; const old = stage, t = ctx.currentTime; old.gain.setTargetAtTime(0, t, .12); setTimeout(() => old.disconnect(), 1500); stage = ctx.createGain(); stage.connect(out); stage.connect(send); },
    // near: 0 far away, 1 on a picture
    near: (near, moving, at = ctx.currentTime) => { if (last >= 0 && at - last < .05) return; last = at; for (const v of voices) v.o.frequency.setTargetAtTime(root * v.ratio * 2 ** (v.off * (1 - near) / 1200), at, .08);
      pad.gain.setTargetAtTime(moving ? .05 + .05 * near : 0, at, moving ? .15 : .5); dull.frequency.setTargetAtTime(500 + 900 * near, at, .15); },
    found: (all, at = ctx.currentTime) => (all ? [1, 5 / 4, 3 / 2, 2, 5 / 2, 3] : [1, 3 / 2, 2]).forEach((r, i) => pluck(r, at + i * .085, .13 - i * .012, 2)),
    purr: (amount, at = ctx.currentTime) => purrGain.gain.setTargetAtTime(amount * .2, at, .2),
    act: (cues, from, to, at = ctx.currentTime) => { for (const [t, play] of cues) if (t > from && t <= to) play(kit, at); }
  };
}

let ctx, kit, quiet = false, on = true, level = 0, purring = 0; try { on = localStorage.getItem(SAVE) !== 'off'; } catch {}
const Context = window.AudioContext || window.webkitAudioContext, button = document.getElementById('sound');
// Browsers only allow sound after a gesture of the player.
function wake() {
  if (!on || !Context || document.hidden) return;
  if (!ctx) { ctx = new Context(); kit = build(ctx); kit.key(level); }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
for (const e of ['pointerdown', 'pointerup', 'keydown', 'click']) addEventListener(e, wake, true);
document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : wake(); });
function label() { button.textContent = on ? 'Sound on' : 'Sound off'; button.setAttribute('aria-pressed', on); }
if (Context) { label(); button.hidden = false; button.onclick = () => { on = !on; try { localStorage.setItem(SAVE, on ? 'on' : 'off'); } catch {} label(); if (on) wake(); else if (ctx) ctx.suspend(); }; }
const live = () => on && !quiet && ctx && ctx.state === 'running';
window.workshopSound = {
  build, get state() { return ctx ? ctx.state : 'none'; },
  hush: yes => { quiet = yes; if (yes && kit) { kit.near(0, false); kit.purr(0); purring = 0; } },
  key: i => { level = i; if (kit) { kit.key(i); kit.purr(0); } purring = 0; },
  near: (near, moving) => { if (live()) kit.near(near, moving); },
  found: all => { if (live()) kit.found(all); },
  act: (cues, from, to, amount) => { if (!live()) return; if (Math.abs(amount - purring) > .02 || amount === 0 && purring) { purring = amount; kit.purr(amount); } kit.act(cues, from, to); }
};
}
