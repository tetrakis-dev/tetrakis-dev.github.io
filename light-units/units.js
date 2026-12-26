// Light units: every value comes from one stored quantity, the intensity on the axis of the light (candela),
// or the illuminance for a directional light (lux).
{
const $ = id => document.getElementById(id), PI = Math.PI;
const val = id => { const v = parseFloat($(id).value.replace(',', '.')); return isFinite(v) ? v : NaN; };
const area = () => $('kind').value === 'disc' ? PI / 4 * val('w') * val('h') : val('w') * val('h');
const isArea = () => ['rect', 'disc'].includes($('kind').value), sides = () => $('two').checked ? 2 : 1;

// Illuminance in lux on a surface facing the light, on its axis, at the distance d, for 1 candela on the axis.
function luxPerCandela(d) {
  if (!isArea()) return 1 / d ** 2;
  const a = val('w') / 2, b = val('h') / 2, L = 1 / area();
  if ($('kind').value === 'disc' && Math.abs(a - b) < 1e-9) return PI * L * a * a / (a * a + d * d);
  if ($('kind').value === 'disc') return wall(1, d, 0, 0, 40);
  const p = Math.hypot(a, d), q = Math.hypot(b, d);
  return 2 * L * (a / p * Math.atan(b / p) + b / q * Math.atan(a / q));
}
// Illuminance at the point (x, y) of a wall facing the light, for I candela on its axis. n x n points on an area light.
function wall(I, d, x, y, n = 6) {
  const k = $('kind').value;
  if (k === 'sun') return I;
  if (!isArea()) { const r2 = x * x + y * y + d * d, c = d / Math.sqrt(r2); return k === 'spot' && Math.acos(c) > val('angle') * PI / 360 ? 0 : I * c / r2; }
  let s = 0, m = 0; const w = val('w'), h = val('h');
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const u = (i + .5) / n - .5, v = (j + .5) / n - .5; if (k === 'disc' && u * u + v * v > .25) continue; m++; s += d * d / ((x - u * w) ** 2 + (y - v * h) ** 2 + d * d) ** 2; }
  return I * s / m;
}
// Lumens for 1 candela on the axis.
const lumensPerCandela = () => ({ point: 4 * PI, spot: 2 * PI * (1 - Math.cos(val('angle') * PI / 360)), rect: PI * sides(), disc: PI * sides() })[$('kind').value];

const UNITS = { point: ['lm', 'cd', 'lx'], spot: ['lm', 'cd', 'lx'], rect: ['lm', 'nt', 'cd', 'lx'], disc: ['lm', 'nt', 'cd', 'lx'], sun: ['lx'] };
const NAMES = { lm: 'lumens', cd: 'candelas', nt: 'nits', lx: 'lux' };
function units() { const k = $('kind').value, old = $('unit').value; $('unit').innerHTML = UNITS[k].map(u => `<option value="${u}">${k === 'sun' ? 'lux' : NAMES[u]}</option>`).join(''); if (UNITS[k].includes(old)) $('unit').value = old; }
const show = v => !isFinite(v) ? '–' : v === 0 ? '0' : Math.abs(v) >= 1e6 || Math.abs(v) < 1e-3 ? v.toExponential(2) : new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(v);

function update() {
  const k = $('kind').value, sun = k === 'sun', d = val('dist'), v = val('value'), u = $('unit').value;
  $('fsize').hidden = !isArea(); $('fspot').hidden = k !== 'spot'; $('fdist').hidden = sun;
  $('lw').textContent = k === 'disc' ? 'Diameter X' : 'Width'; $('lh').textContent = k === 'disc' ? 'Diameter Y' : 'Height';
  const ok = v >= 0 && (sun || d > 0) && (!isArea() || val('w') > 0 && val('h') > 0) && (k !== 'spot' || val('angle') > 0 && val('angle') <= 179) && isFinite(val('ev'));
  $('bad').hidden = ok; 
  const I = !ok ? NaN : sun ? v : u === 'cd' ? v : u === 'lm' ? v / lumensPerCandela() : u === 'nt' ? v * area() : v / luxPerCandela(d);
  const E = sun ? I : I * luxPerCandela(d), f = 1 / (1.2 * 2 ** val('ev'));
  const rows = sun ? [['Illuminance', E, 'lx']] : [['Luminous flux', I * lumensPerCandela(), 'lm'], ['Intensity on the axis', I, 'cd'], ...(isArea() ? [['Luminance', I / area(), 'nits']] : []), [`Illuminance at ${show(d)} m`, E, 'lx']];
  $('rows').innerHTML = rows.map(([n, x, un]) => `<div><dt>${n}</dt><dd>${show(x)} <small>${un}</small></dd></div>`).join('');
  $('urp').textContent = show(I * f / PI); $('urpname').textContent = isArea() ? 'Tetrakis Area Lights, Unity unit' : 'URP light intensity';
  $('factor').textContent = show(f); $('best').textContent = E > 0 ? show(Math.round(Math.log2(E / 2.5) * 10) / 10) : '–'; $('use').disabled = !(E > 0);
  draw(I, sun ? 2 : d, f, ok);
  try { localStorage.setItem('tetrakis-light-units', JSON.stringify(FIELDS.map(i => $(i).type === 'checkbox' ? $(i).checked : $(i).value))); } catch {}
}
// A white wall facing the light, seen with the exposure chosen.
function draw(I, d, f, ok) {
  const c = $('wall'), W = c.width = 240, H = c.height = 150, g = c.getContext('2d'), im = g.createImageData(W, H); let over = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const e = ok ? wall(I, d, (x + .5 - W / 2) / W * 3.2 * d, (y + .5 - H / 2) / W * 3.2 * d) * .8 / PI * f : 0, o = (y * W + x) * 4, cl = e > 1; over += cl;
    const s = 255 * (e <= .0031308 ? 12.92 * e : 1.055 * Math.min(1, e) ** (1 / 2.4) - .055), stripe = cl && (x + y) % 12 < 3;
    im.data[o] = stripe ? 214 : s; im.data[o + 1] = stripe ? 74 : s; im.data[o + 2] = stripe ? 40 : s; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const mid = ok ? wall(I, d, 0, 0) * .8 / PI * f : 0;
  $('verdict').textContent = !ok ? '' : over ? `${Math.max(1, Math.round(over / W / H * 100))}% of the wall is overexposed (striped). Raise the EV.` : mid < .02 ? 'Almost black. Lower the EV.' : 'Nothing overexposed.';
}
const FIELDS = ['kind', 'value', 'unit', 'w', 'h', 'two', 'angle', 'dist', 'ev'];
const PRESETS = { Candle: ['point', 12, 'lm', 1, 1, false, 60, .5, 3], 'LED bulb': ['point', 800, 'lm', 1, 1, false, 60, 2, 3], 'Office panel': ['rect', 4000, 'lm', .6, .6, false, 60, 2, 7], '55-inch TV': ['rect', 300, 'nt', 1.22, .69, false, 60, 2, 5], 'Shop spot': ['spot', 900, 'lm', 1, 1, false, 24, 2, 8], Sun: ['sun', 100000, 'lx', 1, 1, false, 60, 2, 15] };
const load = a => { $('kind').value = a[0]; units(); FIELDS.forEach((i, n) => $(i).type === 'checkbox' ? $(i).checked = a[n] : $(i).value = a[n]); update(); };
$('presets').innerHTML = Object.keys(PRESETS).map(n => `<button type="button">${n}</button>`).join('');
$('presets').onclick = e => { if (e.target.matches('button')) load(PRESETS[e.target.textContent]); };
$('use').onclick = () => { $('ev').value = $('best').textContent; update(); };
$('form').addEventListener('input', e => { if (e.target.id === 'kind') units(); update(); }); $('form').onsubmit = e => e.preventDefault();
$('copy').onclick = async () => { let t = 'Copied'; try { await navigator.clipboard.writeText($('urp').textContent.replace(/,/g, '')); } catch { t = 'Copy failed'; } $('copy').textContent = t; setTimeout(() => $('copy').textContent = 'Copy', 1500); };
let saved = null; try { saved = JSON.parse(localStorage.getItem('tetrakis-light-units')); } catch {}
try { load(Array.isArray(saved) && saved.length === FIELDS.length && UNITS[saved[0]] ? saved : PRESETS['Office panel']); } catch { load(PRESETS['Office panel']); }
}
