// Shadow Workshop. Plain WebGL 2, no library.
//
// Every picture on the wall was cut into fragments. Each fragment was pushed toward the lamp, along the lamp's own rays,
// to a depth of its own. Seen from that one lamp position the shadows join up; from anywhere else they scatter.
//
// The lamp is a small disc, not a point. Its shadow is the mean of 64 hard shadows, one per point of the disc:
// a fragment far from the wall gets a wider penumbra than one close to it.
{
const $ = id => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const WALL = [10, 5.6];            // size of the wall in meters; x from -5 to 5, y from 0
const MAP = [1280, 716];           // resolution of the shadow on the wall
const SAMPLES = 64, RADIUS = 0.03; // points on the lamp, radius of the lamp in meters
const AXIS = 3;                    // depth of the axis the fragments turn around
const COLORS = [[.78, .30, .13], [.20, .30, .39], [.86, .74, .55], [.62, .42, .14], [.80, .72, .62]];

const start = gl ? fetch('levels.json').then(r => r.json()).then(main) : Promise.reject(new Error('no WebGL 2'));
start.catch(e => { console.error(e); $('say').textContent = gl ? 'The levels could not be loaded. Reload the page to try again.' : 'This game needs WebGL 2, which this browser does not offer.'; });

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'position'); gl.bindAttribLocation(p, 1, 'normal'); gl.bindAttribLocation(p, 2, 'color');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
    const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n);
  }
  return { p, u };
}

const TURN = `uniform float yaw;
vec3 turn(vec3 p){ float s = sin(yaw), c = cos(yaw); p.z -= ${AXIS}.0; return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x + ${AXIS}.0); }
`;
// One picture element of the plaster wall, floor reflection included.
const ROOM = `uniform vec3 lamp; uniform sampler2D shadow; uniform float glow; uniform float power;
float seen(vec2 p){ vec2 uv = vec2(p.x / ${WALL[0]}.0 + .5, p.y / ${WALL[1]}); vec2 t = 1. / vec2(textureSize(shadow, 0));
  float s = 0.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(shadow, uv + vec2(i, j) * t).r; return 1. - s / 9.; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
const vec3 WARM = vec3(1., .72, .42);
vec3 wall(vec2 p, float s){
  float d2 = dot(vec3(p, 0) - lamp, vec3(p, 0) - lamp), e = power * 1.25 * lamp.z * lamp.z / (d2 * d2); e *= pow(lamp.z * lamp.z / d2, 1.4); // the shade narrows the beam
  float grain = .93 + .07 * noise(p * vec2(9., 7.)) + .03 * noise(p * 60.);
  vec3 albedo = vec3(.80, .70, .59) * grain * (p.y < .16 ? .72 : 1.) * (abs(p.y - .16) < .012 ? .5 : 1.);
  return albedo * (WARM * e * s + vec3(.022, .024, .034) + WARM * .018 * power / 26.);
}
vec3 show(vec3 c){ c = c / (1. + max(c.r, max(c.g, c.b)) * .55); return pow(c, vec3(1. / 2.2)) + (hash(gl_FragCoord.xy) - .5) / 255.; }
`;
const VP = 'uniform mat4 vp;\n';

function main(levels) {
  const shadowPass = program(`in vec3 position; uniform vec3 lamp; uniform vec2 points[${SAMPLES}]; uniform int first; flat out int sampleId;
${TURN}void main(){ vec3 p = turn(position), l = lamp + vec3(points[gl_InstanceID + first] , 0.); vec2 w = l.xy + (p.xy - l.xy) * l.z / (l.z - p.z);
  sampleId = gl_InstanceID; gl_Position = vec4(w.x / ${WALL[0] / 2}.0, w.y / ${WALL[1]} * 2. - 1., 0, 1); }`,
  `flat in int sampleId; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; layout(location=3) out vec4 d;
void main(){ ivec4 i = ivec4(0, 1, 2, 3); a = vec4(equal(i, ivec4(sampleId))); b = vec4(equal(i + 4, ivec4(sampleId))); c = vec4(equal(i + 8, ivec4(sampleId))); d = vec4(equal(i + 12, ivec4(sampleId))); }`);
  const sum = program(`void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`,
  `uniform sampler2D a, b, c, d; out vec4 o; void main(){ ivec2 p = ivec2(gl_FragCoord.xy); vec4 one = vec4(1);
  o = vec4((dot(texelFetch(a, p, 0), one) + dot(texelFetch(b, p, 0), one) + dot(texelFetch(c, p, 0), one) + dot(texelFetch(d, p, 0), one)) / ${SAMPLES}.); }`);
  const room = program(`in vec3 position; out vec3 w; ${VP}void main(){ w = position; gl_Position = vp * vec4(position, 1); }`,
  `in vec3 w; uniform vec3 eye; out vec4 o; ${ROOM}
void main(){ vec3 c;
  if (w.z < .001) { float s = seen(w.xy); c = wall(w.xy, s); c += (1. - s) * glow * vec3(.55, .16, .05); }
  else { // dark polished floor: a little of the lamp, and the wall mirrored in it
    vec3 l = lamp - w; float d2 = dot(l, l); float behind = smoothstep(.15, -.5, w.z - lamp.z);
    float plank = .85 + .15 * noise(vec2(floor(w.x * 5.) * 7., w.z * 2.)); plank *= smoothstep(0., .03, abs(fract(w.x * 5.) - .5) * 2. > .97 ? 0. : 1.) * .3 + .7;
    c = vec3(.17, .085, .045) * plank * (WARM * power * .5 * l.y / pow(d2, 1.5) * behind + vec3(.03));
    vec3 r = w - eye; float k = w.z / -r.z; vec2 m = vec2(w.x + r.x * k, -r.y * k); float f = .06 + .5 * pow(1. - abs(normalize(r).y), 3.);
    float s = 0.; for (int i = -2; i <= 2; i++) s += seen(m + vec2(float(i) * .035 * k, 0.)); 
    c += wall(m, s / 5.) * f * smoothstep(3.4, .2, m.y); }
  o = vec4(show(c), 1); }`);
  const solid = program(`in vec3 position, normal, color; out vec3 w, n, k; ${VP}${TURN}uniform float turned;
void main(){ w = turned > .5 ? turn(position) : position; n = turned > .5 ? turn(normal + vec3(0, 0, ${AXIS})) - vec3(0, 0, ${AXIS}) : normal; k = color; gl_Position = vp * vec4(w, 1); }`,
  `in vec3 w, n, k; uniform vec3 eye; out vec4 o; ${ROOM}
void main(){ vec3 l = lamp - w, N = normalize(n); if (!gl_FrontFacing) N = -N; float d2 = dot(l, l); vec3 L = l / sqrt(d2);
  float front = smoothstep(-.05, .2, L.z); // the lamp shines toward the wall
  vec3 c = k * (WARM * power * .085 * max(dot(N, L), 0.) / (.25 + d2) * front * 3. + vec3(.03, .034, .048) + WARM * .02);
  vec3 H = normalize(L + normalize(eye - w)); c += WARM * pow(max(dot(N, H), 0.), 60.) * .5 * front; o = vec4(show(c), 1); }`);
  const flat = program(`in vec3 position, normal; out vec2 q; ${VP}void main(){ q = normal.xy; gl_Position = vp * vec4(position, 1); }`,
  `in vec2 q; uniform vec4 ink; uniform float soft; out vec4 o; void main(){ float r = length(q); float a = soft > .5 ? pow(max(1. - r, 0.), 2.6) : 1.; o = vec4(ink.rgb * ink.a * a, soft > .5 ? 0. : ink.a); }`);

  // ---- geometry
  const mesh = () => ({ vao: gl.createVertexArray(), vbo: gl.createBuffer(), n: 0 });
  const fill = (m, data, usage = gl.STATIC_DRAW) => {
    gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), usage);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); }
    m.n = data.length / 9;
  };
  const quad = (out, a, b, c, d, n, k = [1, 1, 1]) => { for (const p of [a, b, c, a, c, d]) out.push(...p, ...n, ...k); };
  const box = (out, x0, y0, z0, x1, y1, z1, k) => {
    quad(out, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], k); quad(out, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], k);
    quad(out, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], k); quad(out, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], k);
    quad(out, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], k); quad(out, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], k);
  };
  const pieces = mesh(), outline = mesh(), roomMesh = mesh(), lampMesh = mesh(), halo = mesh();
  { const v = []; quad(v, [-7, 0, 0], [7, 0, 0], [7, 6.5, 0], [-7, 6.5, 0], [0, 0, 1]); quad(v, [-7, 0, .002], [7, 0, .002], [7, 0, 11], [-7, 0, 11], [0, 1, 0]); fill(roomMesh, v); }

  const points = new Float32Array(SAMPLES * 2);
  for (let i = 0; i < SAMPLES; i++) { const r = RADIUS * Math.sqrt((i + .5) / SAMPLES), a = i * 2.399963; points[2 * i] = r * Math.cos(a); points[2 * i + 1] = r * Math.sin(a); }

  // ---- render targets
  const texture = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ...MAP);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const target = ts => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return f; };
  const hard = [0, 1, 2, 3].map(texture), hardFrame = target(hard), softTexture = texture(), softFrame = target([softTexture]);
  const none = gl.createVertexArray();

  // ---- state
  const SAVE = 'tetrakis-shadow-workshop';
  let done = new Set(); try { done = new Set(JSON.parse(localStorage.getItem(SAVE)) || []); } catch {}
  let index = 0, level, lamp, yaw = 0, found, slide = null, hold = 0, glow = 0, dirty = true, playing = true, last = 0;
  const rad = d => d * Math.PI / 180;

  function open(i) {
    index = i; level = levels[i]; const s = level.S[0], f = level.free;
    lamp = [level.start[0], f.includes('y') ? level.start[1] : s[1], f.includes('z') ? level.start[2] : s[2]];
    yaw = level.yaw || 0; found = new Set(); slide = null; hold = 0; glow = 0; playing = true;
    const v = [];
    level.plates.forEach(([z, thick, tri, rings], j) => {
      const back = z - thick, at = (x, y, d) => { const k = (s[2] - d) / s[2]; return [s[0] + (x - s[0]) * k, s[1] + (y - s[1]) * k, d]; }, k = COLORS[(j * 7 + i) % COLORS.length];
      for (const d of thick ? [z, back] : [z]) for (let t = 0; t < tri.length; t += 6) { const p = [0, 2, 4].map(o => at(tri[t + o], tri[t + o + 1], d)); if (d === back && thick) p.reverse(); for (const q of p) v.push(...q, 0, 0, d === z ? 1 : -1, ...k); }
      if (thick) for (const r of rings) r.forEach((a, m) => { const b = r[(m + 1) % r.length], n = [b[1] - a[1], a[0] - b[0]], l = Math.hypot(...n) || 1; quad(v, at(...a, back), at(...b, back), at(...b, z), at(...a, z), [n[0] / l, n[1] / l, 0], k); });
    });
    fill(pieces, v); drawOutline(); ui(); dirty = true;
  }
  function drawOutline() {
    const v = [], W = .011;
    level.out.forEach((rings, i) => {
      if (level.hide && !found.has(i)) return;
      for (const r of rings) {
        let along = 0; const total = r.reduce((s, a, m) => s + Math.hypot(r[(m + 1) % r.length][0] - a[0], r[(m + 1) % r.length][1] - a[1]), 0), step = total / Math.max(6, Math.round(total / .11));
        r.forEach((a, m) => { const b = r[(m + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) return; const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1] * W, u[0] * W];
          for (let t = 0; t < l - 1e-9;) { const phase = (along + t) % step, on = phase < step * .6, len = Math.min(l - t, (on ? step * .6 : step) - phase + 1e-6), p = [a[0] + u[0] * t, a[1] + u[1] * t], q = [a[0] + u[0] * (t + len), a[1] + u[1] * (t + len)];
            if (on || found.has(i)) quad(v, [p[0] - n[0], p[1] - n[1], .004], [q[0] - n[0], q[1] - n[1], .004], [q[0] + n[0], q[1] + n[1], .004], [p[0] + n[0], p[1] + n[1], .004], [0, 0, 1]); t += len; }
          along += l; });
      }
    });
    fill(outline, v);
  }

  // ---- interface
  const HELP = ['Drag the lamp until the shadow fills the outline.', 'Now the lamp goes up and down too.', 'A key, in pieces.', 'You can bring the lamp closer: slider, mouse wheel or pinch.', 'Distance changes the size of the shadow.', 'Look for one fragment that fits, then follow the others.', 'These fragments turn. Set the lamp and the angle.', 'Two pictures, one set of fragments. Find both.', 'Two more, in the same fragments.', 'No outline this time. Two pictures are hiding here.'];
  $('levels').innerHTML = levels.map((_, i) => `<li><button aria-label="Level ${i + 1}">${i + 1}</button></li>`).join('');
  const buttons = [...$('levels').querySelectorAll('button')]; buttons.forEach((b, i) => b.onclick = () => open(i));
  function ui() {
    buttons.forEach((b, i) => { b.classList.toggle('done', done.has(i)); i === index ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'); });
    $('fz').hidden = !level.free.includes('z'); $('fr').hidden = level.yaw === undefined; $('z').value = -lamp[2] + 10.8; $('yaw').value = yaw;
    const all = found.size === level.S.length; $('won').hidden = !all; $('hint').hidden = all; $('say').hidden = all;
    $('say').textContent = found.size ? 'One found. The other is still in there.' : HELP[index];
    if (all) { $('what').textContent = level.name; const end = index === levels.length - 1;
      $('more').innerHTML = end ? 'That was the last one. I also make <a href="../area-lights.html">real lamps for Unity</a>.' : ''; $('next').textContent = end ? 'Play again' : 'Next'; }
  }
  $('next').onclick = () => { open((index + 1) % levels.length); canvas.focus(); };
  $('hint').onclick = () => { const s = nearest(true); if (!slide) glide([0, 1, 2].map(i => lamp[i] + (level.S[s][i] - lamp[i]) * .45), yaw * .55, null); };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function move(dx, dy, dz = 0) {
    if (slide || !playing) return; const f = level.free;
    if (f.includes('x')) lamp[0] = clamp(lamp[0] + dx, -2.7, 2.7); if (f.includes('y')) lamp[1] = clamp(lamp[1] + dy, .4, 2.1); if (f.includes('z')) lamp[2] = clamp(lamp[2] + dz, 4.4, 6.4);
    $('z').value = -lamp[2] + 10.8; dirty = true;
  }
  const fingers = new Map(); let pinch = 0;
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; };
  canvas.onpointerup = canvas.onpointercancel = e => { fingers.delete(e.pointerId); pinch = 0; };
  canvas.onpointermove = e => { const p = fingers.get(e.pointerId); if (!p) return; const q = [e.clientX, e.clientY], k = perPixel(); fingers.set(e.pointerId, q);
    if (fingers.size === 1) move((q[0] - p[0]) * k, (p[1] - q[1]) * k); else { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) move(0, 0, (pinch - d) * .006); pinch = d; } };
  canvas.addEventListener('wheel', e => { e.preventDefault(); move(0, 0, e.deltaY * .001); }, { passive: false });
  $('z').oninput = e => move(0, 0, 10.8 - e.target.value - lamp[2]);
  $('yaw').oninput = e => { if (!slide && playing) { yaw = +e.target.value; dirty = true; } };
  addEventListener('keydown', e => { if (e.target.matches('input')) return; const s = e.shiftKey ? .01 : .04, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s], '+': [0, 0, -s], '-': [0, 0, s] }[e.key]; if (d) { e.preventDefault(); move(...d); } });

  // ---- finding a picture
  const miss = i => Math.hypot(lamp[0] - level.S[i][0], lamp[1] - level.S[i][1], (lamp[2] - level.S[i][2]) * .45, rad(yaw) * 1.3);
  function nearest(open) { let b = -1; level.S.forEach((_, i) => { if (!(open && found.has(i)) && (b < 0 || miss(i) < miss(b))) b = i; }); return b; }
  function glide(to, toYaw, win) { slide = { from: [...lamp], to, fromYaw: yaw, toYaw, t: 0, win }; }
  function update(dt) {
    if (slide) {
      slide.t = calm ? 1 : Math.min(1, slide.t + dt / .55); const k = 1 - (1 - slide.t) ** 3;
      lamp = slide.from.map((a, i) => a + (slide.to[i] - a) * k); yaw = slide.fromYaw + (slide.toYaw - slide.fromYaw) * k; dirty = true;
      if (slide.t === 1) { const w = slide.win; slide = null; if (w !== null) { found.add(w); glow = 1; drawOutline(); if (found.size === level.S.length) { playing = false; done.add(index); try { localStorage.setItem(SAVE, JSON.stringify([...done])); } catch {} } } ui(); }
    } else if (playing) {
      const i = nearest(true), near = i >= 0 && miss(i) < .062; hold = near ? hold + dt : 0;
      if (hold > .22) glide([...level.S[i]], 0, i);
    }
    const rest = playing ? 0 : .35; if (Math.abs(glow - rest) > .002) { glow += (rest - glow) * Math.min(1, dt * 2.2); dirty = true; }
  }

  // ---- drawing
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  let eye = [0, 3.3, 10.6], fov = 1;
  function camera() {
    const a = canvas.width / canvas.height; // the whole picture stays in view on a phone held upright
    fov = Math.max(.285, .33 / a); eye = [calm ? 0 : lamp[0] * .05, 3.3, 10.6];
    const pitch = .19, c = Math.cos(pitch), s = Math.sin(pitch), n = .1, f = 40, y = 1 / fov;
    const proj = new Float32Array([y / a, 0, 0, 0, 0, y, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
    const view = new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, -eye[0], -c * eye[1] + s * eye[2], -s * eye[1] - c * eye[2], 1]);
    return mul(proj, view);
  }
  const perPixel = () => 2 * fov * (10.6 - lamp[2]) / canvas.clientHeight * .85;
  function lampGeometry() {
    const v = [], [x, y, z] = lamp, K = [.05, .035, .025], N = 28, R = .13, brass = [.55, .36, .12];
    box(v, x - .012, 0, z + .03, x + .012, y, z + .054, K);
    for (let i = 0; i < N; i++) { const a = [i, i + 1].map(j => [Math.cos(j / N * 2 * Math.PI), Math.sin(j / N * 2 * Math.PI)]), [p, q] = a;
      const at = (u, r, d) => [x + u[0] * r, y + u[1] * r, z + d], fl = (u, r) => [x + u[0] * r, .02, z + .04 + u[1] * r];
      for (const w of [at(p, 0, .07), at(p, R * .8, .07), at(q, R * .8, .07)]) v.push(...w, 0, 0, 1, ...K);
      quad(v, at(p, R * .8, .07), at(p, R, 0), at(q, R, 0), at(q, R * .8, .07), [p[0], p[1], .5], K);
      for (const w of [fl(p, 0), fl(q, .2), fl(p, .2)]) v.push(...w, 0, 1, 0, ...K);
      quad(v, at(p, R, 0), at(p, R * 1.04, -.02), at(q, R * 1.04, -.02), at(q, R, 0), [p[0], p[1], 0], brass); }
    fill(lampMesh, v, gl.DYNAMIC_DRAW);
    const h = [], g = (r, d) => quadUV(h, x, y, z + d, r); g(.75, -.1); fill(halo, h, gl.DYNAMIC_DRAW);
  }
  const quadUV = (o, x, y, z, r) => { const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (const i of [0, 1, 2, 0, 2, 3]) o.push(x + c[i][0] * r, y + c[i][1] * r, z, ...c[i], 0, 1, 1, 1); };

  function castShadow() {
    gl.viewport(0, 0, ...MAP); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, softFrame); gl.clear(gl.COLOR_BUFFER_BIT);
    for (let first = 0; first < SAMPLES; first += 16) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, hardFrame); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(shadowPass.p); gl.uniform3fv(shadowPass.u.lamp, lamp); gl.uniform2fv(shadowPass.u.points, points); gl.uniform1i(shadowPass.u.first, first); gl.uniform1f(shadowPass.u.yaw, rad(yaw));
      gl.bindVertexArray(pieces.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, pieces.n, 16);
      gl.bindFramebuffer(gl.FRAMEBUFFER, softFrame); gl.blendEquation(gl.FUNC_ADD); gl.useProgram(sum.p); gl.bindVertexArray(none);
      hard.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(sum.u['abcd'[i]], i); });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    hard.forEach((_, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); });
  }
  function draw() {
    castShadow(); lampGeometry(); const vp = camera();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.clearColor(.03, .02, .015, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, softTexture);
    const use = s => { gl.useProgram(s.p); const u = s.u; gl.uniformMatrix4fv(u.vp, false, vp); if (u.lamp) gl.uniform3fv(u.lamp, lamp); if (u.eye) gl.uniform3fv(u.eye, eye); if (u.shadow) gl.uniform1i(u.shadow, 0); if (u.power) gl.uniform1f(u.power, 26); if (u.glow) gl.uniform1f(u.glow, glow); return u; };
    use(room); gl.bindVertexArray(roomMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, roomMesh.n);
    let u = use(flat); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u.soft, 0); gl.uniform4f(u.ink, 1, .72 , .5, .62); gl.depthMask(false);
    if (outline.n) { gl.bindVertexArray(outline.vao); gl.drawArrays(gl.TRIANGLES, 0, outline.n); } gl.depthMask(true); gl.disable(gl.BLEND);
    u = use(solid); gl.uniform1f(u.yaw, rad(yaw)); gl.uniform1f(u.turned, 1); gl.bindVertexArray(pieces.vao); gl.drawArrays(gl.TRIANGLES, 0, pieces.n);
    gl.uniform1f(u.turned, 0); gl.bindVertexArray(lampMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, lampMesh.n);
    u = use(flat); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.uniform1f(u.soft, 1); gl.uniform4f(u.ink, 1, .55, .22, .75); gl.bindVertexArray(halo.vao); gl.drawArrays(gl.TRIANGLES, 0, halo.n); gl.depthMask(true);
  }
  new ResizeObserver(() => { const r = Math.min(devicePixelRatio, 2); canvas.width = canvas.clientWidth * r; canvas.height = canvas.clientHeight * r; dirty = true; }).observe(canvas);
  canvas.addEventListener('webglcontextlost', () => location.reload());
  function frame(t) { const dt = Math.min(.05, (t - last) / 1000); last = t; update(dt); if (dirty && canvas.width) { dirty = false; draw(); } requestAnimationFrame(frame); }
  const next = levels.findIndex((_, i) => !done.has(i)); open(next < 0 ? 0 : next); requestAnimationFrame(frame);
  window.shadowWorkshop = { open, set: (l, y = 0) => { lamp = [...l]; yaw = y; dirty = true; }, get state() { return { index, found: [...found], done: [...done], lamp, yaw, start: level.start, S: level.S, name: level.name }; } }; // used by the tests
}
}
