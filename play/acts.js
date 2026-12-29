// What the shadows do once their picture is found. Each act gives a pose for a time t, in seconds, and its sounds.
// Lengths are in meters on the wall, angles in radians. A pose depends on t alone, so any moment can be drawn on its own.
//
// parts: the pictures, bent and moved. dots: [x, y, half width, half height, strength, kind, look, more].
// dark: 1 when the lamp is out. shine: the pictures themselves shine. gleam: brightness of the lights among the dots.
{
const clamp = k => Math.min(1, Math.max(0, k)), ease = (t, a, b) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const during = (t, a, b, c, d) => ease(t, a, b) * (1 - ease(t, c, d)), bump = (t, c, w) => Math.max(0, 1 - Math.abs(t - c) / w), blink = (t, c) => 1 - bump(t, c, .11);
const rand = k => { const v = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
const times = (n, f) => Array.from({ length: n }, (_, k) => f(k)).filter(Boolean);
const SMOKE = 0, TWINKLE = 1, EYE = 2, DROP = 3, SOMEONE = 4;
// Drops thrown up from a point at time t0; they fall back and fade.
const splash = (t, t0, n, x, y, wide, up, seed) => times(n, k => { const a = t - t0 - rand(k + seed) * .25; if (a < 0 || a > 1.5) return null; const vy = up * (.5 + .5 * rand(k + seed + 50)), r = .034 + .04 * rand(k + seed + 90);
  return [x + (rand(k + seed + 20) * 2 - 1) * wide * (.25 + a), y + vy * a - 2.3 * a * a, r, r, 1 - ease(a, 1, 1.5), DROP]; });

const Cat = { length: 10.4, calm: 1.3, pose(t) {
  const stretch = during(t, 2.7, 3.5, 4, 4.6), crouch = during(t, 5.75, 6.1, 6.14, 6.26), fall = Math.max(0, t - 6.15), back = t > 7.6, peek = during(t, 8, 8.4, 9.9, 10.1);
  return { outline: 1 - ease(t, .4, .9), purr: during(t, 1.3, 2, 4.9, 5.5), cat: {
    size: 1 - .17 * stretch - .2 * crouch + .07 * during(t, 6.15, 6.3, 6.5, 6.8), lean: .3 * stretch, paw: .42 * stretch,
    head: [.05 * stretch, -.08 * ease(t, .8, 1.3) - .06 * stretch - .05 * crouch + (back ? .16 : 0), .1 * stretch - .16 * during(t, 4.8, 5.05, 5.4, 5.65) + .14 * during(t, 9.25, 9.4, 9.9, 10)],
    tail: [.1 + .16 * ease(t, 1.1, 1.8) + .15 * stretch, t * 3.1], ear: .1 * (bump(t, 1.5, .1) + bump(t, 9.05, .1)),
    move: back ? [-.75, -4.4 + 1.34 * peek, 0] : [-.75 * Math.min(1, fall / 1.1), Math.max(-4.4, 1.2 * fall - 5 * fall * fall), .5 * ease(t, 6.2, 6.8)],
    eyes: [ease(t, .9, 1.15) * blink(t, 1.95) * blink(t, 2.2) * (1 - during(t, 2.7, 2.9, 4.2, 4.45)) * blink(t, 5.55) * blink(t, 8.75) * blink(t, 9), .022 * during(t, 4.8, 4.95, 5.4, 5.6) + .022 * during(t, 9.25, 9.35, 9.9, 10)] } };
}, cues: [
  [1, (s, at) => { s.pluck(3, at, .035, .7); s.pluck(4, at + .09, .03, .7); }], [6.2, (s, at) => s.air(at, .4, 500, 1300, .07)], [6.95, (s, at) => s.thump(at, .22)],
  [8.15, (s, at) => { s.pluck(4, at, .04, .5); s.pluck(5, at + .13, .04, .5); }], [9.95, (s, at) => s.air(at, .2, 1000, 400, .03)]
] };

// It breathes, blows, dives behind the skirting board, waves its tail and blows once more from below.
const Whale = { length: 11.4, calm: .9, pose(t) {
  const dive = ease(t, 5.2, 6.8), jet = t < 2 ? 1 - ease(t, .9, 1.4) : during(t, 2.2, 2.5, 3.8, 4.3) * (1.08 + .06 * Math.sin(t * 17));
  const swim = ease(t, .8, 1.6) * (1 - ease(t, 5, 5.5)), wag = during(t, 6.9, 7.1, 8, 8.3) * .2 * Math.sin((t - 6.9) * 6.5);
  return { outline: 1 - ease(t, .3, .8), parts: [{ box: [-1.95, 1.5, 1.95, 3.95], pivot: [0, 2.55], turn: [1.3 * dive + wag, -.22 * during(t, 5.2, 5.8, 6.3, 6.9)],
    move: [-.35 * dive, .05 * swim * Math.sin(t * 2.4) - 3.4 * ease(t, 5.35, 6.9) - 1.4 * ease(t, 8.2, 8.9)], wave: [.035 * swim, t * 2.6, 1.7], jet: [-.98, 3.2, jet], lid: [-1.13, 2.55, .13, Math.max(bump(t, 1.7, .13), bump(t, 4.7, .13), ease(t, 5.1, 5.3))] }],
    dots: [...times(26, k => { const a = t - 2.4 - k * .06, side = k % 2 ? 1 : -1; if (a < 0 || a > 1.3) return null; const r = .03 + .035 * rand(k); return [-.98 + side * (.2 + a * (.25 + .7 * rand(k + 9))), 3.55 + .35 * a - 1.5 * a * a, r, r, 1 - ease(a, .8, 1.3), DROP]; }),
      ...splash(t, 6.1, 22, -.85, .02, .7, 2.6, 100), ...splash(t, 8.45, 12, -.5, .02, .4, 1.7, 200), ...splash(t, 9.7, 10, -1.4, .02, .1, 2.5, 300), ...splash(t, 9.95, 10, -1.4, .02, .14, 2.2, 400)] };
}, cues: [
  [.9, (s, at) => s.call(at, 175, 262, 1.4, .07)], [2.2, (s, at) => s.air(at, 1.9, 1500, 2600, .08)], [4.3, (s, at) => s.call(at, 294, 165, 1.9, .08)], [6.15, (s, at) => { s.thump(at, .2); s.air(at, .8, 1100, 350, .13); }],
  [8.5, (s, at) => s.air(at, .5, 800, 350, .06)], [9.7, (s, at) => s.air(at, .9, 1700, 2500, .05)], [10.5, (s, at) => s.call(at, 220, 294, .8, .035)]
] };

// The rocket takes off and shakes the tree, then comes back far away, small, for a loop.
const LIFT = 2.9, TOUR = 6, LAP = 4.4;
const climb = t => 1.15 * Math.max(0, t - LIFT) ** 2;
function tour(t) { // place and heading at time t of the second pass
  const u = clamp((t - TOUR) / LAP), a = .365, b = .615;
  if (u < a) return [-5 + 5 * u / a, 2.2 + .2 * u / a, .04];
  if (u < b) { const w = (u - a) / (b - a) * 2 * Math.PI; return [.55 * Math.sin(w), 2.95 - .55 * Math.cos(w), w]; }
  const k = (u - b) / (1 - b); return [5 * k, 2.4 + 1.2 * k * k, .45 * k];
}
const TreeRocket = { length: 11.8, calm: .9, pose(t) {
  const shake = ease(t, 1.1, 2.4) * (1 - ease(t, 3.2, 3.6)), away = t > TOUR, [x, y, way] = tour(t), swing = (t0, a, f) => t < t0 ? 0 : a * Math.exp(-(t - t0) * 1.2) * Math.sin((t - t0) * f);
  return { outline: 1 - ease(t, .3, .8), parts: [
    { box: [-3.1, 1.35, -.4, 4], pivot: [-1.75, 1.6], sway: [-.34 * during(t, 2.9, 3.5, 3.7, 4.5) + swing(4.3, .2, 5) + swing(6.95, .17, 6) + .012 * shake * Math.sin(t * 47), 1.7, 2.1] },
    away ? { box: [.8, 1.4, 2.7, 3.95], pivot: [1.75, 2.6], turn: [way - Math.PI / 2, 0], scale: [.27, .27], move: [x - 1.75, y - 2.6] }
      : { box: [.8, 1.4, 2.7, 3.95], pivot: [1.75, 2.6], move: [.022 * shake * Math.sin(t * 61), climb(t) + .012 * shake * Math.sin(t * 53)] }],
    dots: [...times(46, k => { const born = 1.2 + k * .05, a = t - born; if (a < 0 || a > 1.9) return null; const side = k % 2 ? 1 : -1, r = .14 + .22 * a * (.6 + .6 * rand(k)); return [1.75 + side * (.1 + a * (.25 + .75 * rand(k + 7))), 1.52 + a * .28 * rand(k + 3), r, r * .85, .8 * ease(a, 0, .15) * (1 - ease(a, .6, 1.9)) * ease(born, 1.1, 2.3), SMOKE]; }),
      ...times(34, k => { const born = LIFT + .25 + k * .05, a = t - born; if (a < 0 || a > 1.5) return null; const r = .14 + .17 * a; return [1.75 + (rand(k + 30) - .5) * (.12 + .3 * a), 1.5 + climb(born) - .25 * a, r, r, .75 * (1 - ease(a, .3, 1.5)), SMOKE]; }),
      ...times(170, k => { const born = TOUR + k * LAP / 170, a = t - born; if (a < 0 || a > 1.3) return null; const [px, py, w] = tour(born), r = .085 + .06 * a; return [px - .3 * Math.cos(w) + (rand(k) - .5) * .05 * a, py - .3 * Math.sin(w) + .05 * a, r, r, .6 * (1 - ease(a, .2, 1.3)), SMOKE]; })] };
}, cues: [
  [1.1, (s, at) => s.air(at, 2.4, 210, 340, .3)], [2.9, (s, at) => { s.thump(at, .2); s.air(at, 2.6, 320, 1000, .26); s.air(at + .2, 1.3, 3400, 2600, .025); }],
  [6.2, (s, at) => s.air(at, 4, 800, 1500, .05)], [6.95, (s, at) => s.air(at, .7, 3400, 2800, .02)], [7.65, (s, at) => [2, 5 / 2, 3, 4].forEach((r, i) => s.pluck(r, at + i * .26, .05, 1))]
] };

// The lamp goes out. The star and the moon light up, the night fills with stars, and someone comes to watch.
const NIGHT = times(60, k => [-4.6 + 9.2 * rand(k + 500), .75 + 4.4 * rand(k + 600)]).filter(([x, y]) => !(x > -3 && x < -.5 && y > 1.55) && !(x > .55 && x < 2.8 && y > 1.55) && !(Math.abs(x) < .4 && y < 2.4)).slice(0, 34);
const StarMoon = { length: 14.5, calm: 7.9, pose(t) {
  const calm = ease(t, 3, 4.5) * (1 - ease(t, 13, 14.5)), tidy = ease(t, 1.6, 2), meteor = (t - 6.4) / .9;
  const open = during(t, 8.7, 8.95, 12.5, 13) * blink(t, 9.7) * blink(t, 9.95) * blink(t, 11.6), look = .3 * during(t, 10.4, 10.55, 11.2, 11.4);
  return { outline: 1 - ease(t, .4, .9), dark: Math.max(.6 * bump(t, 1.15, .09), ease(t, 1.6, 2)), shine: ease(t, 1.9, 3.3), purr: .6 * during(t, 9.2, 10, 13, 14.3), parts: [
    { tidy, box: [-3.1, 1.45, -.4, 4], pivot: [-1.75, 2.7], turn: [.09 * calm * Math.sin(t * 1.1), 0], scale: times(2, () => 1 + .025 * calm * Math.sin(t * 2.3)) },
    { tidy, box: [.45, 1.45, 2.9, 4], pivot: [1.6, 1.9], turn: [.11 * calm * Math.sin(t * 1.25 + 1), 0] }],
    dots: [...NIGHT.map(([x, y], k) => { const r = (.035 + .05 * rand(k + 700)) * (1 + .25 * Math.sin(t * 2 + k)); return [x, y, r, r, ease(t, 2.8 + k * .09, 3.4 + k * .09) * (.65 + .35 * Math.sin(t * (1.2 + rand(k)) + k * 2)), TWINKLE]; }),
      ...times(16, k => { const u = meteor - k * .022; if (u < 0 || u > 1 || meteor > 1.3) return null; const r = .045 * (1 - k / 17); return [.45 - 1 * u, 3.75 - 1 * u, r, r, (1 - k / 16) * (1 - ease(meteor, .8, 1.3)), DROP]; }),
      ...(open > .02 ? [-1, 1].map(side => [-1.75 + side * .165, .5, .078, .088 * open, 1, EYE, look]) : [])] };
}, cues: [
  [1.1, (s, at) => s.thump(at, .05)], [1.6, (s, at) => { s.thump(at, .13); }], [2, (s, at) => [1, 3 / 2, 2, 5 / 2, 3].forEach((r, i) => s.pluck(r, at + i * .22, .075, 3))],
  ...[3, 5 / 2, 2, 5 / 2, 3, 4, 3].map((r, i) => [4 + i * .62, (s, at) => s.pluck(r, at, .045, 1.8)]), [8.75, (s, at) => { s.pluck(4, at, .04, .5); s.pluck(5, at + .13, .04, .5); }],
  ...[5 / 2, 2, 3 / 2, 1].map((r, i) => [11.8 + i * .6, (s, at) => s.pluck(r, at, .05, 2.4)])
] };

const BIRD = 5, CUP = 6, GLOW = 7, PANE = 8, SUN = 9; // the last three are lights

// Evening falls. Someone lights the windows, walks to the door, waves and walks on, and the fire is going.
const House = { length: 12, calm: 7.6, pose(t) {
  const hop = during(t, .8, .95, 1, 1.15) - .7 * during(t, 1.1, 1.25, 1.3, 1.5), night = .8 * ease(t, 1.6, 3.2), on = [3.4, 4.6, 4].map(at => ease(t, at, at + .08) * (1 - .5 * bump(t, at + .16, .06)));
  const who = .95 * (clamp((t - 8.4) / 1.5) ** 1.5 - (1 - clamp((t - 5.3) / 1.5)) ** 1.5), hello = during(t, 6.65, 7, 8.15, 8.5), here = during(t, 5.2, 5.4, 9.7, 9.9);
  const step = who * 9.8 + 6 * Math.PI * clamp((t - 6.9) / 1.4); // the legs follow the ground; while standing, it moves the hand
  return { outline: 1 - ease(t, .3, .8), dark: night, gleam: 1, parts: [{ box: [-1.4, 1.5, 1.4, 3.9], pivot: [0, 1.7], scale: [1 + .06 * hop, 1 - .1 * hop] }],
    dots: [[-.54, 2.37, .165, .175, on[0], PANE, 1], [.54, 2.37, .165, .175, on[1], PANE, 1], [0, 2.045, .215, .36, .8 * on[2], PANE, 0], [-.54, 2.37, .8, .8, .3 * on[0], GLOW], [.54, 2.37, .8, .8, .3 * on[1], GLOW], [0, 1.6, .9, .7, .4 * on[2], GLOW],
      ...(here > .02 ? [[who, 2.06, .26, .36, here, SOMEONE, step, hello]] : []),
      ...times(30, k => { const born = 2.6 + k * .26, a = t - born; if (a < 0 || a > 3) return null; const r = .07 + .075 * a; return [.55 + .05 * Math.sin(a * 2.4 + k) * a + .13 * a * a * .6, 3.7 + .42 * a, r, r * .9, .8 * ease(a, 0, .3) * (1 - ease(a, 1, 3)) * (1 - ease(t, 11, 12)), SMOKE]; })] };
}, cues: [
  [.95, (s, at) => s.thump(at, .1)], [3.4, (s, at) => { s.thump(at, .06); s.pluck(2, at, .06, 1.6); }], [4, (s, at) => { s.thump(at, .06); s.pluck(3 / 2, at, .06, 1.6); }], [4.6, (s, at) => { s.thump(at, .06); s.pluck(5 / 2, at, .06, 1.6); }],
  [7.05, (s, at) => { s.pluck(3, at, .035, .9); s.pluck(4, at + .16, .035, .9); }], ...[5.65, 6.08, 6.75, 9.13, 9.55].map(k => [k, (s, at) => s.thump(at, .045)]), ...times(16, k => [3 + k * .5 + .3 * rand(k), (s, at) => s.air(at, .03, 2200, 1600, .05)]),
  [8.9, (s, at) => { s.call(at, 390, 370, .35, .05); s.call(at + .55, 400, 340, .8, .05); }], [10.3, (s, at) => [2, 3 / 2, 1].forEach((r, i) => s.pluck(r, at + i * .3, .05, 2.2))]
] };

// It wakes up, blows bubbles, darts away and brings two little ones back.
const Fish = { length: 11.6, calm: 1.2, pose(t) {
  const alive = ease(t, .7, 1.5) * (1 - .55 * ease(t, 10.4, 11.6)), back = t > 6.2, gone = clamp((t - 4.4) / 1.5), x = back ? 6.6 * (1 - ease(t, 6.2, 9.6)) ** 1.4 : .35 * during(t, 3.9, 4.35, 4.4, 4.6) - 7 * gone * gone;
  const fast = during(t, 4.3, 4.6, 8, 9.4), swim = k => ({ wave: [(.035 + .03 * fast) * alive, -t * (5 + 7 * fast) - k, 2.6] }), y = .06 * alive * Math.sin(t * 1.7), box = [-1.15, 1.85, 1.65, 3.75], pivot = [0, 2.6];
  const small = (k, dx, dy, size) => ({ box, pivot, scale: [size, size], turn: [.06 * Math.sin(t * 3 + k), 0], move: [x * (1.15 + .1 * k) + dx + .12 * Math.sin(t * 1.3 + k * 2), dy + .07 * Math.sin(t * 2.1 + k * 3)], ...swim(k * 2) });
  const bubble = (t0, k, bx, by) => { const a = t - t0; if (a < 0 || a > 1.9) return null; const r = .035 + .055 * rand(k + 40); return [bx - .1 * a + .06 * Math.sin(a * 6 + k), by + .75 * a, r, r, .85 * ease(a, 0, .1) * (1 - ease(a, 1.5, 1.9)), DROP]; };
  return { outline: 1 - ease(t, .3, .8), parts: [{ box, pivot, turn: [-.1 * during(t, 3.9, 4.3, 4.4, 4.7), 0], move: [x, y], ...swim(0) }, ...(back ? [small(1, .98, -.72, .32), small(2, 1.05, .82, .25)] : [])],
    dots: [...times(9, k => bubble([1.6, 1.8, 2.05, 2.9, 3.1, 3.25, 3.4, 10, 10.2][k], k, -1.08, 2.62 + y)), ...times(12, k => bubble(4.5 + k * .09, k + 60, .8 - k * .45, 2.4 + .5 * rand(k)))].filter(Boolean) };
}, cues: [
  ...[1.6, 1.8, 2.05, 2.9, 3.1, 3.25, 3.4, 10, 10.2].map((k, i) => [k, (s, at) => s.blip(at, 320 + 60 * (i % 4), 760 + 110 * (i % 4), .11, .09)]), [4.4, (s, at) => { s.air(at, .9, 500, 1500, .16); s.air(at + .2, 1, 1200, 400, .08); }],
  ...times(7, k => [4.6 + k * .13, (s, at) => s.blip(at, 400 + 90 * (k % 3), 1000, .08, .045)]), [6.5, (s, at) => s.air(at, 2.4, 450, 750, .1)], [8.8, (s, at) => { s.pluck(3 / 2, at, .06, 1.2); s.pluck(3, at + .3, .045, .8); s.pluck(4, at + .5, .04, .8); }]
] };

// The key turns twice in a lock nobody sees, and a door of light opens.
const Key = { length: 11.4, calm: 7, pose(t) {
  const into = ease(t, 1, 1.9) * (1 - ease(t, 10.2, 11)), angle = Math.PI * (ease(t, 2.2, 2.9) + ease(t, 3.3, 4)), open = ease(t, 4.5, 6.4) * (1 - ease(t, 9, 9.9)), w = .95 * open, x = 1.68, joy = during(t, 6.8, 7, 7.9, 8.2);
  return { outline: 1 - ease(t, .3, .8), dark: .68 * ease(t, 4.4, 6) * (1 - ease(t, 9.2, 10)), gleam: 1, parts: [{ box: [-1.6, 1.85, 1.7, 3.35], pivot: [0, 2.6], scale: [1, Math.cos(angle)], turn: [.05 * joy * Math.sin(t * 11), 0], move: [.13 * into - .32 * ease(t, 4.3, 5) * (1 - ease(t, 10, 11)), .1 * joy * Math.abs(Math.sin(t * 5.5))] }],
    dots: open < .005 ? [] : [[x + w / 2, 2.03, Math.max(.012, w / 2), 1.87, 1, PANE, 0], [x + w * .4, 2.1, .7 + 2.6 * open, 2.6, .5 * Math.min(1, open * 3), GLOW],
      ...times(34, k => { const a = (t - 5.6 - k * .1), life = 2.4; if (a < 0 || a > life) return null; const r = .05 + .05 * rand(k); return [x + .2 - a * (.35 + .9 * rand(k + 11)), 1 + 2.5 * rand(k + 5) + .16 * a + .07 * Math.sin(a * 3 + k), r, r, ease(a, 0, .3) * (1 - ease(a, 1.2, life)) * (1 - ease(t, 9, 9.8)), GLOW]; })] };
}, cues: [
  [1.6, (s, at) => { s.thump(at, .1); s.air(at, .12, 2600, 1800, .07); }], [2.75, (s, at) => { s.thump(at, .15); s.pluck(6, at, .03, .3); }], [3.85, (s, at) => { s.thump(at, .19); s.pluck(8, at, .035, .3); }],
  [4.5, (s, at) => { s.call(at, 150, 205, .8, .035); s.call(at + .85, 170, 240, 1, .03); }], [5.4, (s, at) => [1, 5 / 4, 3 / 2, 2, 5 / 2, 3, 4].forEach((r, i) => s.pluck(r, at + i * .16, .06, 2.6))],
  [7, (s, at) => [4, 5, 6, 5].forEach((r, i) => s.pluck(r, at + i * .28, .025, .9))], [9.8, (s, at) => { s.thump(at, .24); s.air(at, .3, 400, 180, .12); }]
] };

// The sea comes up to the boat. It sails away, and crosses the setting sun far out.
const Sailboat = { length: 14.5, calm: 14, pose(t) {
  const phase = t * 2.1, wave = x => .055 * Math.sin(x * 3.08 - phase), slope = x => .15 * Math.cos(x * 3.08 - phase), up = ease(t, 1.6, 2.6);
  const gone = clamp((t - 4.8) / 2.8), x = 3.7 * gone ** 1.7 - 3.95 * ease(t, 8, 13.8), size = 1 - .7 * ease(t, 5, 7.7), tack = size * (1 - 2 * ease(t, 7.6, 8.4)), wind = during(t, 3.6, 4.8, 7, 7.6), dusk = ease(t, 5.6, 8.2), sun = 3.25 - 1.12 * ease(t, 5.8, 13.5);
  return { outline: 1 - ease(t, .3, .8), dark: .7 * dusk, gleam: 1, sea: [.1 + 1.68 * ease(t, .7, 2.4), .52 * ease(t, .7, 1.2), phase], parts: [
      { box: [-1.35, 1.5, 1.35, 3.95], pivot: [0, 1.8], scale: [tack, size], sway: [.1 * wind, 2.2, 1.6], turn: [(up * slope(x) * .8 - .1 * wind) * (.3 + .7 * size), 0], move: [x, up * wave(x)] }],
    dots: [[-.25, sun, .56, .56, dusk, SUN], [-.25, sun, 2.6, 2, .5 * dusk, GLOW],
      ...times(3, k => { const a = t - 2.4 - k * .35, w = [.2, .15, .12][k]; if (a < 0 || t > 9.5) return null; return [-3.6 + a * .95 - k * .3, 3.55 - k * .26 + .12 * Math.sin(a * 1.4 + k), w, w * .6, .9 * ease(a, 0, .5) * (1 - ease(t, 8.6, 9.5)), BIRD, .8 * Math.sin(a * 7 + k)]; })] };
}, cues: [
  ...[1, 4, 7, 10].map(k => [k, (s, at) => { s.air(at, 2.8, 420, 640, .15); s.air(at + 1.3, 2.2, 900, 500, .05); }]), [2.9, (s, at) => { s.blip(at, 1300, 900, .22, .03); s.blip(at + .32, 1250, 850, .26, .028); }], [3.9, (s, at) => s.air(at, 1.8, 700, 1300, .09)],
  [4.9, (s, at) => { s.blip(at, 1200, 820, .25, .022); s.blip(at + .4, 1150, 800, .25, .02); }], [6.6, (s, at) => [1, 3 / 2, 2, 5 / 2].forEach((r, i) => s.pluck(r, at + i * .34, .06, 2.8))], [11.4, (s, at) => [3, 5 / 2, 2, 3 / 2, 1].forEach((r, i) => s.pluck(r, at + i * .42, .05, 2.8))]
] };

// The water boils, the lid dances, and tea is served.
const Teapot = { length: 13, calm: 1.2, pose(t) {
  const boil = during(t, .9, 2.6, 3.4, 3.9), pour = during(t, 5, 6, 8.2, 9), bow = .56 * pour, move = [.06 * ease(t, 4.2, 5) + .012 * boil * Math.sin(t * 50), .3 * ease(t, 4.2, 5) * (1 - ease(t, 9, 9.8)) + .01 * boil * Math.sin(t * 43)], pivot = [.1, 2.5];
  const place = (x, y) => { const c = Math.cos(bow), s = Math.sin(bow), u = x - pivot[0], v = y - pivot[1]; return [pivot[0] + move[0] + c * u - s * v, pivot[1] + move[1] + s * u + c * v]; };
  const hop = boil * .11 * Math.abs(Math.sin(t * 13)), lift = place(.04, 3.18), [tx, ty] = place(-1.33, 3.17), cx = -1.5 - 2.6 * (1 - ease(t, 3.9, 4.9)), top = 1.72, flow = during(t, 5.9, 6.1, 8, 8.3), base = { pivot, turn: [bow, 0], move };
  const steam = (n, t0, t1, x, y, seed, drift) => times(n, k => { const born = t0 + (t1 - t0) * k / n, a = t - born; if (a < 0 || a > 1.8) return null; const r = .05 + .1 * a; return [x + drift * a + .07 * Math.sin(a * 4 + k + seed), y + .5 * a, r, r * 1.1, .7 * ease(a, 0, .2) * (1 - ease(a, .5, 1.8)), SMOKE]; });
  return { outline: 1 - ease(t, .3, .8), parts: [{ ...base, box: [-1.6, 1.55, 1.7, 3.18] }, { ...base, box: [-1.6, 3.17, -.55, 3.3] },
      { box: [-.5, 3.17, .65, 3.65], pivot: [.04, 3.18], turn: [bow + .1 * boil * Math.sin(t * 13), 0], move: [lift[0] - .04, lift[1] - 3.18 + hop] }],
    dots: [...steam(26, .9, 3.6, -1.42, 3.25, 0, -.28), ...(t > 3.9 ? [[cx, top - .29, -.46, .32, 1, CUP]] : []), ...steam(24, 7, 11.2, -1.41, top + .05, 9, .02),
      ...(flow > .01 ? times(26, k => { const f = (k / 26 + t * 2.4) % 1, end = top - .3, y = ty - (ty - end) * f * (.4 + .6 * f), w = .05 * flow * (1 - .3 * f); return [tx - .06 * Math.sqrt(f), y, w, .085, 1, DROP]; }) : [])] };
}, cues: [
  [.9, (s, at) => s.air(at, 2.9, 1800, 3400, .07)], [2, (s, at) => s.blip(at, 880, 1500, 1.7, .03)], ...times(10, k => [1.9 + k * .19, (s, at) => s.pluck(6 + k % 2, at, .018 + .002 * k, .18)]), [4.7, (s, at) => { s.pluck(8, at, .035, .4); s.thump(at, .05); }],
  [5.9, (s, at) => s.air(at, 2.5, 700, 1300, .09)], ...times(18, k => [6 + k * .13, (s, at) => s.blip(at, 260 + 22 * k + 60 * rand(k), 420 + 34 * k, .09, .05)]), [8.5, (s, at) => { s.blip(at, 700, 1200, .08, .06); s.blip(at + .35, 760, 1300, .07, .04); }],
  [9.8, (s, at) => { s.thump(at, .13); s.pluck(7, at + .02, .02, .3); }], [10.4, (s, at) => [2, 5 / 2, 3].forEach((r, i) => s.pluck(r, at + i * .2, .06, 1.8))]
] };

// The lamp fails, the bulb takes over, and the mushroom likes it.
const BulbMushroom = { length: 13, calm: 6, pose(t) {
  const out = Math.max(.5 * bump(t, 1.05, .09), ease(t, 1.4, 1.7)), cut = during(t, 8.7, 8.74, 8.86, 8.9) + during(t, 9.02, 9.05, 9.2, 9.24), on = Math.min(1, .7 * bump(t, 2.3, .07) + .8 * bump(t, 2.6, .09) + ease(t, 2.95, 3.05)) * (1 - .85 * cut);
  const like = ease(t, 3.6, 4.6), jump = Math.max(0, t - 9.05), up = Math.max(0, 1.9 * jump - 5 * jump * jump), land = during(t, 9.42, 9.5, 9.52, 9.75), squash = .13 * land + .035 * like * Math.sin(t * 3.4) * (1 - during(t, 8.7, 9, 9.6, 10)), glow = on * (1 + .03 * Math.sin(t * 9));
  return { outline: 1 - ease(t, .3, .9), dark: .86 * out, gleam: 1, parts: [
    { of: 0, box: [-2.7, 2.03, -.8, 3.9], lit: on, tidy: on }, { of: 0, box: [-2.7, 1.45, -.8, 2.04] },
    { of: 1, box: [.6, 1.45, 2.9, 3.9], pivot: [1.75, 1.57], sway: [-.2 * like - .06 * like * Math.sin(t * 1.7), 1.7, 2], scale: [1 + squash * .8, 1 - squash], move: [0, up] }],
    dots: [[-1.75, 2.9, 4.8, 3.6, .55 * glow, GLOW], ...times(46, k => { const born = 4.6 + k * .13, a = t - born; if (a < 0 || a > 3) return null; const r = .055 + .05 * rand(k); return [.75 + 2 * rand(k + 5) + .15 * Math.sin(a * 2 + k) - .28 * a, 1.9 + 1.5 * rand(k + 9) + .2 * a, r, r, .95 * on * ease(a, 0, .4) * (1 - ease(a, 1.8, 3)), GLOW]; })] };
}, cues: [
  [1, (s, at) => s.thump(at, .05)], [1.4, (s, at) => s.thump(at, .13)], ...[2.25, 2.55].map(k => [k, (s, at) => s.air(at, .1, 3000, 3600, .09)]), [2.95, (s, at) => { s.thump(at, .06); s.pluck(2, at, .09, 2.6); s.pluck(3, at + .08, .06, 2.6); s.pluck(5, at + .16, .03, 2); }],
  ...[1, 3 / 2, 2, 5 / 2, 2, 3 / 2, 2, 3].map((r, i) => [4.6 + i * .46, (s, at) => s.pluck(r, at, .05, 1.5)]), [8.7, (s, at) => { s.air(at, .15, 3200, 3800, .09); s.air(at + .33, .15, 3200, 3800, .09); }], [9.05, (s, at) => s.blip(at, 330, 780, .2, .07)], [9.43, (s, at) => s.thump(at, .16)],
  [10.4, (s, at) => [3, 5 / 2, 2, 1].forEach((r, i) => s.pluck(r, at + i * .32, .05, 2.4))]
] };

window.workshopActs = { House, Fish, Key, Cat, Sailboat, Whale, Teapot, 'Light bulb and mushroom': BulbMushroom, 'Tree and rocket': TreeRocket, 'Star and moon': StarMoon };
}
