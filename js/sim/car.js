// Fizyka bolidu. Jedna funkcja stepCar() dla WSZYSTKICH aut: gracza, AI i rywali online.
// Kierowca (człowiek czy program) ma do dyspozycji wyłącznie: steer, throttle, brake, boost.
// Wszystkie wielkości na jednostkę masy, w SI. Kierownica: +1 = w lewo.
import { SURFACES, wrapPi } from './track.js';

export const SPEC = Object.freeze({
  length: 5.2, width: 2.0,      // obrys do kolizji
  a: 1.75, b: 1.65,             // środek masy -> oś przednia / tylna
  k2: 1.55,                     // kwadrat promienia bezwładności
  grip0: 21.0, grip1: 0.0066,   // przyczepność = grip0 + grip1*v^2 (opony + docisk)
  rear: 1.06,                   // zapas przyczepności tyłu: auto lekko podsterowne, stabilne
  slipF: 0.115, slipR: 0.105,   // kąt znoszenia przy maksymalnej sile [rad]
  maxWheel: 0.42,               // maks. skręt kół [rad]
  rack0: 6.0, rack1: 0.028,     // szybkość przekładni kierowniczej [1/s], wolniejsza przy dużej prędkości
  power: 930, boost: 0.24,      // moc [W/kg], dodatek z baterii
  drag: 0.00116, roll: 0.15,
  brake: 47,                    // maks. siła hamulców [m/s^2]
  tow: 0.42,                    // maks. redukcja oporu w tunelu (mocny, bo to najlepsza zabawa)
  drain: 1 / 9, harvest: 0.17 / 3737, // bateria: 9 s pełnego boostu, odzysk z hamowania
  damp: 5.0,                    // tłumienie obrotu [1/s]
  // tory arcade i power-upy: te same liczby dla gracza i AI
  turbo: 17, padT: 0.55,        // dodatkowe przyspieszenie [m/s^2] i ile trwa po najechaniu na listwę [s]
  slick: 0.45,                  // przyczepność na oleju
  airSteer: 5,                  // sterowanie w locie [m/s^2]
  scrape: 0.0032, bump: 0.006,  // strata prędkości na krok przy ocieraniu o bandę i na każdy m/s uderzenia
  trickT: 0.72, trickE: 0.2,    // czas beczki w powietrzu [s] i energia za udaną
});

const G = 9.81;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/** Kształt charakterystyki opony: 0..1 narasta gładko, za szczytem łagodnie opada. */
export function tyre(x) {
  const a = x < 0 ? -x : x;
  const y = a <= 1 ? a * (1.5 - 0.5 * a * a) : 1 - 0.05 * Math.min(2, a - 1);
  return x < 0 ? -y : y;
}
/** Odwrotność dla |y| <= 1. */
export const tyreInv = y => 2 * Math.sin(Math.asin(clamp(y, -1, 1)) / 3);

export const gripAt = v => SPEC.grip0 + SPEC.grip1 * v * v;

export function makeCar(id) {
  return {
    id, x: 0, y: 0, h: 0, vx: 0, vy: 0, r: 0, st: 0, en: 1,
    i: 0, q: 0, s: 0, d: 0, psi: 0,
    u: 0, w: 0, v: 0, tow: 0,
    // tylko do odczytu przez obraz, dźwięk i HUD
    surfL: 0, surfR: 0, wheel: 0, slipR: 0, slipF: 0, ax: 0, ay: 0, boosting: false, drive: 0, braking: 0, hit: 0,
    // tory arcade: wysokość, prędkość pionowa, wysokość nad drogą, czas lotu, spadanie, postęp beczki
    z: 0, vz: 0, hz: 0, air: 0, fall: 0, trick: 0, tricks: 0, held: false, land: 0, won: 0, flop: 0, pad: 0,
    // efekty power-upów: ile jeszcze trwają [s]
    turbo: 0, slick: 0, emp: 0, spin: 0,
  };
}

export function placeCar(c, tr, s, d = 0, v = 0) {
  const p = tr.point(s, d);
  c.x = p.x; c.y = p.y; c.h = p.psi; c.i = p.i; c.r = 0; c.st = 0;
  c.vx = v * Math.cos(p.psi); c.vy = v * Math.sin(p.psi); c.u = v; c.w = 0; c.v = v;
  tr.locate(c); if (tr.arc) { c.z = tr.surfZ(c); c.vz = v * tr.at(tr.grade, c.i, c.q); c.hz = c.air = c.fall = c.trick = c.tricks = 0; }
}

/** Obciążenie kół na torze arcade: pochylenie drogi i jej wygięcie dociskają auto albo je odciążają. */
export function loadAt(tr, c, v) { const K = tr.arc; return clamp(tr.at(K.nz, c.i, c.q) + v * v * tr.at(K.kn, c.i, c.q) / G, K.mag[c.i] ? 1 : 0.3, 1.7); }

export function stepCar(c, inp, tr, dt) {
  const S = SPEC, K = tr.arc;
  if (K && c.air > 0) { fly(c, inp, tr, dt); return; }
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  let u = c.vx * ch + c.vy * sh, w = -c.vx * sh + c.vy * ch;
  const v = Math.sqrt(u * u + w * w);

  // przekładnia kierownicza ma skończoną szybkość
  const rate = (S.rack0 - S.rack1 * v) * dt;
  c.st += clamp(clamp(inp.steer, -1, 1) - c.st, -rate, rate);

  // nawierzchnia osobno pod lewymi i prawymi kołami
  const sl = c.surfL = tr.surface(c.i, c.d + 0.85), sr = c.surfR = tr.surface(c.i, c.d - 0.85);
  const A = SURFACES[sl], B = SURFACES[sr];
  const grip = (A.grip + B.grip) * 0.5 * (S.grip0 * (K ? loadAt(tr, c, v) : 1) + S.grip1 * v * v) * (c.slick > 0 ? S.slick : 1);
  const Lw = S.a + S.b;
  const Df = grip * S.b / Lw, Dr = grip * S.a / Lw * S.rear;

  // kąty znoszenia; kierownica zadaje znoszenie przodu, więc pełny skręt = pełna przyczepność przodu
  const uu = Math.max(4, Math.abs(u));
  const bf = Math.atan2(w + S.a * c.r, uu), br = Math.atan2(w - S.b * c.r, uu);
  const wheel = clamp(bf + c.st * S.slipF, -S.maxWheel, S.maxWheel);
  const af = (wheel - bf) / S.slipF, ar = -br / S.slipR;
  const Ff = Df * tyre(af), Fr = Dr * tyre(ar);

  // wzdłużnie: elipsa przyczepności, pierwszeństwo ma skręcanie (wbudowany ABS i kontrola trakcji)
  const thr = clamp(inp.throttle, 0, 1) * (c.emp > 0 ? 0.3 : 1), brk = clamp(inp.brake, 0, 1);
  const roomF = Math.sqrt(Math.max(0, Df * Df - Ff * Ff)), roomR = Math.sqrt(Math.max(0, Dr * Dr - Fr * Fr));
  let fx = 0;
  c.boosting = !!inp.boost && c.en > 0 && thr > 0.3 && u > 8;
  if (thr > 0) {
    const pw = S.power * (c.boosting ? 1 + S.boost : 1);
    fx += Math.min(thr * pw / Math.max(u, 12), roomR + 0.06 * Dr);
    if (c.boosting) c.en = Math.max(0, c.en - S.drain * dt);
  }
  c.drive = fx;
  if (c.turbo > 0) { fx += S.turbo * clamp((106 - u) / 24, 0, 1); c.turbo = Math.max(0, c.turbo - dt); }
  let fb = 0;
  if (brk > 0) {
    if (u > 0.4) {
      fb = brk * Math.min(S.brake, (roomF + roomR) * 0.985 + 0.02 * grip);
      c.en = Math.min(1, c.en + S.harvest * fb * u * dt);
      if (fb * dt > u) fb = u / dt;
    } else if (thr === 0 && u > -9) fb = 5; // cofanie
  }
  c.braking = u > 0.4 ? fb : 0;
  fx -= fb;

  const cw = Math.cos(wheel), sw = Math.sin(wheel);
  const bx = fx - Ff * sw, by = Ff * cw + Fr;
  let mz = (S.a * Ff * cw - S.b * Fr) / S.k2;
  // różna nawierzchnia po bokach ściąga auto w stronę poślizgu
  mz += (A.drag - B.drag) * 0.35 * Math.min(1, v / 10);
  // zabezpieczenie arcade: bardzo duży kąt poślizgu jest wygaszany, żeby nie kręcić bączków
  if (br > 0.26) mz += (br - 0.26) * 42; else if (br < -0.26) mz += (br + 0.26) * 42;
  // tłumienie: obrót nadąża za zakrętem, auto nie buja się po szybkim skręcie
  const bank = K ? G * tr.at(K.bz, c.i, c.q) : 0; // przechył drogi: ciężar ciągnie w bok
  mz += ((by - bank) / uu - c.r) * S.damp;

  // opory + składowa ciężaru na pochyłości
  const gr = tr.at(tr.grade, c.i, c.q), cp = Math.cos(c.psi), sp = Math.sin(c.psi);
  const res = S.drag * (1 - S.tow * c.tow) * v + ((A.drag + B.drag) * 0.5 + S.roll) / Math.max(v, 1.5);
  const axw = bx * ch - by * sh - res * c.vx - G * gr * cp;
  const ayw = bx * sh + by * ch - res * c.vy - G * gr * sp;
  c.vx += axw * dt; c.vy += ayw * dt; if (K) { c.vx += bank * sp * dt; c.vy -= bank * cp * dt; }
  c.r += mz * dt;

  // przy bardzo małej prędkości auto toczy się bez poślizgu
  if (v < 5) {
    const m = v / 5, kin = u * Math.tan(wheel) / Lw;
    c.r = kin + (c.r - kin) * m * m;
    const c2 = Math.cos(c.h), s2 = Math.sin(c.h);
    const lu = c.vx * c2 + c.vy * s2, lw = (-c.vx * s2 + c.vy * c2) * (0.8 + 0.2 * m);
    c.vx = lu * c2 - lw * s2; c.vy = lu * s2 + lw * c2;
    if (thr === 0 && brk === 0 && v < 0.6 && Math.abs(gr) < 0.2) { c.vx = 0; c.vy = 0; c.r = 0; }
    if (brk > 0 && thr > 0 && v < 0.6) { c.vx = 0; c.vy = 0; } // trzymanie na hamulcu
  }
  c.h = wrapPi(c.h + c.r * dt);
  c.x += c.vx * dt; c.y += c.vy * dt;
  tr.locate(c);

  const c3 = Math.cos(c.h), s3 = Math.sin(c.h);
  c.u = c.vx * c3 + c.vy * s3; c.w = -c.vx * s3 + c.vy * c3; c.v = Math.hypot(c.vx, c.vy);
  c.wheel = wheel; c.slipF = af; c.slipR = ar;
  c.ax = bx - S.drag * v * u; c.ay = by;
  if (c.slick > 0) c.slick -= dt; if (c.emp > 0) c.emp -= dt; if (c.spin > 0) c.spin -= dt;
  if (K) ground(c, tr, K, dt);
}

/** Po kroku na drodze: listwy przyspieszenia i odrywanie się od nawierzchni na progach i garbach. */
function ground(c, tr, K, dt) {
  const p = K.padAt[c.i]; if (p && Math.abs(c.d - K.pads[p - 1].d) < K.pads[p - 1].w + 0.6) { if (c.turbo < SPEC.padT * 0.6) c.pad = p; c.turbo = Math.max(c.turbo, SPEC.padT); }
  const J = K.fly[c.i] ? K.jumps[K.fly[c.i] - 1] : null, vz = (c.vx * Math.cos(c.psi) + c.vy * Math.sin(c.psi)) * tr.at(tr.grade, c.i, c.q), free = J ? c.vz - J.g * dt : 0;
  if (J && c.v > 6 && (c.s > J.lip && c.s < J.land || vz < free - 1e-6)) { c.air = dt; c.z += free * dt; c.vz = free; c.hz = c.z - tr.surfZ(c); c.trick = c.tricks = 0; c.held = true; } else { c.z = tr.surfZ(c); c.vz = vz; c.hz = 0; }
}

/** Lot: działa tylko grawitacja, opór i lekkie sterowanie. Boost w powietrzu to beczka: udana ładuje baterię, niedokończona kosztuje prędkość. */
function fly(c, inp, tr, dt) {
  const S = SPEC, K = tr.arc, J = K.jumps[(K.fly[c.i] || c.jz || 1) - 1], v = Math.hypot(c.vx, c.vy), iv = v > 1 ? 1 / v : 0; if (K.fly[c.i]) c.jz = K.fly[c.i]; c.air += dt;
  const a = clamp(inp.steer, -1, 1) * S.airSteer * dt, dr = S.drag * v * dt, tb = c.turbo > 0 ? S.turbo * 0.5 * dt * iv : 0, ax = -c.vy * iv * a, ay = c.vx * iv * a; c.vx += ax - c.vx * dr + c.vx * tb; c.vy += ay - c.vy * dr + c.vy * tb;
  // nad luką nie ma band: przy krawędzi korytarza lotu auto jest łagodnie spychane do środka
  const e = Math.abs(c.d) - (tr.w[c.i] - 2.2); if (e > 0 && J.land >= 0) { const sg = Math.sign(c.d), nx = -Math.sin(c.psi), ny = Math.cos(c.psi), out = (c.vx * nx + c.vy * ny) * sg, p = (Math.min(34, 13 * e) + Math.max(0, out) * 5) * dt * sg; c.vx -= nx * p; c.vy -= ny * p; }
  c.st += clamp(clamp(inp.steer, -1, 1) * 0.3 - c.st, -4 * dt, 4 * dt); const chi = v > 3 ? Math.atan2(c.vy, c.vx) : c.h; c.r += (wrapPi(chi - c.h) * 5 - c.r) * Math.min(1, 8 * dt); c.h = wrapPi(c.h + c.r * dt);
  c.x += c.vx * dt; c.y += c.vy * dt; tr.locate(c); c.vz -= J.g * dt; c.z += c.vz * dt;
  const press = !!inp.boost && !c.held; c.held = !!inp.boost; if (c.trick > 0) { c.trick += dt / S.trickT; if (c.trick >= 1) { c.trick = 0; c.tricks++; } } else if (press && !c.fall && c.hz > 0.25) c.trick = 0.001;
  const ch = Math.cos(c.h), sh = Math.sin(c.h); c.u = c.vx * ch + c.vy * sh; c.w = -c.vx * sh + c.vy * ch; c.v = Math.hypot(c.vx, c.vy); c.wheel = c.st * 0.3; c.slipF = c.slipR = c.ax = c.ay = c.drive = c.braking = 0; c.boosting = false; c.surfL = c.surfR = 0;
  for (const k of ['turbo', 'slick', 'emp', 'spin']) if (c[k] > 0) c[k] -= dt;
  const zs = tr.surfZ(c); c.hz = c.z - zs; if (c.fall > 0) { c.fall += dt; return; } if (c.s > J.lip && c.s < J.land) { if (c.z < J.zl - 8) c.fall = dt; return; } // za mała prędkość: nie doleci
  if (c.hz > 0 && K.fly[c.i]) return;
  if (J.land >= 0 && (c.hz < -1.3 && c.s < J.land + 40 || Math.abs(c.d) > tr.w[c.i] + 0.9)) { c.fall = dt; c.vx *= 0.3; c.vy *= 0.3; c.hit = 9; return; } // uderzenie w krawędź lądowiska albo obok niego
  const gr = tr.at(tr.grade, c.i, c.q), al = c.vx * Math.cos(c.psi) + c.vy * Math.sin(c.psi); c.land = al * gr - c.vz; let f = 1 - clamp((c.land - 14) / 80, 0, 0.1); if (c.trick > 0) { f *= 0.9; c.flop = 1; c.r += c.d > 0 ? -0.5 : 0.5; } else if (c.tricks) { c.en = Math.min(1, c.en + S.trickE * c.tricks); c.won = c.tricks; }
  c.vx *= f; c.vy *= f; c.airT = c.air; c.air = c.trick = c.tricks = c.hz = 0; c.z = zs; c.vz = al * f * gr; c.v *= f; c.u *= f;
}

/** Impuls w punkcie p (w układzie auta) wzdłuż normalnej n (świat): zmienia prędkość i obrót. */
function kick(c, px, py, nx, ny, J) {
  c.vx += nx * J; c.vy += ny * J;
  const ch = Math.cos(c.h), sh = Math.sin(c.h), rx = px * ch - py * sh, ry = px * sh + py * ch;
  c.r = clamp(c.r + (rx * ny - ry * nx) * J / (SPEC.k2 * 2.4), -3.2, 3.2);
}

/** Bariera: auto odbija się i ociera, traci prędkość, nie wpada w korkociąg. Zwraca siłę uderzenia [m/s]. */
export function hitWall(c, tr) {
  const HL = SPEC.length / 2, HW = SPEC.width / 2, dh = c.h - c.psi, cd = Math.cos(dh), sd = Math.sin(dh);
  const ext = Math.abs(cd) * HW + Math.abs(sd) * HL;
  const bl = tr.at(tr.bl, c.i, c.q), br = tr.at(tr.br, c.i, c.q);
  let side = 0, pen = 0;
  if (c.d + ext > bl) { side = 1; pen = c.d + ext - bl; } else if (c.d - ext < -br) { side = -1; pen = -br - (c.d - ext); }
  if (!side) return 0;
  const cp = Math.cos(c.psi), sp = Math.sin(c.psi);
  const nx = side > 0 ? sp : -sp, ny = side > 0 ? -cp : cp; // do środka toru
  c.x += nx * pen; c.y += ny * pen;
  // narożnik, który dotknął ściany
  const px = (Math.sign(sd * side) || 1) * HL, py = side * (Math.sign(cd) || 1) * HW;
  const ch = Math.cos(c.h), sh = Math.sin(c.h), rx = px * ch - py * sh, ry = px * sh + py * ch;
  const vn = (c.vx - c.r * ry) * nx + (c.vy + c.r * rx) * ny;
  let force = 0;
  if (vn < 0) {
    const cr = rx * ny - ry * nx, J = -vn * 1.22 / (1 + cr * cr / (SPEC.k2 * 2.4));
    kick(c, px, py, nx, ny, J); force = -vn;
    // tarcie o ścianę
    const tx = -ny, ty = nx, vt = c.vx * tx + c.vy * ty, f = Math.min(Math.abs(vt), 0.32 * J + 0.02);
    c.vx -= tx * f * Math.sign(vt); c.vy -= ty * f * Math.sign(vt);
  }
  if (tr.arc) { const f = 1 - Math.min(0.06, SPEC.scrape + SPEC.bump * force); c.vx *= f; c.vy *= f; } // wąski tor bez poboczy: jazda „po bandzie” nie może się opłacać
  // delikatne prostowanie równolegle do bariery
  const al = wrapPi(c.h - c.psi); if (Math.abs(al) < 1.4) c.r -= al * 0.12;
  tr.locate(c);
  return force;
}

/** Zderzenie dwóch aut (prostokąty). Symetryczne: nikt nie jest uprzywilejowany. Zwraca siłę [m/s]. */
export function hitCars(p, q) {
  const dx = q.x - p.x, dy = q.y - p.y;
  if (dx * dx + dy * dy > 31.5) return 0;
  const HL = SPEC.length / 2, HW = SPEC.width / 2;
  const a = [Math.cos(p.h), Math.sin(p.h)], b = [Math.cos(q.h), Math.sin(q.h)];
  const axes = [[a[0], a[1]], [-a[1], a[0]], [b[0], b[1]], [-b[1], b[0]]];
  let best = 1e9, nx = 0, ny = 0;
  for (const [ex, ey] of axes) {
    const ra = HL * Math.abs(a[0] * ex + a[1] * ey) + HW * Math.abs(-a[1] * ex + a[0] * ey);
    const rb = HL * Math.abs(b[0] * ex + b[1] * ey) + HW * Math.abs(-b[1] * ex + b[0] * ey);
    const dist = dx * ex + dy * ey, o = ra + rb - Math.abs(dist);
    if (o <= 0) return 0;
    if (o < best) { best = o; const sg = dist < 0 ? -1 : 1; nx = ex * sg; ny = ey * sg; }
  }
  // punkt styku: środek części wspólnej, liczony z narożników wewnątrz drugiego auta
  let sx = 0, sy = 0, cnt = 0;
  const corners = (c, e, o, eo) => {
    for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const X = c.x + e[0] * HL * i - e[1] * HW * j, Y = c.y + e[1] * HL * i + e[0] * HW * j;
      const lx = (X - o.x) * eo[0] + (Y - o.y) * eo[1], ly = -(X - o.x) * eo[1] + (Y - o.y) * eo[0];
      if (Math.abs(lx) <= HL + 0.05 && Math.abs(ly) <= HW + 0.05) { sx += X; sy += Y; cnt++; }
    }
  };
  corners(p, a, q, b); corners(q, b, p, a);
  if (cnt) { sx /= cnt; sy /= cnt; } else { sx = (p.x + q.x) / 2; sy = (p.y + q.y) / 2; }
  // rozsunięcie po równo
  const h = best * 0.5; p.x -= nx * h; p.y -= ny * h; q.x += nx * h; q.y += ny * h;
  const r1x = sx - p.x, r1y = sy - p.y, r2x = sx - q.x, r2y = sy - q.y;
  const rvx = (q.vx - q.r * r2y) - (p.vx - p.r * r1y), rvy = (q.vy + q.r * r2x) - (p.vy + p.r * r1x);
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return 0;
  const I = SPEC.k2 * 2.4, c1 = r1x * ny - r1y * nx, c2 = r2x * ny - r2y * nx;
  const J = -1.2 * vn / (2 + (c1 * c1 + c2 * c2) / I);
  p.vx -= nx * J; p.vy -= ny * J; q.vx += nx * J; q.vy += ny * J;
  p.r = clamp(p.r - c1 * J / I * 0.6, -2.6, 2.6); q.r = clamp(q.r + c2 * J / I * 0.6, -2.6, 2.6);
  return -vn;
}
