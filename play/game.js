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
const sound = window.workshopSound, acts = window.workshopActs;
// Filming: index.html?clip shows the room alone, ?clip=9:16 in that shape. The room stays dark until the space bar is pressed.
// Space: light up, then the lamp finds the picture by itself, then the next level. 1 to 8: a level. Enter: the next one.
// M: the whole film, 23 seconds with its cuts and titles, after one second of black.
const clip = new URLSearchParams(location.search).get('clip');
if (clip !== null) { document.body.classList.add('clip'); const r = /^(\d+):(\d+)$/.exec(clip); if (r && +r[1] && +r[2]) document.body.style.setProperty('--shape', r[1] / r[2]); }
const calm = clip === null && matchMedia('(prefers-reduced-motion: reduce)').matches;
const WALL = [10, 5.6];            // size of the wall in meters; x from -5 to 5, y from 0
const MAP = [1280, 716];           // resolution of the shadow on the wall
const SAMPLES = 64, RADIUS = 0.03; // points on the lamp, radius of the lamp in meters
const AXIS = 3;                    // depth of the axis the fragments turn around
const PITCH = .19, EYE = [3.4, 14]; // tilt of the camera, its height and its distance from the wall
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
// A level begins in the dark: the lamp lights up, then the fragments come down one after the other, the lowest first.
// The red of a fragment also holds its turn: red + 2 * turn.
const ENTER = { first: .35, spread: .95, fall: .75, end: 2.05 };
const FALL = `uniform vec3 enter; // seconds since the start, seconds between two fragments, height they come from
vec3 fall(vec3 p, float red){ float i = floor(red / 2.), k = 1. - clamp((enter.x - ${ENTER.first} - i * enter.y) / ${ENTER.fall}, 0., 1.); k *= k * k; return p + vec3(sin(i * 2.4) * .5, enter.z, 0.) * k; }
`;
// One picture element of the plaster wall, floor reflection included.
const ROOM = `uniform vec3 sea; // level, strength and phase of the waves, as wide as the wall
uniform vec3 lamp; uniform sampler2D shadow; uniform float glow; uniform float power;
float seen(vec2 p){ vec2 uv = vec2(p.x / ${WALL[0]}.0 + .5, p.y / ${WALL[1]}); vec2 t = 1. / vec2(textureSize(shadow, 0));
  float s = 0.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(shadow, uv + vec2(i, j) * t).r;
  vec2 e = smoothstep(vec2(0), vec2(.04), uv) * smoothstep(vec2(0), vec2(.04), 1. - uv); s = s / 9. * e.x * (uv.y < .5 ? 1. : e.y); float top = sea.x + .055 * sin(p.x * 3.08 - sea.z); return 1. - max(s, sea.y * (1. - smoothstep(top - .03, top + .01, p.y))); } // no shadow is known past the edge of the map
uniform float gleam; // what shines in the picture: windows, a sun, a bulb
float shining(vec2 p){ vec2 uv = vec2(p.x / ${WALL[0]}.0 + .5, p.y / ${WALL[1]}), e = smoothstep(vec2(0), vec2(.2, .04), uv) * smoothstep(vec2(0), vec2(.2, .29), 1. - uv); return gleam * texture(shadow, uv).g * e.x * (uv.y < .5 ? 1. : e.y); }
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
  const shadowPass = program(`in vec3 position, color; uniform vec3 lamp; uniform vec2 points[${SAMPLES}]; uniform int first; flat out int sampleId;
${TURN}${FALL}void main(){ vec3 p = fall(turn(position), color.r), l = lamp + vec3(points[gl_InstanceID + first] , 0.); vec2 w = l.xy + (p.xy - l.xy) * l.z / (l.z - p.z);
  sampleId = gl_InstanceID; gl_Position = vec4(w.x / ${WALL[0] / 2}.0, w.y / ${WALL[1]} * 2. - 1., 0, 1); }`,
  `flat in int sampleId; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; layout(location=3) out vec4 d;
void main(){ ivec4 i = ivec4(0, 1, 2, 3); a = vec4(equal(i, ivec4(sampleId))); b = vec4(equal(i + 4, ivec4(sampleId))); c = vec4(equal(i + 8, ivec4(sampleId))); d = vec4(equal(i + 12, ivec4(sampleId))); }`);
  const sum = program(`void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`,
  `uniform sampler2D a, b, c, d; out vec4 o; void main(){ ivec2 p = ivec2(gl_FragCoord.xy); vec4 one = vec4(1);
  o = vec4((dot(texelFetch(a, p, 0), one) + dot(texelFetch(b, p, 0), one) + dot(texelFetch(c, p, 0), one) + dot(texelFetch(d, p, 0), one)) / ${SAMPLES}.); }`);
  const room = program(`in vec3 position; out vec3 w; ${VP}void main(){ w = position; gl_Position = vp * vec4(position, 1); }`,
  `in vec3 w; uniform vec3 eye; uniform float shine; out vec4 o; ${ROOM}
const vec3 GOLD = vec3(1.15, .86, .42); // the pictures, when they are the only light
void main(){ vec3 c;
  if (w.z < .001) { float s = seen(w.xy); c = wall(w.xy, s); c += (1. - s) * (glow * vec3(.55, .16, .05) + shine * GOLD) + s * shining(w.xy) * GOLD; }
  else { // dark polished floor: a little of the lamp, and the wall mirrored in it
    vec3 l = lamp - w; float d2 = dot(l, l); float behind = smoothstep(.15, -.5, w.z - lamp.z);
    float plank = .85 + .15 * noise(vec2(floor(w.x * 5.) * 7., w.z * 2.)); plank *= smoothstep(0., .03, abs(fract(w.x * 5.) - .5) * 2. > .97 ? 0. : 1.) * .3 + .7;
    c = vec3(.17, .085, .045) * plank * (WARM * power * .5 * l.y / pow(d2, 1.5) * behind + vec3(.03));
    vec3 r = w - eye; float k = w.z / -r.z; vec2 m = vec2(w.x + r.x * k, -r.y * k); float f = .06 + .5 * pow(1. - abs(normalize(r).y), 3.);
    float s = 0.; for (int i = -2; i <= 2; i++) s += seen(m + vec2(float(i) * .035 * k, 0.)); 
    c += (wall(m, s / 5.) + ((1. - s / 5.) * shine + s / 5. * shining(m)) * GOLD) * f * smoothstep(3.4, .2, m.y); }
  o = vec4(show(c), 1); }`);
  const solid = program(`in vec3 position, normal, color; out vec3 w, n, k; ${VP}${TURN}${FALL}uniform float turned;
void main(){ w = turned > .5 ? fall(turn(position), color.r) : position; n = turned > .5 ? turn(normal + vec3(0, 0, ${AXIS})) - vec3(0, 0, ${AXIS}) : normal; k = vec3(mod(color.r, 2.), color.gb); gl_Position = vp * vec4(w, 1); }`,
  `in vec3 w, n, k; uniform vec3 eye; out vec4 o; ${ROOM}
void main(){ vec3 l = lamp - w, N = normalize(n); if (!gl_FrontFacing) N = -N; float d2 = dot(l, l); vec3 L = l / sqrt(d2);
  float front = smoothstep(-.05, .2, L.z); // the lamp shines toward the wall
  vec3 c = k * (WARM * power * .085 * max(dot(N, L), 0.) / (.25 + d2) * front * 3. + vec3(.03, .034, .048) + WARM * .02);
  vec3 H = normalize(L + normalize(eye - w)); c += WARM * pow(max(dot(N, H), 0.), 60.) * .5 * front * power / 26.; o = vec4(show(c), 1); }`);
  const flat = program(`in vec3 position, normal; out vec2 q; ${VP}void main(){ q = normal.xy; gl_Position = vp * vec4(position, 1); }`,
  `in vec2 q; uniform vec4 ink; uniform float soft; out vec4 o; void main(){ float r = length(q); float a = soft > .5 ? pow(max(1. - r, 0.), 2.6) : 1.; o = vec4(ink.rgb * ink.a * a, soft > .5 ? 0. : ink.a); }`);

  // Once found, a shadow comes alive (see acts.js): a copy of it is redrawn, bent on a fine grid. Red holds the shadow, green the light.
  const COPY = `uniform sampler2D still; float copy(vec2 q){ return texture(still, vec2(q.x / ${WALL[0]}.0 + .5, q.y / ${WALL[1]})).r; }
`, PLACE = `gl_Position = vec4(p.x / ${WALL[0] / 2}.0, p.y / ${WALL[1]} * 2. - 1., 0, 1);`;
  const bend = program(`in vec3 position; out vec2 q; uniform vec4 box; uniform vec2 pivot, turn, move, scale; uniform vec3 sway, wave, jet;
void main(){ q = mix(box.xy, box.zw, position.xy); vec2 p = q; if (q.y > jet.y && abs(q.x - jet.x) < .55) p = jet.xy + (p - jet.xy) * vec2(min(jet.z, 1.), jet.z);
  p.y += wave.x * sin(q.x * wave.z - wave.y); float up = max((q.y - sway.y) / sway.z, 0.); p.x += sway.x * up * up;
  float a = turn.x + turn.y * (q.x - pivot.x); p = (p - pivot) * scale; p = pivot + move + vec2(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y); ${PLACE} }`,
  `in vec2 q; uniform vec4 lid; uniform float alpha, tidy, lit; uniform sampler2D neat; out vec4 o; ${COPY}
void main(){ float s = mix(copy(q), texture(neat, vec2(q.x / ${WALL[0]}.0 + .5, q.y / ${WALL[1]})).r, tidy); s = max(s, lid.w * (1. - smoothstep(.8, 1., length(q - lid.xy) / lid.z))) * alpha; o = vec4(s * (1. - lit), s * lit, 0, 0); }`);
  const spot = program(`in vec3 position, normal, color; out vec3 q3; out vec3 k; void main(){ q3 = normal; k = color; vec2 p = position.xy; ${PLACE} }`,
  `in vec3 q3; in vec3 k; out vec4 o;
float limb(vec2 p, vec2 a, vec2 b, float r){ p -= a; b -= a; return length(p - b * clamp(dot(p, b) / dot(b, b), 0., 1.)) - r; }
vec2 down(float a, float l){ return l * vec2(sin(a), -cos(a)); }
// Someone of .67 m, seen from the side, feet at 0. step: where they are in their stride. hello: 0 walking, 1 standing and waving.
float person(vec2 p, float step, float hello){
  float go = 1. - hello, d = 1e3; vec2 hip = vec2(0, .325 + .012 * go * cos(step * 2.)), neck = hip + vec2(.018 * go, .185);
  for (int i = 0; i < 2; i++) { float s = step + float(i) * 3.1416, swing = sin(s), side = float(i) * 2. - 1.;
    float thigh = mix(side * .16, .5 * swing, go), shin = thigh - go * (.12 + .95 * max(cos(s), 0.)) - hello * side * .1; vec2 knee = hip + down(thigh, .155), foot = knee + down(shin, .15);
    d = min(d, min(limb(p, hip, knee, .033), min(limb(p, knee, foot, .026), limb(p, foot, foot + .05 * vec2(cos(shin * .6), sin(shin * .6)), .018))));
    float wave = float(i) * hello, arm = mix(mix(side * .28, -.55 * swing, go), 1.75, wave), fore = mix(arm + .15 + .4 * go, 2.65 + .38 * sin(step), wave); vec2 top = neck - vec2(0, .012), elbow = top + down(arm, .115), hand = elbow + down(fore, .115);
    d = min(d, min(limb(p, top, elbow, .021), min(limb(p, elbow, hand, .017), length(p - hand) - .023))); }
  d = min(d, min(limb(p, hip, neck - vec2(0, .02), .05), limb(p, neck, neck + vec2(.004, .05), .02))); return min(d, length((p - neck - vec2(.012, .095)) / vec2(.95, 1.08)) - .066); }
void main(){ vec2 q = q3.xy; float d = length(q), a; // smoke, twinkling star, eye, drop, someone, bird, cup, then lights: glow, pane, sun
  if (k.y < .5) a = 1. - smoothstep(.15, 1., d);
  else if (k.y < 1.5) a = 1. - smoothstep(.4, 1., pow(pow(abs(q.x), .55) + pow(abs(q.y), .55), 1.82));
  else if (k.y < 2.5) a = (1. - smoothstep(.75, 1., d)) * smoothstep(.7, 1.1, length((q - vec2(k.z, 0)) / vec2(.36, .85)));
  else if (k.y < 3.5) a = 1. - smoothstep(.7, 1., d);
  else if (k.y < 4.5) a = 1. - smoothstep(-.004, .01, person(vec2(q.x * .26, q.y * .36 + .36), k.z, q3.z));
  else if (k.y < 5.5) a = (1. - smoothstep(.1, .22, abs(q.y - k.z * (sin(abs(q.x) * 2.4) - .4)) + .1 * abs(q.x))) * step(abs(q.x), .98);
  else if (k.y < 6.5) { float ring = length((q - vec2(.6, .3)) / vec2(.36, .46));
    a = max((1. - smoothstep(.95, 1., length((q - vec2(-.2, .85)) / vec2(.74, 1.7)))) * (1. - smoothstep(.82, .88, q.y)), (1. - smoothstep(.92, 1., ring)) * smoothstep(.56, .64, ring)); }
  else if (k.y < 7.5) a = pow(max(1. - d, 0.), 2.);
  else if (k.y < 8.5) { vec2 e = 1. - smoothstep(.9, 1., abs(q)); a = e.x * e.y * (1. - k.z * (1. - smoothstep(.06, .12, min(abs(q.x), abs(q.y))))); }
  else a = 1. - smoothstep(.94, 1., d);
  a *= k.x; o = k.y < 6.5 ? vec4(a, 0, 0, 0) : vec4(0, a, 0, 0); }`);
  // The cat bends in ways of its own. Its eyes are holes in the shadow.
  const puppet = program(`in vec3 position; out vec2 q; uniform float size, lean, paw, ear; uniform vec3 head, move; uniform vec2 tail;
vec2 spin(vec2 p, vec2 c, float a){ p -= c; return c + vec2(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y); }
void main(){ q = mix(vec2(-1., 1.25), vec2(1.65, 4.1), position.xy); vec2 p = q;
  float along = clamp((atan(q.y - 2.25, max(q.x - .72, .001)) + 1.571) / 2.9, 0., 1.);
  p = spin(p, vec2(.76, 1.72), -smoothstep(.72, .78, q.x) * along * tail.x * sin(tail.y - along * 1.6));
  p.x += ear * smoothstep(3.55, 3.85, q.y) * step(q.x, -.35);
  float h = smoothstep(2.76, 3.02, q.y) * (1. - smoothstep(.3, .6, q.x)); p = spin(p, vec2(-.28, 2.88), head.z * h) + head.xy * h;
  p.x -= paw * smoothstep(-.3, -.6, q.x) * (1. - smoothstep(1.76, 2., q.y));
  p = vec2(.1 + (p.x - .1) / sqrt(size), 1.5 + (p.y - 1.5) * size); p.x -= lean * (p.y - 1.5);
  p = spin(p, vec2(.1, 2.2), move.z) + move.xy; ${PLACE} }`,
  `in vec2 q; uniform vec2 eyes; out vec4 o; ${COPY}
float oval(vec2 p, vec2 r){ return 1. - smoothstep(.8, 1.15, length(p / r)); }
void main(){ vec2 e = vec2(abs(q.x + .35) - .165, q.y - 3.22); float open = max(eyes.x, .001), side = sign(q.x + .35);
  float eye = oval(e, vec2(.078, .088 * open)) * smoothstep(.05, .2, eyes.x), pupil = oval(e - vec2(eyes.y * side, 0.), vec2(.026, .07 * open));
  o = vec4(copy(q) * (1. - eye * (1. - pupil))); }`);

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
  const pieces = mesh(), outline = mesh(), roomMesh = mesh(), lampMesh = mesh(), halo = mesh(), sheet = mesh(), dots = mesh();
  { const v = [], N = 64, at = (i, j) => [i / N, j / N, 0]; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) quad(v, at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), [0, 0, 1]); fill(sheet, v); }
  { const v = []; quad(v, [-250, 0, 0], [250, 0, 0], [250, 90, 0], [-250, 90, 0], [0, 0, 1]); quad(v, [-250, 0, .002], [250, 0, .002], [250, 0, 30], [-250, 0, 30], [0, 1, 0]); fill(roomMesh, v); }

  const points = new Float32Array(SAMPLES * 2);
  for (let i = 0; i < SAMPLES; i++) { const r = RADIUS * Math.sqrt((i + .5) / SAMPLES), a = i * 2.399963; points[2 * i] = r * Math.cos(a); points[2 * i + 1] = r * Math.sin(a); }

  // ---- render targets
  const texture = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ...MAP);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const target = ts => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return f; };
  const hard = [0, 1, 2, 3].map(texture), hardFrame = target(hard), softTexture = texture(), softFrame = target([softTexture]), still = texture(), neat = texture();
  const none = gl.createVertexArray();

  // ---- state
  const SAVE = 'tetrakis-shadow-workshop';
  const FORMER = ['House', 'Fish', 'Key', 'Cat', 'Sailboat', 'Whale', 'Teapot', 'Tree and rocket', 'Light bulb and mushroom', 'Star and moon']; // progress used to be saved as numbers in this list
  let done = new Set(); if (clip === null) try { done = new Set((JSON.parse(localStorage.getItem(SAVE)) || []).map(n => FORMER[n] || n)); } catch {}
  let index = 0, level, lamp, yaw = 0, found, slide = null, hold = 0, glow = 0, limits, picture, act = null, latest = 0, before = '', dirty = true, playing = true, last = 0, enter = 0, arrival = [], waiting = clip !== null, pilot = 0;
  const rad = d => d * Math.PI / 180;

  function open(i) {
    index = i; level = levels[i]; const s = level.S[0], f = level.free;
    lamp = [level.start[0], f.includes('y') ? level.start[1] : s[1], f.includes('z') ? level.start[2] : s[2]];
    yaw = level.yaw || 0; found = new Set(); slide = null; hold = 0; glow = 0; playing = true; act = null; before = ''; pilot = 0; setLimits(); sound.key(i); enter = calm ? ENTER.end : 0;
    build(); drawOutline(); ui(); dirty = true;
  }
  // The fragments. Their sides follow the rays of the lamp, so their thickness never shows in the picture.
  // Fragments shared by two pictures have two lamps to obey: they cast the shadow of their front face, and the rest is only drawn.
  function build() {
    const s = level.S[0], v = [], rest = [], low = level.plates.map(p => Math.min(...p[3].flat().map(q => q[1]))), order = low.map((_, j) => j).sort((a, b) => low[a] - low[b]), turn = []; order.forEach((j, i) => { turn[j] = i; });
    level.plates.forEach(([z, thin, tri, rings], j) => {
      const thick = thin ? thin * 4 : .05, back = z - thick, c = COLORS[(j * 7 + index) % COLORS.length], k = [c[0] + 2 * turn[j], c[1], c[2]], o = thin ? v : rest;
      const at = (x, y, d) => { const k = (s[2] - d) / s[2], e = thin ? k : (s[2] - z) / s[2]; return [s[0] + (x - s[0]) * e, s[1] + (y - s[1]) * e, d]; };
      for (const d of [z, back]) for (let t = 0; t < tri.length; t += 6) { const p = [0, 2, 4].map(o => at(tri[t + o], tri[t + o + 1], d)); if (d === back) p.reverse(); for (const q of p) (d === z ? v : o).push(...q, 0, 0, d === z ? 1 : -1, ...k); }
      for (const r of rings) r.forEach((a, m) => { const b = r[(m + 1) % r.length], n = [b[1] - a[1], a[0] - b[0]], l = Math.hypot(...n) || 1; quad(o, at(...a, back), at(...b, back), at(...b, z), at(...a, z), [n[0] / l, n[1] / l, 0], k); });
    });
    const cast = v.length / 9; for (const x of rest) v.push(x); fill(pieces, v); pieces.cast = cast; pieces.gap = ENTER.spread / level.plates.length;
    // The lamp clicks on, then up to eight soft notes follow the fragments down.
    const notes = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2], n = Math.min(notes.length, level.plates.length);
    arrival = [[.1, (s, at) => s.blip(at, 1500, 900, .03, .05)], ...notes.slice(0, n).map((f, i) => [ENTER.first + ENTER.spread * i / n + ENTER.fall * .55, (s, at) => s.pluck(f, at, .05, .9)])];
  }
  // Where the lamp may go, and the box of the picture. The camera keeps both on screen.
  function setLimits() {
    const all = [level.start, ...level.S], f = level.free, X = Math.min(2.7, Math.max(...all.map(p => Math.abs(p[0]))) + .3), ys = all.map(p => p[1]);
    limits = [[-X, X], f.includes('y') ? [Math.min(...ys) - .25, Math.max(...ys) + .5] : [lamp[1], lamp[1]], f.includes('z') ? [4.4, 6.4] : [lamp[2], lamp[2]]];
    const p = level.out.flat(2), xs = p.map(q => q[0]); picture = [Math.min(...xs) - .1, Math.max(...xs) + .1, Math.max(...p.map(q => q[1])) + .1];
  }
  // The line around a picture, drawn only once the picture is found.
  function drawOutline() {
    const v = [], W = .011;
    for (const i of found) for (const r of level.out[i]) r.forEach((a, m) => {
      const b = r[(m + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) return; const x = -(b[1] - a[1]) / l * W, y = (b[0] - a[0]) / l * W;
      quad(v, [a[0] - x, a[1] - y, .004], [b[0] - x, b[1] - y, .004], [b[0] + x, b[1] + y, .004], [a[0] + x, a[1] + y, .004], [0, 0, 1]);
    });
    fill(outline, v);
  }

  // ---- interface
  const HELP = ['Something hides in these fragments. Drag the lamp until their shadow draws it.', 'Now the lamp goes up and down too.', 'You can bring the lamp closer: slider, mouse wheel or pinch.', 'Far from the answer, a shadow means nothing. Keep moving.', 'Look for two shadows that fit together, then follow the others.', 'These fragments turn. Set the lamp and the angle.', 'Two pictures, one set of fragments. Find both.', 'The last two pictures. Good night.'];
  // What each level lets you see about shadows, said once the picture is found.
  const LEARNED = {
    House: 'Light travels straight: lamp to the right, shadow to the left.',
    Fish: 'Low lamp, high shadow. That is why shadows grow long at sunset.',
    Cat: 'The closer a thing is to the lamp, the bigger its shadow.',
    Sailboat: 'Far from the wall, shadows get soft edges: a lamp is not a single point.',
    Whale: 'A shadow is flat: these pieces never touch, they only look joined.',
    Teapot: 'Turn a thing and its shadow changes. One shadow never tells it all.',
    'Tree and rocket': 'One set of fragments, two places for the lamp, two pictures.',
    'Star and moon': 'Night is the Earth’s shadow. I also make <a href="../area-lights.html">real lamps for Unity</a>.' };
  $('levels').innerHTML = levels.map((_, i) => `<li><button aria-label="Level ${i + 1}">${i + 1}</button></li>`).join('');
  // The collection: a picture that was found takes the place of the number of its level. Two pictures stand side by side.
  function badge(l) {
    let x = 0, high = 0, d = '';
    for (const rings of l.out) { const all = rings.flat(), left = Math.min(...all.map(p => p[0])), right = Math.max(...all.map(p => p[0])), low = Math.min(...all.map(p => p[1])), top = Math.max(...all.map(p => p[1]));
      d += rings.map(r => 'M' + r.map(p => (x + p[0] - left).toFixed(2) + ' ' + (top - p[1]).toFixed(2)).join('L') + 'Z').join(''); x += right - left + .25; high = Math.max(high, top - low); }
    return `<svg viewBox="0 0 ${(x - .25).toFixed(2)} ${high.toFixed(2)}" aria-hidden="true"><path d="${d}"/></svg>`;
  }
  const buttons = [...$('levels').querySelectorAll('button')]; buttons.forEach((b, i) => b.onclick = () => { open(i); canvas.focus(); });
  function ui() {
    buttons.forEach((b, i) => { if (!done.has(levels[i].name)) { b.className = ''; b.textContent = i + 1; b.setAttribute('aria-label', `Level ${i + 1}`); } else if (!b.classList.contains('done')) { b.classList.add('done'); b.classList.toggle('new', !playing && i === index); b.innerHTML = badge(levels[i]); b.setAttribute('aria-label', `Level ${i + 1}, ${levels[i].name}`); } i === index ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'); });
    const all = found.size === level.S.length; $('fz').hidden = all || !level.free.includes('z'); $('fr').hidden = all || level.yaw === undefined; $('z').value = -lamp[2] + 10.8; $('yaw').value = yaw;
    $('won').hidden = !all; $('hint').hidden = all; $('say').hidden = all;
    $('say').textContent = found.size ? 'One found. The other is still in there.' : HELP[index];
    if (all) { $('what').textContent = level.name; $('more').innerHTML = LEARNED[level.name]; const end = index === levels.length - 1; $('next').textContent = end ? 'Play again' : 'Next'; }
  }
  $('next').onclick = () => {
    // Playing again with a full collection starts a new one: the pictures would give the answers away.
    if (clip === null && index === levels.length - 1 && levels.every(l => done.has(l.name))) { done.clear(); try { localStorage.removeItem(SAVE); } catch {} }
    open((index + 1) % levels.length); canvas.focus(); };
  $('hint').onclick = () => { const s = nearest(true); if (!slide) glide([0, 1, 2].map(i => lamp[i] + (level.S[s][i] - lamp[i]) * .45), yaw * .55, null); };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function move(dx, dy, dz = 0) {
    if (slide || !playing) return; const f = level.free;
    if (f.includes('x')) lamp[0] = clamp(lamp[0] + dx, ...limits[0]); if (f.includes('y')) lamp[1] = clamp(lamp[1] + dy, ...limits[1]); if (f.includes('z')) lamp[2] = clamp(lamp[2] + dz, ...limits[2]);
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
  addEventListener('keydown', e => { if (e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) return; // the shortcuts of the browser stay its own
    if (clip !== null && !e.repeat) { if (e.key === 'm' || e.key === 'M') return roll(true); if (montage && (e.key === ' ' || e.key === 'Enter' || e.key >= '1' && e.key <= '9')) roll(false); if (e.key === ' ') { e.preventDefault(); return film(); } if (e.key >= '1' && e.key <= String(levels.length)) { waiting = false; return open(e.key - 1); } if (e.key === 'Enter') { e.preventDefault(); waiting = false; return $('next').click(); } }
    if (e.key === 'Enter' && !playing && !e.target.matches('button, a')) { e.preventDefault(); $('next').click(); return; } const s = e.shiftKey ? .01 : .04, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s], '+': [0, 0, -s], '-': [0, 0, s] }[e.key]; if (d) { e.preventDefault(); move(...d); } });

  // ---- finding a picture
  const miss = i => Math.hypot(lamp[0] - level.S[i][0], lamp[1] - level.S[i][1], (lamp[2] - level.S[i][2]) * .45, rad(yaw) * 1.3);
  function nearest(open) { let b = -1; level.S.forEach((_, i) => { if (!(open && found.has(i)) && (b < 0 || miss(i) < miss(b))) b = i; }); return b; }
  function glide(to, toYaw, win) { slide = { from: [...lamp], to, fromYaw: yaw, toYaw, t: 0, win }; }
  const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  // The lamp finds the nearest picture by itself, with a detour, as a hand would.
  function wander() { const i = nearest(true); glide([...level.S[i]], 0, i); slide.time = found.size ? 4 : 6; }
  function film() {
    if (waiting) waiting = false; else if (!playing) $('next').click(); else if (!slide && !pilot) pilot = .01;
  }
  // ---- the film
  // Opens a level and plays it at once, without a sound, up to the last search of the lamp, already done in part (from 0 to 1).
  function search(i, part) {
    sound.hush(true); open(i); enter = ENTER.end; pilot = .01;
    for (let n = 0; n < 2000 && !(slide && slide.time && found.size === level.S.length - 1 && slide.t >= part); n++) update(.02);
    sound.hush(false);
  }
  const SHOTS = [ // when, and what starts then
    [-.95, () => { search(7, .97); sound.hush(true); }], // behind the black: everything is ready before the first picture
    [0, () => search(4, .35)],    // the whale, found at 3.9, then its jet
    [8, () => search(6, .35)],    // from the tree to the rocket, found at 10.6, then the lift-off
    [15.1, () => search(7, .875)] // the star, found at 15.6, then the night
  ], TITLES = [ // from, to, text, 1 on a dark wall
    [-1, 3.3, 'What is this shadow hiding?', 0], [8.2, 10.9, 'Same fragments.<br>Another picture.', 0],
    [19.6, 99, 'Shadow Workshop<small>Free, in your browser<br>tetrakis.dev/play</small>', 1]
  ], END = 23;
  let montage = null;
  function direct(dt) {
    const before = montage.t; montage.t += dt; const t = montage.t; if (before >= END) return;
    for (const [at, start] of SHOTS) if (before < at && t >= at) start();
    const i = TITLES.findIndex(([from, to]) => t >= from && t < to), title = $('title');
    if (i !== montage.title) { montage.title = i; title.innerHTML = i < 0 ? '' : TITLES[i][2]; title.className = i >= 0 && TITLES[i][3] ? 'light' : ''; }
    if (i >= 0) title.style.opacity = ease((t - TITLES[i][0]) / .35) * ease((TITLES[i][1] - t) / .35);
    $('cover').style.opacity = t < 0 ? 1 : ease((t - END + .5) / .5); if (t >= END) sound.hush(true);
  }
  function roll(on) {
    montage = on ? { t: -1, title: -1 } : null; waiting = false; sound.hush(false); document.body.classList.toggle('film', on); $('title').innerHTML = ''; $('cover').style.opacity = on ? 1 : 0; dirty = true;
  }
  function update(dt) {
    if (pilot && enter >= ENTER.end && !slide && (pilot -= dt) <= 0) { pilot = 0; wander(); }
    if (enter < ENTER.end && !waiting) { sound.act(arrival, enter, enter + dt, 0); enter += dt; dirty = true; }
    if (slide) {
      slide.t = calm ? 1 : Math.min(1, slide.t + dt / (slide.time || .55)); const k = slide.time ? ease(slide.t) : 1 - (1 - slide.t) ** 3;
      lamp = slide.from.map((a, i) => a + (slide.to[i] - a) * k); yaw = slide.fromYaw + (slide.toYaw - slide.fromYaw) * k; dirty = true;
      if (slide.time) { const w = Math.sin(2 * Math.PI * slide.t) * (1 - slide.t), f = level.free; lamp[0] = clamp(lamp[0] + .5 * w, ...limits[0]); if (f.includes('y')) lamp[1] = clamp(lamp[1] + .16 * Math.sin(3 * Math.PI * slide.t) * (1 - slide.t), ...limits[1]); if (level.yaw) yaw += 30 * w; }
      if (slide.t === 1) { const w = slide.win, alone = slide.time; slide = null; if (w !== null) { found.add(w); if (alone && found.size < level.S.length) pilot = 1.3; glow = 1; if (acts[level.name]) keep(w); drawOutline(); sound.found(found.size === level.S.length); if (found.size === level.S.length) { playing = false; if (acts[level.name]) { trace(); act = calm ? acts[level.name].calm : 0; } done.add(level.name); if (clip === null) try { localStorage.setItem(SAVE, JSON.stringify([...done])); } catch {} } } ui(); }
    } else if (playing) {
      const i = nearest(true), near = enter >= ENTER.end && i >= 0 && miss(i) < .062; hold = near ? hold + dt : 0;
      if (hold > .22) glide([...level.S[i]], 0, i);
    }
    const show = acts[level.name];
    if (act !== null && act < show.length && !calm) { sound.act(show.cues, act, act + dt, act + dt < show.length && show.pose(act + dt).purr || 0); act += dt; dirty = true; }
    const now = [...lamp, yaw].join(), i = playing ? nearest(true) : -1; sound.near(i < 0 ? 1 : Math.exp(-1.6 * miss(i)), playing && enter >= ENTER.end && before !== '' && now !== before); before = now;
    const rest = playing ? 0 : .35; if (Math.abs(glow - rest) > .002) { glow += (rest - glow) * Math.min(1, dt * 2.2); dirty = true; }
  }

  // ---- drawing
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  let eye = [0, ...EYE], fov = 1;
  const C = Math.cos(PITCH), S = Math.sin(PITCH), depth = p => S * (eye[1] - p[1]) + C * (eye[2] - p[2]);
  const follow = () => calm ? 0 : canvas.width < canvas.height ? .22 : .05; // on a phone held upright the camera follows the lamp, which leaves more room for the picture
  function camera() {
    // The narrowest view that holds the picture and every place the lamp can go to, below the message.
    const a = canvas.width / canvas.height, g = follow(), [left, right, top] = picture; let wide = 0, low = 1e9, high = -1e9;
    for (const x of limits[0]) {
      eye = [x * g, ...EYE];
      for (const p of [[left, top, 0], [right, top, 0], [x - .18, limits[1][0] - .17, limits[2][1]], [x + .18, limits[1][0] - .17, limits[2][1]]]) {
        const d = depth(p), t = (C * (p[1] - eye[1]) - S * (p[2] - eye[2])) / d; wide = Math.max(wide, Math.abs(p[0] - eye[0]) / d); low = Math.min(low, t); high = Math.max(high, t); }
    }
    const message = clip !== null ? montage ? a > .8 ? .28 : .21 : .04 : (canvas.clientHeight < 330 ? 72 : 84) / canvas.clientHeight; // share of the height kept for it
    fov = Math.max((high - low) / 2 * 1.02 / (1 - message), wide * 1.03 / a); eye = [lamp[0] * g, ...EYE];
    { const t = (low + high) / 2 + fov * (1 + message), z = eye[2] - AXIS; pieces.from = (t * (S * eye[1] + C * z) + C * eye[1] - S * z) / (C + t * S) - .6; } // just above the top of the view
    const middle = (low + high) / 2 + fov * message;
    return project(a, eye, fov, middle);
  }
  // Right and up for the camera, which only ever tips down.
  const FACING = [[1, 0, 0], [0, C, -S]];
  function project(a, e, fov, y) {
    const n = .5, f = 400, h = 1 / fov;
    return mul(new Float32Array([h / a, 0, 0, 0, 0, h, 0, 0, 0, y * h, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]), new Float32Array([1, 0, 0, 0, 0, C, S, 0, 0, -S, C, 0, -e[0], -C * e[1] + S * e[2], -S * e[1] - C * e[2], 1]));
  }
  const perPixel = () => 2 * fov * depth(lamp) / canvas.clientHeight / (1 - follow()); // the lamp stays under the finger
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
  const quadUV = (o, x, y, z, r) => { const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (const i of [0, 1, 2, 0, 2, 3]) o.push(...[x, y, z].map((v, m) => v + (c[i][0] * FACING[0][m] + c[i][1] * FACING[1][m]) * r), ...c[i], 0, 1, 1, 1); };

  // Keeps a copy of the shadow of picture i. Of two pictures, the first is on the left half of the wall.
  function keep(i) { castShadow(); gl.bindFramebuffer(gl.FRAMEBUFFER, softFrame); gl.bindTexture(gl.TEXTURE_2D, still); const [w, h] = MAP, two = level.S.length > 1; gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, two ? i * w / 2 : 0, 0, two ? i * w / 2 : 0, 0, two ? w / 2 : w, h); latest = i; }
  // The pictures filled from their outlines, with clean edges, for when they shine.
  function trace() {
    const c = document.createElement('canvas'), x = c.getContext('2d'), [w, h] = MAP; c.width = w; c.height = h; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.beginPath();
    for (const r of level.out.flat()) { r.forEach((p, i) => x[i ? 'lineTo' : 'moveTo']((p[0] / WALL[0] + .5) * w, (1 - p[1] / WALL[1]) * h)); x.closePath(); }
    x.fill('evenodd'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, neat); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  function castAct(pose) {
    gl.viewport(0, 0, ...MAP); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, softFrame); gl.clear(gl.COLOR_BUFFER_BIT); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, still); gl.bindVertexArray(sheet.vao);
    const set = (u, values) => { for (const [n, v] of Object.entries(values)) { const a = [v].flat(); gl['uniform' + a.length + 'fv'](u[n], a); } };
    if (pose.cat) { gl.useProgram(puppet.p); gl.uniform1i(puppet.u.still, 0); set(puppet.u, pose.cat); gl.drawArrays(gl.TRIANGLES, 0, sheet.n); }
    (pose.parts || []).forEach((part, i) => { gl.useProgram(bend.p); gl.uniform1i(bend.u.still, 0); gl.uniform1i(bend.u.neat, 1); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, neat); gl.activeTexture(gl.TEXTURE0);
      set(bend.u, { turn: [0, 0], move: [0, 0], scale: [1, 1], sway: [0, 0, 1], wave: [0, 0, 0], jet: [0, 99, 1], lid: [0, 0, 1, 0], tidy: 0, lit: 0, alpha: level.S.length < 2 || (part.of ?? i) === latest ? 1 : Math.min(1, act / .6), ...part }); gl.drawArrays(gl.TRIANGLES, 0, sheet.n); });
    if (pose.dots && pose.dots.length) { const v = []; for (const [x, y, w, h, strength, kind, look = 0, more = 0] of pose.dots) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) v.push(x + i * w, y + j * h, 0, i, j, more, strength, kind, look);
      fill(dots, v, gl.DYNAMIC_DRAW); gl.useProgram(spot.p); gl.drawArrays(gl.TRIANGLES, 0, dots.n); }
    gl.blendEquation(gl.FUNC_ADD);
  }
  function castShadow() {
    gl.viewport(0, 0, ...MAP); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, softFrame); gl.clear(gl.COLOR_BUFFER_BIT);
    for (let first = 0; first < SAMPLES; first += 16) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, hardFrame); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(shadowPass.p); gl.uniform3fv(shadowPass.u.lamp, lamp); gl.uniform2fv(shadowPass.u.points, points); gl.uniform1i(shadowPass.u.first, first); gl.uniform1f(shadowPass.u.yaw, rad(yaw)); falling(shadowPass.u);
      gl.bindVertexArray(pieces.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, pieces.cast, 16);
      gl.bindFramebuffer(gl.FRAMEBUFFER, softFrame); gl.blendEquation(gl.FUNC_ADD); gl.useProgram(sum.p); gl.bindVertexArray(none);
      hard.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(sum.u['abcd'[i]], i); });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    hard.forEach((_, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); });
  }
  const flame = () => { const t = enter - .1; return t < 0 ? 0 : Math.min(1, t / .3) * (1 - .7 * Math.max(0, 1 - Math.abs(t - .16) / .06)); }; // the lamp lights up with one flicker
  const falling = u => gl.uniform3f(u.enter, enter, pieces.gap, pieces.from);
  function draw() {
    const pose = act === null ? { outline: 1 } : acts[level.name].pose(act), light = (1 - (pose.dark || 0)) * flame();
    const vp = camera(); act === null ? castShadow() : castAct(pose); lampGeometry();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.clearColor(.155, .152, .165, 1); // the far end of the wall
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, softTexture);
    const use = s => { gl.useProgram(s.p); const u = s.u; gl.uniformMatrix4fv(u.vp, false, vp); if (u.lamp) gl.uniform3fv(u.lamp, lamp); if (u.eye) gl.uniform3fv(u.eye, eye); if (u.shadow) gl.uniform1i(u.shadow, 0); if (u.power) gl.uniform1f(u.power, 26 * light); if (u.shine) gl.uniform1f(u.shine, pose.shine || 0); if (u.sea) gl.uniform3fv(u.sea, pose.sea || [0, 0, 0]); if (u.gleam) gl.uniform1f(u.gleam, pose.gleam || 0); if (u.glow) gl.uniform1f(u.glow, glow * light); return u; };
    use(room); gl.bindVertexArray(roomMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, roomMesh.n);
    let u = use(flat); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u.soft, 0); gl.uniform4f(u.ink, 1, .72 , .5, .62 * pose.outline); gl.depthMask(false);
    if (outline.n) { gl.bindVertexArray(outline.vao); gl.drawArrays(gl.TRIANGLES, 0, outline.n); } gl.depthMask(true); gl.disable(gl.BLEND);
    u = use(solid); gl.uniform1f(u.yaw, rad(yaw)); gl.uniform1f(u.turned, 1); falling(u); gl.bindVertexArray(pieces.vao); gl.drawArrays(gl.TRIANGLES, 0, pieces.n);
    gl.uniform1f(u.turned, 0); gl.bindVertexArray(lampMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, lampMesh.n);
    u = use(flat); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.uniform1f(u.soft, 1); gl.uniform4f(u.ink, light, .55 * light, .22 * light, .75); gl.bindVertexArray(halo.vao); gl.drawArrays(gl.TRIANGLES, 0, halo.n);
    gl.depthMask(true);
  }
  new ResizeObserver(() => { const r = Math.min(devicePixelRatio, 2); canvas.width = canvas.clientWidth * r; canvas.height = canvas.clientHeight * r; if (canvas.width) draw(); }).observe(canvas);
  // Once is an accident. Right after loading, the device cannot cope: reloading again and again would not help.
  canvas.addEventListener('webglcontextlost', () => { if (performance.now() > 15000) location.reload(); else { $('say').hidden = false; $('say').textContent = 'The graphics stopped. Close other tabs, then reload the page.'; } });
  function frame(t) { const dt = Math.min(.05, (t - last) / 1000); last = t; if (montage) direct(dt); update(dt); if (dirty && canvas.width) { dirty = false; draw(); } requestAnimationFrame(frame); }
  const next = levels.findIndex(l => !done.has(l.name)); open(next < 0 ? 0 : next); requestAnimationFrame(frame);
  window.shadowWorkshop = { open, set: (l, y = 0) => { lamp = [...l]; yaw = y; dirty = true; }, pose: t => { act = t; dirty = true; }, get act() { return act; }, get montage() { return montage; }, get arrival() { return arrival; }, get enter() { return enter; }, set enter(t) { enter = t; dirty = true; }, get view() { return { limits, picture, at: p => { const m = camera(), v = [0, 1, 3].map(k => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]); return [(v[0] / v[2] + 1) / 2 * canvas.clientWidth, (1 - v[1] / v[2]) / 2 * canvas.clientHeight]; } }; }, get state() { return { index, found: [...found], done: [...done], lamp, yaw, start: level.start, S: level.S, name: level.name }; } }; // used by the tests
}
}
