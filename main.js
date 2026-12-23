import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  SHOP, PRINTS, SLOTS, SIZES, FINISHES, BIO, DISCOUNTS, placeYear, priceOf, framePrice, formatILS,
  sizeOf, finishOf, isFramed, isValidChoice, ltr, describe, pickupOf,
} from './prints.js';
import { bioHTML, walkHTML, SECTIONS, infoMoreHTML, cartMoreHTML, printUrl, printMeta, HOME_META } from './content.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isNarrow = () => innerWidth <= 720;
// Phones and tablets (touch first): lighter rendering settings and smaller gallery photos.
const COARSE = matchMedia('(pointer: coarse)').matches;
const PHOTO_BIAS = { gallery: -0.5, opened: -1 };   // photo sharpness, see photoMat
// Size of the 3D view. The canvas fills the *largest* viewport (CSS 100lvh), so it keeps its size
// while a phone's address bar slides in and out; it only changes on rotation or a window resize.
const view = { w: innerWidth, h: innerHeight };
const tallPhone = () => isNarrow() && view.h > view.w;
const baseFov = () => (view.w < view.h ? (tallPhone() ? 62 : 66) : 48);
const SHEET = 0.52; // share of the screen covered by the product sheet on phones (styles.css: 52dvh)

/* ------------------------------------------------------------------ */
/* Layout of the corridor (metres)                                     */
/* ------------------------------------------------------------------ */

const R_OUT = 12;           // the wall the prints hang on
const R_IN = 7;             // inner wall
const ROOM_H = 4.2;
const EYE_Y = 1.6;
const HANG_Y = 1.58;
const SPACING = 3.6;        // metres of wall between print centres
const STEP = SPACING / R_OUT;
const GALLERY_LONG = 1.5;   // long edge of a print while walking
const CAM_R = 8.4;
const LEAD = 0.6;           // how far ahead (radians) the walker is looking
const SCROLL_PER_PRINT = 0.8;
const S_MIN = -0.28;        // landing position: a wide view down the room, wall title in full
// Landing pose (desktop): standing a little behind where the walk meets print 1, turned up the
// corridor so the wall title sits in the right third and print 3 in the left third. The horizontal
// field of view is held at a 16:10 window's, so the same stretch of wall fits any window shape.
const LAND = { theta: -0.64, r: 8.5, yaw: 0.9, lookY: 1.63, aspect: 1.6 };
// Phones (portrait): the title and print 3 can't share one frame, so the camera turns toward the title.
const LAND_PHONE = { theta: -0.66, r: CAM_R + 1.2, lookTheta: -0.134 };
const LANDING_END = S_MIN + 0.12;   // below this scroll position the visitor is on the home view
const S_MAX = SLOTS.length - 1;   // scroll runs over wall positions; a stacked pair shares one
// The walk loops, both ways and without end: after the last print the wall runs on to the title and
// the first print again. One lap is PERIOD wall positions (the prints, then the stretch with the
// title and the opening view). The ring is longer than a lap, so whatever stands along the walk
// (prints, lamps, title, plants, sunlight) is shown at the copy of its lap nearest the visitor; the
// copy it leaves and the one it takes are both far round the curve, out of sight (see rig()).
// The wall title (vinyl lettering) sits just before print 1: its centre TITLE_AT radians from it.
const TITLE_AT = -0.185;
const TITLE_W = 2.0;
// The last print hangs before the title with the same bare wall between them as between two prints
// (SPACING less a print's width), so walking on from it the title and print 1 come round as soon
// as the next print would.
const PERIOD = S_MAX + (SPACING - GALLERY_LONG / 2 + TITLE_W / 2 - TITLE_AT * R_OUT) / SPACING;
const LAP_FROM = S_MAX + 0.5 - PERIOD;   // a lap runs from just past the last print round to it again
const lapOf = (s) => Math.floor((s - LAP_FROM) / PERIOD);
const inLap = (s) => s - lapOf(s) * PERIOD;
const LAPS = 50;            // laps of scrolling on either side of the start: more than anyone walks
const WALK_ORDER = SLOTS.flat();   // every print in walking order (a stacked pair: upper, then lower)
const mod = (a, n) => ((a % n) + n) % n;
const STACK_LONG = 1.1;     // long edge of each print of a stacked pair while walking
const STACK_GAP = 0.16;     // gap between the two prints of a stacked pair (metres)

// Angle θ on a circle, matching three's CylinderGeometry convention.
const polar = (theta, r, y = 0) => new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r);
const inward = (theta) => new THREE.Vector3(-Math.sin(theta), 0, -Math.cos(theta));
const angleOf = (i) => i * STEP;

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const state = {
  focused: null,          // index of the open print
  preview: 'full',        // full | detail
  current: 0,
  scrollS: S_MIN,
  choice: {},
  cart: loadCart(),
};
PRINTS.forEach((p) => { state.choice[p.id] = { size: '30x45', finish: 'paper' }; });

/* ------------------------------------------------------------------ */
/* Renderer                                                            */
/* ------------------------------------------------------------------ */

const canvas = $('.stage');
// Ask for the next frame to be drawn, with the lamp's shadow redrawn (see "Drawing on demand").
let invalidate = () => {};
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });   // stencil: photos mask the lamp beam
// Device pixels per CSS pixel. The gallery: up to 2 (on a 3x phone the difference from 3 can't be
// seen in a moving 3D room, at under half the work); a phone that still can't keep up while moving
// steps down to 1.5, never lower (see adaptResolution). An opened print: the screen's full
// resolution (up to 3), so the photo is as sharp as the screen can show it.
const RATIO_OPEN = Math.min(devicePixelRatio, 3);
let walkRatio = Math.min(devicePixelRatio, 2);
let pixelRatio = walkRatio;
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// The lamp's shadow depends on the lamp and the objects, not on the camera: it is redrawn only when
// something in the scene changes, never just because the visitor walks.
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const FOG = new THREE.Color('#bdb7ad');
const scene = new THREE.Scene();
scene.background = FOG;
scene.fog = new THREE.Fog(FOG, 8, 30);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;

const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 120);   // near 5 cm: enough depth precision for mm-thin layers at 15 m
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const goalPos = new THREE.Vector3();
const goalLook = new THREE.Vector3();
let goalAngle = 0;    // the goal position's angle round the ring, counted on across laps
let camAngle = 0;     // the camera's, likewise (it trails the goal by far less than a lap)

scene.add(new THREE.HemisphereLight('#fff3df', '#8c7f70', 0.85));

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

// Building the scene's textures is heavy: between the big ones the page lets the browser draw a frame
// (the loading animation keeps moving; on Safari it is drawn on the page itself).
const pause = () => new Promise((r) => setTimeout(r, 0));

function canvasOf(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true }), w, h);
  return c;
}

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// Layered value noise: random grids drawn at several scales with smoothing.
function paintNoise(g, w, h, { scales = [4, 8, 16, 48, 160], alpha = 0.06, seed = 1 } = {}) {
  const rnd = rng(seed);
  for (const n of scales) {
    const small = canvasOf(n, Math.max(1, Math.round((n * h) / w)), (sg, sw, sh) => {
      const img = sg.createImageData(sw, sh);
      const px = img.data;   // read once: ImageData.data is a getter, slow inside a per-pixel loop
      for (let i = 0, o = 0; i < sw * sh; i++, o += 4) {
        const v = rnd() * 255;
        px[o] = v; px[o + 1] = v; px[o + 2] = v; px[o + 3] = 255;
      }
      sg.putImageData(img, 0, 0);
    });
    // The coarse layers are enlarged in two steps: high quality to a quarter of the size, then a plain
    // enlargement (visually the same: under half a level out of 255 on average; 35-40% faster).
    let src = small; let quality = 'high';
    if (small.width * 64 <= w) {
      const mw = Math.min(Math.round(w / 4), small.width * 16); const mh = Math.max(1, Math.round((mw * h) / w));
      src = canvasOf(mw, mh, (mg) => { mg.imageSmoothingEnabled = true; mg.imageSmoothingQuality = 'high'; mg.drawImage(small, 0, 0, mw, mh); });
      quality = 'low';
    }
    g.globalAlpha = alpha;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = quality;
    g.globalCompositeOperation = 'overlay';
    g.drawImage(src, 0, 0, w, h);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

function grain(g, w, h, amount = 10, seed = 7) {
  const img = g.getImageData(0, 0, g.canvas.width, g.canvas.height);   // device pixels, whatever the drawing scale
  const px = img.data; const n = px.length;   // same pixels as before, without re-reading the getter
  let s = seed;                               // rng(seed), inlined for the hot loop
  for (let i = 0; i < n; i += 4) {
    s = (s * 16807) % 2147483647;
    const d = (s / 2147483647 - 0.5) * amount;
    px[i] += d; px[i + 1] += d; px[i + 2] += d;
  }
  g.putImageData(img, 0, 0);
}

function tex(c, { repeat = [1, 1], color = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Board-formed concrete: one repeat is 4.8 m of wall, full height (top of canvas = ceiling).
// Formwork seams and tie holes, a cold joint where a second pour began, rust-brown drips below it.
const CONCRETE_SPAN = 4.8;
function concreteCanvas(seed, bump = false) {
  const W = 1536; const H = 1344; const pxm = W / CONCRETE_SPAN;
  const yAt = (m) => (ROOM_H - m) * pxm;   // height above the floor -> canvas y
  return canvasOf(W, H, (g) => {
    const rnd = rng(seed);
    g.fillStyle = bump ? '#808080' : '#b8b2a7';
    g.fillRect(0, 0, W, H);
    paintNoise(g, W, H, { scales: [3, 6, 14, 40, 120, 360], alpha: bump ? 0.35 : 0.13, seed: seed + 1 });
    // Each formwork panel cured a little differently.
    for (let k = 0; k < 4; k++) for (const [y0, y1] of [[0, yAt(2.4)], [yAt(2.4), H]]) {
      g.fillStyle = `rgba(${rnd() > 0.5 ? '255,250,240' : '60,52,44'},${bump ? 0 : 0.03 + rnd() * 0.05})`;
      g.fillRect(k * 384, y0, 384, y1 - y0);
    }
    // Pinholes / air voids.
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = bump ? 'rgba(0,0,0,0.6)' : `rgba(70,62,54,${0.25 + rnd() * 0.35})`;
      g.beginPath(); g.arc(rnd() * W, rnd() * H, 0.6 + rnd() * 1.8, 0, Math.PI * 2); g.fill();
    }
    // Drips: from the cold joint downwards, thin and uneven.
    const joint = yAt(3.05);
    if (!bump) for (let i = 0; i < 170; i++) {
      const x = rnd() * W; const len = (0.15 + Math.pow(rnd(), 1.6) * 2.4) * pxm; const wdt = 0.8 + rnd() * 3;
      const grad = g.createLinearGradient(0, joint, 0, joint + len);
      const a = 0.08 + rnd() * 0.2;
      grad.addColorStop(0, `rgba(92,78,62,${a})`); grad.addColorStop(1, 'rgba(92,78,62,0)');
      g.strokeStyle = grad; g.lineWidth = wdt;
      g.beginPath(); g.moveTo(x, joint);
      for (let y = joint; y < joint + len; y += 12) g.lineTo(x + Math.sin(y * 0.03 + i) * 1.5, y);
      g.stroke();
    }
    // Cold joint: an irregular ragged line with chalky efflorescence.
    g.strokeStyle = bump ? 'rgba(0,0,0,0.8)' : 'rgba(80,70,58,0.55)';
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= W; x += 6) g.lineTo(x, joint + Math.sin(x * 0.02) * 4 + (rnd() - 0.5) * 6);
    g.stroke();
    if (!bump) for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(236,232,222,${0.15 + rnd() * 0.35})`;
      g.beginPath(); g.ellipse(rnd() * W, joint + 4 + (rnd() - 0.5) * 14, 2 + rnd() * 9, 1 + rnd() * 3, 0, 0, Math.PI * 2); g.fill();
    }
    // Formwork seams: vertical every 1.2 m, horizontal at 2.4 m.
    const seam = (x0, y0, x1, y1) => {
      g.strokeStyle = bump ? 'rgba(0,0,0,0.85)' : 'rgba(78,70,60,0.45)'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      if (!bump) {
        g.strokeStyle = 'rgba(245,240,230,0.25)'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x0 + 2, y0 + 2); g.lineTo(x1 + 2, y1 + 2); g.stroke();
      }
    };
    for (let k = 0; k <= 4; k++) seam(k * 384, joint + 6, k * 384, H);
    seam(0, yAt(2.4), W, yAt(2.4));
    // Tie-rod holes, capped with grey plugs.
    for (let k = 0; k < 4; k++) for (const hm of [0.55, 1.95, 3.55]) for (const dx of [0.14]) {
      const x = k * 384 + dx * pxm; const y = yAt(hm);
      g.fillStyle = bump ? 'rgba(0,0,0,0.9)' : 'rgba(58,52,46,0.85)';
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
      if (!bump) { g.fillStyle = 'rgba(120,114,106,0.9)'; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
    }
    if (!bump) {
      // Grime toward the floor and under the ceiling.
      const ao = g.createLinearGradient(0, 0, 0, H);
      ao.addColorStop(0, 'rgba(50,42,34,0.3)'); ao.addColorStop(0.08, 'rgba(50,42,34,0)');
      ao.addColorStop(0.86, 'rgba(50,42,34,0)'); ao.addColorStop(1, 'rgba(40,34,28,0.4)');
      g.fillStyle = ao; g.fillRect(0, 0, W, H);
    }
    grain(g, W, H, bump ? 40 : 12, seed + 7);
  });
}

// Grey speckled resin floor, scuffed.
const floorCanvas = canvasOf(1024, 1024, (g, w, h) => {
  g.fillStyle = '#9d9a95';
  g.fillRect(0, 0, w, h);
  paintNoise(g, w, h, { scales: [3, 6, 12, 40, 120], alpha: 0.09, seed: 21 });
  const rnd = rng(99);
  for (let i = 0; i < 16000; i++) {           // fine speckle
    const v = rnd();
    g.fillStyle = v > 0.6 ? `rgba(235,232,226,${0.35 + rnd() * 0.4})` : v > 0.25 ? `rgba(55,52,50,${0.3 + rnd() * 0.4})` : `rgba(150,140,128,${0.4})`;
    g.fillRect(rnd() * w, rnd() * h, 0.8 + rnd() * 1.6, 0.8 + rnd() * 1.6);
  }
  for (let i = 0; i < 40; i++) {              // scuffs
    g.strokeStyle = `rgba(50,46,42,${0.04 + rnd() * 0.08})`; g.lineWidth = 1 + rnd() * 3;
    const x = rnd() * w; const y = rnd() * h;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (rnd() - 0.5) * 120, y + (rnd() - 0.5) * 60, x + (rnd() - 0.5) * 200, y + (rnd() - 0.5) * 80); g.stroke();
  }
  grain(g, w, h, 8);
});
const floorRough = canvasOf(512, 512, (g, w, h) => {
  g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, w, h);
  paintNoise(g, w, h, { scales: [4, 12, 40], alpha: 0.5, seed: 8 });
});

// Oak, grain running along the canvas height.
function oakCanvas(seed = 5) {
  return canvasOf(256, 1024, (g, w, h) => {
    g.fillStyle = '#b9a184';
    g.fillRect(0, 0, w, h);
    const rnd = rng(seed);
    for (let i = 0; i < 90; i++) {
      const x0 = rnd() * w; const amp = 2 + rnd() * 8; const f = 0.002 + rnd() * 0.006; const ph = rnd() * 6;
      g.strokeStyle = rnd() > 0.7 ? `rgba(110,85,60,${0.16 + rnd() * 0.18})` : `rgba(140,115,85,${0.08 + rnd() * 0.12})`;
      g.lineWidth = 0.6 + rnd() * 2.2;
      g.beginPath();
      for (let y = 0; y <= h; y += 8) g.lineTo(x0 + Math.sin(y * f + ph) * amp, y);
      g.stroke();
    }
    grain(g, w, h, 10);
  });
}
const oakV = oakCanvas(5);
const oakH = canvasOf(1024, 256, (g) => { g.translate(1024, 0); g.rotate(Math.PI / 2); g.drawImage(oakV, 0, 0); });

// Frame mouldings: straight, close grain running along each side, in the frame's own colour.
// Brown is matched to the dark walnut-espresso of the reference (מסגרת אלון כהה.png, about #4b3838).
function frameWood({ base, dark, light, seed, contrast = 1 }) {
  return canvasOf(256, 1024, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const rnd = rng(seed);
    for (let i = 0; i < 140; i++) {
      const x0 = rnd() * w; const amp = 0.5 + rnd() * 3; const f = 0.003 + rnd() * 0.01; const ph = rnd() * 6;
      const dk = rnd() > 0.45;
      g.strokeStyle = `rgba(${dk ? dark : light},${(dk ? 0.18 + rnd() * 0.3 : 0.08 + rnd() * 0.16) * contrast})`;
      g.lineWidth = 0.6 + rnd() * (dk ? 2.4 : 3.5);
      g.beginPath();
      for (let y = 0; y <= h; y += 8) g.lineTo(x0 + Math.sin(y * f + ph) * amp, y);
      g.stroke();
    }
    paintNoise(g, w, h, { scales: [8, 24, 64], alpha: 0.05 * contrast, seed: seed + 1 });
    grain(g, w, h, 6 * contrast, seed + 2);
  });
}
const turned = (v) => canvasOf(1024, 256, (g) => { g.translate(1024, 0); g.rotate(Math.PI / 2); g.drawImage(v, 0, 0); });
const WOOD = {
  // Matched under the neutral light of the product view, where the frame is chosen.
  oak: frameWood({ base: '#443131', dark: '26,15,15', light: '108,82,77', seed: 41 }),
  white: frameWood({ base: '#b6b6b6', dark: '138,138,138', light: '255,255,255', seed: 42, contrast: 0.55 }),
  black: frameWood({ base: '#1e1b1a', dark: '0,0,0', light: '92,82,76', seed: 43, contrast: 0.8 }),
};

// Fine paper tooth for the photographs (shows in the detail view).
const paperBump = canvasOf(512, 512, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  grain(g, w, h, 70, 13);
  paintNoise(g, w, h, { scales: [64, 200], alpha: 0.35, seed: 4 });
});

// Soft feathered rectangle (contact shadows).
function feather(n, inner, outer) {
  const data = new Uint8Array(n * n * 4);
  const edge = (t) => {
    const d = Math.min(t, 1 - t);
    const x = THREE.MathUtils.clamp((d - inner) / (outer - inner), 0, 1);
    return x * x * (3 - 2 * x);
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = Math.round(edge((x + 0.5) / n) * edge((y + 0.5) / n) * 255);
    data.set([a, a, a, 255], (y * n + x) * 4);   // alphaMap reads the green channel
  }
  const t = new THREE.DataTexture(data, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
const shadowTex = feather(128, 0.0, 0.32);

function radialTex(stops) {
  return tex(canvasOf(256, 256, (g) => {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    stops.forEach(([t, c]) => grad.addColorStop(t, c));
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  }));
}
const poolTex = radialTex([[0, 'rgba(255,244,226,1)'], [0.45, 'rgba(255,240,220,0.45)'], [1, 'rgba(255,240,220,0)']]);
const streakTex = tex(canvasOf(64, 512, (g, w, h) => {
  const a = g.createLinearGradient(0, 0, 0, h);
  a.addColorStop(0, 'rgba(255,250,240,0.9)'); a.addColorStop(1, 'rgba(255,250,240,0)');
  g.fillStyle = a; g.fillRect(0, 0, w, h);
  const b = g.createLinearGradient(0, 0, w, 0);   // soften the long edges
  b.addColorStop(0, 'rgba(0,0,0,1)'); b.addColorStop(0.3, 'rgba(0,0,0,0)'); b.addColorStop(0.7, 'rgba(0,0,0,0)'); b.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = b; g.fillRect(0, 0, w, h);
}));

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

const MAT = {
  hidden: new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.9 }),
  paper: new THREE.MeshStandardMaterial({ color: '#f4f2ec', roughness: 0.95 }),
  // Glass adds its reflections on top of the print and nothing else (no tinted veil).
  glass: new THREE.MeshStandardMaterial({
    color: '#000000', metalness: 0, roughness: 0.05, envMapIntensity: 0.5,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }),
  shadow: new THREE.MeshBasicMaterial({ color: '#000', alphaMap: shadowTex, transparent: true, depthWrite: false, opacity: 0.4 }),
  glow: new THREE.MeshBasicMaterial({ color: '#fffaf0', toneMapped: false }),
};

// The three wooden frames. Each has a horizontal and a vertical material so the grain runs
// along every side; the painted ones keep a faint grain in the bump map only.
const grainH = tex(oakH, { color: false });
const grainV = tex(oakV, { color: false });
const woodPair = (id, opts) => ['H', 'V'].map((d) => new THREE.MeshStandardMaterial({
  ...opts,
  map: tex(d === 'H' ? turned(WOOD[id]) : WOOD[id]),
  bumpMap: d === 'H' ? grainH : grainV, bumpScale: 0.3,
}));
const FRAME_MATS = {
  white: woodPair('white', { roughness: 0.5 }),
  black: woodPair('black', { roughness: 0.42 }),
  oak:   woodPair('oak', { roughness: 0.5 }),
};

/* ------------------------------------------------------------------ */
/* The corridor                                                        */
/* ------------------------------------------------------------------ */

const corridor = new THREE.Group();
scene.add(corridor);
const WALL_TEX = {};   // the print wall's concrete maps, reused by the vinyl title
await buildCorridor();

// A rig holds what stands at one place of the lap: a group at the ring's centre, turned by whole laps
// to the copy nearest the camera (updateRigs, every frame). baseS: its place in the lap (scroll units).
const rigs = [];
function rig(baseS, onMove) {
  const g = new THREE.Group();
  corridor.add(g);
  const r = { g, base: baseS * STEP, lap: 0, onMove };
  rigs.push(r);
  return r;
}
// camAngle: the camera's angle round the ring, counted on across laps (not wrapped at 2π). The
// camera looks on up the corridor and sees farther ahead than behind, so the swap points (half a lap
// either side) are centred a print ahead of it: far round the curve ahead, and well behind it.
const RIG_AHEAD = STEP;
function updateRigs(camAngle) {
  let moved = false;
  for (const r of rigs) {
    const lap = Math.round((camAngle + RIG_AHEAD - r.base) / (PERIOD * STEP));
    if (lap === r.lap) continue;
    r.lap = lap;
    r.g.rotation.y = lap * PERIOD * STEP;
    r.g.updateMatrixWorld(true);
    r.onMove?.();
    moved = true;
  }
  if (moved) invalidate();
}
// One rig per wall position: its print (or stacked pair), the print's shadow, its lamp and pool.
const slotRigs = SLOTS.map((_, slot) => rig(slot, () => slotMoved(slot)));

// A strip of curved wall centred on angle 0 (rotate it into place), for washes and shadows.
function wallPatch(r, width, height, mat) {
  const len = width / r;
  mat.side = THREE.BackSide;
  return new THREE.Mesh(new THREE.CylinderGeometry(r, r, height, 24, 1, true, -len / 2, len), mat);
}

// Ring on the floor whose u runs from the inner to the outer radius (for radial gradients).
function radialRing(r0, r1, mat, y = 0.002) {
  const geo = new THREE.RingGeometry(r0, r1, 256, 1);
  const pos = geo.attributes.position; const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    uv.setXY(i, (r - r0) / (r1 - r0), 0.5);
  }
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}

async function buildCorridor() {
  const concreteWall = async (r, seed, side) => {
    const reps = Math.round((2 * Math.PI * r) / CONCRETE_SPAN);
    await pause();
    const map = tex(concreteCanvas(seed), { repeat: [reps, 1] });
    await pause();
    const bumpMap = tex(concreteCanvas(seed, true), { color: false, repeat: [reps, 1] });
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, ROOM_H, 360, 1, true),
      new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 1.4, roughness: 0.93, side }),
    );
    wall.position.y = ROOM_H / 2;
    wall.receiveShadow = true;
    corridor.add(wall);
    return { map, bumpMap, reps };
  };
  WALL_TEX.outer = await concreteWall(R_OUT, 31, THREE.BackSide);
  await concreteWall(R_IN, 57, THREE.FrontSide);
  await pause();

  const fTex = tex(floorCanvas, { repeat: [R_OUT * 2 / 2.4, R_OUT * 2 / 2.4] });
  const fRough = tex(floorRough, { color: false, repeat: [R_OUT * 2 / 5, R_OUT * 2 / 5] });
  const floor = new THREE.Mesh(
    new THREE.RingGeometry(R_IN, R_OUT, 360, 1),
    new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.62, roughnessMap: fRough }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  corridor.add(floor);

  // Exposed concrete soffit.
  const ceilTex = tex(canvasOf(512, 512, (g, w, h) => {
    g.fillStyle = '#a8a298'; g.fillRect(0, 0, w, h);
    paintNoise(g, w, h, { scales: [4, 12, 40, 120], alpha: 0.07, seed: 83 });
    grain(g, w, h, 12, 3);
  }), { repeat: [6, 6] });
  const ceiling = new THREE.Mesh(
    new THREE.RingGeometry(R_IN, R_OUT, 360, 1),
    new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 1, emissive: '#9c968c', emissiveIntensity: 0.14 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM_H;
  corridor.add(ceiling);

  // Floor shading where it meets both walls.
  const aoOut = tex(canvasOf(256, 4, (g, w) => {
    const a = g.createLinearGradient(0, 0, w, 0);
    a.addColorStop(0, '#000'); a.addColorStop(1, '#fff');
    g.fillStyle = a; g.fillRect(0, 0, w, 4);
  }), { color: false });
  const aoIn = aoOut.clone(); aoIn.repeat.x = -1; aoIn.offset.x = 1;
  const aoMat = (map) => new THREE.MeshBasicMaterial({ color: '#2a241e', transparent: true, opacity: 0.4, alphaMap: map, depthWrite: false });
  corridor.add(radialRing(R_OUT - 0.6, R_OUT, aoMat(aoOut)));
  corridor.add(radialRing(R_IN, R_IN + 0.45, aoMat(aoIn)));

  // Grey painted steel skirting, as in the reference.
  const skirtMat = new THREE.MeshStandardMaterial({ color: '#8d9194', roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide });
  for (const r of [R_OUT - 0.01, R_IN + 0.01]) {
    const g = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.07, 360, 1, true), skirtMat);
    g.position.y = 0.035;
    g.receiveShadow = true;
    corridor.add(g);
  }

  // A conduit run along the soffit.
  const conduit = new THREE.Mesh(new THREE.TorusGeometry(R_IN + 0.12, 0.014, 8, 300),
    new THREE.MeshStandardMaterial({ color: '#a7a9aa', roughness: 0.4, metalness: 0.8 }));
  conduit.rotation.x = Math.PI / 2; conduit.position.y = ROOM_H - 0.22;
  corridor.add(conduit);
}


/* ------------------------------------------------------------------ */
/* Artwork: photograph + finish, built at real-world dimensions        */
/* ------------------------------------------------------------------ */

const loader = new THREE.TextureLoader();
loader.setCrossOrigin('anonymous');
const unitPlane = new THREE.PlaneGeometry(1, 1);
const paperBumpTex = tex(paperBump, { color: false });

// Built with the back of the object at z = 0 (the wall) and the front facing +z.
function buildArtwork(ex, longEdge, finishId) {
  const art = new THREE.Group();
  const w = ex.aspect >= 1 ? longEdge : longEdge * ex.aspect;
  const h = ex.aspect >= 1 ? longEdge / ex.aspect : longEdge;
  const add = (mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; art.add(mesh); return mesh; };
  const box = (bw, bh, bd, mat, x, y, z) => {
    const m = add(new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat));
    m.position.set(x, y, z);
    return m;
  };
  const glass = (gw, gh, z) => {
    const m = new THREE.Mesh(unitPlane, MAT.glass);
    m.scale.set(gw, gh, 1); m.position.z = z;
    art.add(m);
  };
  const photo = add(new THREE.Mesh(unitPlane, ex.photoMat));
  photo.scale.set(w, h, 1);
  photo.userData.index = ex.index;
  let depth = 0.004;

  if (finishId === 'paper') {
    // Photo 2 mm in front of its paper: enough for any depth buffer at the far end of the room.
    box(w, h, 0.0012, MAT.paper, 0, 0, 0.0026);
    photo.position.z = 0.0052;
  } else if (FRAME_MATS[finishId]) {
    // Thin classic wooden frame, no mat: a flat, square-edged moulding (one plane face, no step or
    // bevel) that covers the print's edge by a few mm, with the print behind glass.
    const [matH, matV] = FRAME_MATS[finishId];
    const b = Math.max(w, h) >= 0.8 ? 0.021 : 0.016;   // face width of the moulding
    const D = 0.03; const lip = 0.003;
    const iw = w - 2 * lip; const ih = h - 2 * lip;
    framePieces(box, iw, ih, b, D, matH, matV);
    // Backing board, 3 mm inside the moulding's outer edge so no face is shared with the frame.
    box(iw + 2 * b - 0.006, ih + 2 * b - 0.006, 0.003, MAT.hidden, 0, 0, 0.0015);
    box(w, h, 0.0012, MAT.paper, 0, 0, D - 0.0125);   // paper face 2.4 mm behind the photo
    photo.position.z = D - 0.0095;
    glass(iw, ih, D - 0.007);
    depth = D;
  }

  const bounds = new THREE.Box3().setFromObject(art);
  const size = bounds.getSize(new THREE.Vector3());
  // Print only, opened: taped up with two pieces of masking tape (added after measuring, so the
  // framing and the relative scale of the two sizes are unchanged).
  if (finishId === 'paper' && state.focused === ex.index) addTape(art, w, h, photo.position.z);
  return { art, photo, depth, outerW: size.x, outerH: size.y, centreY: bounds.getCenter(new THREE.Vector3()).y };
}

/* ---------- Masking tape (print-only finish in the product view) ---------- */

// Greige crepe-paper tape as in the references: #b9b09f with fine mottling and fibres along its
// length, softly wavy long edges, torn serrated ends, a couple of soft creases, one piece with a
// folded-over corner. Slightly translucent, like real masking tape.
const TAPE_ASPECT = 2.7;
function maskingTapeCanvas(seed, fold) {
  const W = 1024; const H = Math.round(W / TAPE_ASPECT);
  return canvasOf(W, H, (g) => {
    const rnd = rng(seed);
    // Outline: torn ends (irregular teeth), long edges with a slight wobble.
    const pts = [];
    const end = (x0, top, bottom, dir) => {
      const out = [];
      for (let y = top; y <= bottom; y += 5 + rnd() * 9) out.push([x0 + dir * (rnd() * 22 + (rnd() < 0.15 ? rnd() * 18 : 0)), y]);
      return out;
    };
    const top = 6; const bottom = H - 6;
    for (let x = 30; x <= W - 30; x += 24) pts.push([x, top + Math.sin(x * 0.011 + seed) * 1.6 + rnd() * 0.8]);
    pts.push(...end(W - 26, top, bottom, -1));
    for (let x = W - 30; x >= 30; x -= 24) pts.push([x, bottom + Math.sin(x * 0.013 + seed * 2) * 1.6 + rnd() * 0.8]);
    pts.push(...end(26, top, bottom, 1).reverse());
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.fillStyle = 'rgba(185,176,159,0.95)';
    g.fill();
    g.save(); g.clip();
    paintNoise(g, W, H, { scales: [5, 12, 30, 90], alpha: 0.16, seed: seed + 1 });
    // Paper fibres, mostly along the tape.
    for (let i = 0; i < 1400; i++) {
      const x = rnd() * W; const y = rnd() * H; const len = 4 + rnd() * 18; const a = (rnd() - 0.5) * 0.6;
      g.strokeStyle = rnd() > 0.45 ? `rgba(96,87,72,${0.08 + rnd() * 0.16})` : `rgba(238,232,218,${0.1 + rnd() * 0.18})`;
      g.lineWidth = 0.6 + rnd() * 1.1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle = rnd() > 0.5 ? `rgba(90,82,68,${0.12 + rnd() * 0.2})` : `rgba(242,237,224,${0.12 + rnd() * 0.2})`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
    }
    // Soft creases across the width: a shadow line with a highlight beside it.
    for (let k = 0; k < 3; k++) {
      let x = (0.2 + rnd() * 0.6) * W; let y = -4; const lean = (rnd() - 0.5) * 0.9;
      const path = [];
      while (y < H + 4) { path.push([x, y]); y += 10 + rnd() * 14; x += lean * 12 + (rnd() - 0.5) * 8; }
      for (const [dx, col, lw] of [[0, `rgba(84,76,62,${0.16 + rnd() * 0.12})`, 1.6], [2.4, `rgba(250,246,234,${0.18 + rnd() * 0.12})`, 2.2]]) {
        g.strokeStyle = col; g.lineWidth = lw;
        g.beginPath(); path.forEach(([px, py], i) => (i ? g.lineTo(px + dx, py) : g.moveTo(px + dx, py))); g.stroke();
      }
    }
    // Slightly darker along the long edges, where the crepe paper is compressed.
    const edge = g.createLinearGradient(0, 0, 0, H);
    edge.addColorStop(0, 'rgba(90,80,64,0.16)'); edge.addColorStop(0.06, 'rgba(90,80,64,0)');
    edge.addColorStop(0.94, 'rgba(90,80,64,0)'); edge.addColorStop(1, 'rgba(90,80,64,0.16)');
    g.fillStyle = edge; g.fillRect(0, 0, W, H);
    if (fold) {
      // Corner folded back on itself at the right end: a paler triangle with a crease along it.
      const fx = W - 26 - H * 0.42;
      g.fillStyle = 'rgba(214,206,190,0.92)';
      g.beginPath(); g.moveTo(fx, top); g.lineTo(W, top); g.lineTo(W, top + H * 0.42); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(80,72,58,0.45)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(fx, top); g.lineTo(W, top + H * 0.42); g.stroke();
    }
    g.restore();
    grain(g, W, H, 8, seed + 2);
  });
}
let tapeMats = null;
function addTape(art, w, h, photoZ) {
  if (!tapeMats) {
    tapeMats = [[71, true], [73, false]].map(([seed, fold]) => new THREE.MeshBasicMaterial({
      map: tex(maskingTapeCanvas(seed, fold)), transparent: true, depthWrite: false, toneMapped: false,
    }));
  }
  // Sized to the print and set like the reference, but pushed out past the corner: each piece is
  // centred just beyond it, so only a small wedge of tape lies over the picture.
  const s = Math.min(w, h); const L = 0.37 * s; const T = L / TAPE_ASPECT;
  const ox = 0.012 * s; const oy = 0.009 * s;
  [[w / 2 + ox, h / 2 + oy, -0.40, 0], [-w / 2 - ox, -h / 2 - oy, -0.34, 1]].forEach(([x, y, rot, i]) => {
    const t = new THREE.Mesh(unitPlane, tapeMats[i]);
    t.scale.set(L, T, 1);
    t.position.set(x, y, photoZ + 0.0009 + i * 0.0001);
    t.rotation.z = rot;
    t.renderOrder = 2;
    art.add(t);
  });
}

function framePieces(box, iw, ih, b, D, matH, matV) {
  box(iw + 2 * b, b, D, matH, 0, ih / 2 + b / 2, D / 2);
  box(iw + 2 * b, b, D, matH, 0, -ih / 2 - b / 2, D / 2);
  box(b, ih, D, matV, -iw / 2 - b / 2, 0, D / 2);
  box(b, ih, D, matV, iw / 2 + b / 2, 0, D / 2);
}

/* ---------- Prints in the corridor ---------- */

const exhibits = PRINTS.map((print, i) => {
  const theta = angleOf(print.slot);
  // Hung slightly off the curved wall so flat objects never sink into it.
  const group = new THREE.Group();
  group.position.copy(polar(theta, R_OUT - 0.035, HANG_Y));
  group.lookAt(0, HANG_Y, 0);
  slotRigs[print.slot].g.add(group);

  // The photograph is shown exactly as the file: its colour comes only from the emissive map at
  // full strength (lights, tone mapping and exposure don't touch it). Only in the raking Detail view
  // does a faint specular sheen show the paper tooth. Grey stand-in until the image loads.
  const photoMat = new THREE.MeshPhysicalMaterial({
    color: '#cfcac2', roughness: 0.85, metalness: 0, specularIntensity: 0, envMapIntensity: 0.4,
    bumpMap: paperBumpTex, bumpScale: 0,
    emissive: '#ffffff', emissiveIntensity: 0,
    // Marks its pixels in the stencil buffer so the lamp's beam haze is never drawn over the image.
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  // Sharper photos: the graphics card shows a shrunk photo by blending toward a half-size copy, which
  // softens the film grain and edges. A negative bias picks the larger copy instead: half a step in
  // the gallery (fine grain doesn't shimmer while walking), a full step on the opened print, so it is
  // drawn from the full-size pixels, as sharp as the screen can show.
  const photoBias = { value: PHOTO_BIAS.gallery };
  photoMat.onBeforeCompile = (shader) => {
    shader.uniforms.photoBias = photoBias;
    shader.fragmentShader = 'uniform float photoBias;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      THREE.ShaderChunk.emissivemap_fragment.replace('texture2D( emissiveMap, vEmissiveMapUv )', 'texture2D( emissiveMap, vEmissiveMapUv, photoBias )'),
    );
  };
  photoMat.customProgramCacheKey = () => 'photo-bias';

  // Contact shadow sits on the curved wall itself.
  const shadow = wallPatch(R_OUT - 0.004, 1, 1, MAT.shadow.clone());
  shadow.rotation.y = theta;
  slotRigs[print.slot].g.add(shadow);

  const ex = {
    print, index: i, slot: print.slot, tier: print.tier || null, theta, group, photoMat, photoBias, shadow,
    rig: slotRigs[print.slot], aspect: 1.5, built: null, lift: 0, liftGoal: 0, holder: new THREE.Group(),
  };
  group.add(ex.holder);

  ex.photoLevel = 0;   // 0 none, 1 tiny preview, 2 gallery size, 3 full size

  layoutExhibit(ex);
  return ex;
});

function layoutExhibit(ex, longEdge = ex.tier ? STACK_LONG : GALLERY_LONG, finishId = 'black') {
  invalidate();
  if (ex.built) ex.holder.remove(ex.built.art);
  ex.built = buildArtwork(ex, longEdge, finishId);
  ex.holder.add(ex.built.art);
  const { outerW, outerH, depth } = ex.built;
  const spread = 0.05 + depth * 2.2;
  const r = R_OUT - 0.004; const len = (outerW + spread * 2) / r;
  ex.shadow.geometry.dispose();
  ex.shadow.geometry = new THREE.CylinderGeometry(r, r, outerH + spread * 2, 24, 1, true, -len / 2, len);
  ex.shadow.material.opacity = 0.16 + Math.min(depth * 7, 0.3);
  if (state.focused !== ex.index) poseExhibit(ex);
}

// Where the print hangs on the wall. Gallery: its own position along the corridor (a stacked pair
// centred on the eye-level line, one above the other). Full screen: centred on the one spot of wall
// the view faces, or sliding along the wall to or from it (screenOffset).
function poseExhibit(ex) {
  const { outerH, depth, centreY } = ex.built;
  let theta = ex.theta;
  let y = HANG_Y;
  if (state.mode === 'full') {
    theta = screen.s * STEP + screenOffset(ex) / R_OUT - ex.rig.g.rotation.y;   // in its rig's turned frame
    y = HANG_Y - centreY;
  } else if (ex.tier) {
    const off = STACK_GAP / 2 + outerH / 2;
    y = HANG_Y + (ex.tier === 'up' ? off : -off) - centreY;
  }
  ex.group.position.copy(polar(theta, R_OUT - 0.035, y));
  ex.group.lookAt(0, y, 0);
  ex.shadow.rotation.y = theta;
  ex.shadow.position.y = y + centreY - depth * 0.9;
}

// The chosen size and finish while the print is open; otherwise the view's size in the gallery frame.
function relayout(ex) {
  if (state.focused === ex.index) {
    const { size, finish } = state.choice[ex.print.id];
    layoutExhibit(ex, sizeOf(size).long / 100, finish);
  } else if (state.mode === 'full') {
    layoutExhibit(ex, GALLERY_LONG);   // one at a time: the pairs' prints hang at full gallery size too
  } else {
    layoutExhibit(ex);
  }
}

/* ---------- Photos: a tiny blurred preview at once, then each print's photo, nearest first ---------- */
// photos/t/: 64 px previews (2 KB each), all loaded straight away so no frame is ever empty.
// photos/m/: 1600 px gallery versions for phones. Full size (photos/) on computers, and on phones
// only for the print that is opened. Decoding happens off the main thread (img.decode()).
const PHOTO = {
  preview: (p) => p.src.replace('photos/', 'photos/t/'),
  // ?v=2: the 1600 px versions (browsers keep photos a week; a new tag makes them fetch the new ones).
  gallery: (p) => (COARSE || isNarrow() ? p.src.replace('photos/', 'photos/m/') + '?v=2' : p.src),
  full: (p) => p.src,
};
async function loadImage(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}
function applyPhoto(ex, img, level) {
  if (level <= ex.photoLevel) return;
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = level === 1 ? 1 : renderer.capabilities.getMaxAnisotropy();
  t.needsUpdate = true;
  const old = ex.photoMat.emissiveMap;
  const aspect = img.naturalWidth / img.naturalHeight;
  // The tiny preview's rounding is ~1%: keep the shape from the larger file once there is one.
  const reshape = ex.photoLevel === 0 || Math.abs(aspect - ex.aspect) > 0.002;
  if (ex.photoLevel === 0 || level >= 2) ex.aspect = aspect;
  ex.photoLevel = level;
  const photoMat = ex.photoMat;
  photoMat.emissiveMap = t;
  photoMat.emissiveIntensity = 1;
  photoMat.color.set('#000000');      // no diffuse: the lamp can't warm or brighten the image
  photoMat.toneMapped = false;        // no tone curve: pixel values stay the file's
  photoMat.needsUpdate = true;
  if (old) old.dispose();
  if (reshape) relayout(ex);
  invalidate();
}
// Gallery-size photos, two (phones) or four at a time, always the nearest to where the visitor is.
const photoQueue = { running: 0, max: COARSE ? 2 : 4 };
function loadNextPhotos() {
  while (photoQueue.running < photoQueue.max) {
    const here = state.focused !== null ? exhibits[state.focused].slot
      : state.mode === 'full' ? exhibits[screenPrint(0)].slot : Math.max(0, inLap(state.scrollS));
    // Round the loop, prints ahead (to the left) counting a little nearer than those behind.
    const rel = (ex) => { const d = mod(ex.slot - here, PERIOD); return d > PERIOD / 2 ? d - PERIOD : d; };
    const dist = (ex) => Math.abs(rel(ex)) - (rel(ex) > 0 ? 0.3 : 0) + (ex.tier === 'bottom' ? 0.01 : 0);
    const ex = exhibits.filter((e) => !e.galleryRequested).sort((a, b) => dist(a) - dist(b))[0];
    if (!ex) return;
    ex.galleryRequested = true;
    photoQueue.running += 1;
    const url = PHOTO.gallery(ex.print);
    loadImage(url)
      .then((img) => { applyPhoto(ex, img, url === PHOTO.full(ex.print) ? 3 : 2); markLoaded(); })
      .catch(() => markLoaded())
      .finally(() => { photoQueue.running -= 1; loadNextPhotos(); });
  }
}
// Full size for the print that is opened (phones; on computers the gallery photo is already full).
function loadFullPhoto(ex) {
  if (ex.photoLevel >= 3 || ex.fullRequested) return;
  ex.fullRequested = true;
  loadImage(PHOTO.full(ex.print)).then((img) => applyPhoto(ex, img, 3)).catch(() => { ex.fullRequested = false; });
}

// The gallery shows once the scene is built, the previews are in and the nearest photos have
// arrived (or after a short wait), so the loading screen never stays up for the whole set.
let loadedCount = 0;
function markLoaded() {
  loadedCount += 1;
  if (loadedCount >= Math.min(2, PRINTS.length)) galleryReady();
}
setTimeout(() => galleryReady(), 5000);
function galleryReady() {
  if (document.body.classList.contains('is-loaded')) return;
  document.body.classList.add('is-loaded');
  reveal();
}

/* ---------- Loading screen out (styles.css .loader, film loader in index.html) ---------- */
// The film logo finishes developing and settles sharp, then glides and shrinks onto the top bar's
// logo while the loading screen fades and the gallery settles in; the logo image takes over where it
// lands. Opened straight on a print, with reduced motion, or if the film could not be drawn: a fade.
const loaderEl = $('.loader');
function reveal() {
  const film = window.__loader;
  const settled = () => { document.body.classList.add('is-revealed'); setTimeout(showHint, 250); };
  const gone = () => { loaderEl.remove(); film?.stop(); };
  loaderEl.style.pointerEvents = 'none';   // the gallery is ready: it takes scrolls and taps from now on
  if (reduceMotion || state.focused !== null || !film || loaderEl.classList.contains('is-still') || !loaderEl.animate) {
    settled();
    loaderEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduceMotion ? 250 : 700, easing: 'ease-out', fill: 'forwards' }).finished.then(gone);
    return;
  }
  film.finish().then(() => {
    const logo = $('.loader__logo', loaderEl);
    const a = logo.getBoundingClientRect(), b = $('.brand img').getBoundingClientRect();
    const glide = logo.animate([{ transform: 'none' }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${b.height / a.height})` }],
      { duration: 1500, easing: 'cubic-bezier(0.65, 0, 0.3, 1)', fill: 'forwards' });
    $('.loader__bg', loaderEl).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1300, delay: 250, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' });
    canvas.animate([{ transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 2000, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    glide.finished.then(() => {
      settled();
      logo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, delay: 100, fill: 'forwards' }).finished.then(gone);
    });
  });
}

/* ---------- How to move on (styles.css .intro) ---------- */
// Over the opening view once the gallery has landed: "scroll to continue" with a finger showing the
// way. Gone for good after the first scroll, swipe, wheel, key that moves, click or tap, or once the
// visitor opens a print or the full-screen view; never shown when the page opens on a print.
const intro = $('.intro');
let hintDone = false;
function showHint() {
  if (hintDone) return;
  if (state.focused !== null || state.mode !== 'gallery' || Math.abs(state.scrollS - S_MIN) > 0.01) { endHint(); return; }
  intro.classList.add('is-on');
}
function endHint() {
  if (hintDone) return;
  hintDone = true;
  intro.classList.remove('is-on');
  setTimeout(() => intro.remove(), 1000);
  removeEventListener('wheel', endHint); removeEventListener('touchmove', endHint);
  removeEventListener('keydown', hintKey);
}
const hintKey = (e) => { if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', ' ', 'End', 'Home', 'Enter', 'Escape'].includes(e.key)) endHint(); };
addEventListener('wheel', endHint, { passive: true });
addEventListener('touchmove', endHint, { passive: true });
// A click or tap while it shows only dismisses it: the click that follows is dropped, so nothing
// underneath opens; a swipe or drag that starts the same way still moves the gallery.
addEventListener('pointerdown', () => {
  if (hintDone) return;
  const shown = intro.classList.contains('is-on');
  endHint();
  if (!shown) return;
  const drop = (e) => { e.preventDefault(); e.stopPropagation(); };
  addEventListener('click', drop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', drop, true), 800);
}, true);
addEventListener('keydown', hintKey);

/* ---------- Light: sunny windows for the space, a lamp for the print in front ---------- */

const WINDOW_LEAD = 0.3;   // windows sit this far (radians) before the print they face

// Wall-arm spots, as in the reference (lights.jpeg): a thin black arm reaches straight out from the
// print wall near the ceiling, a short stem drops to a U-yoke, and a finned can head pivots in the
// yoke, tilted back at the print. Only ONE lamp is ever on: the lamp of the print in front (or the
// open print). The old one fades out completely before the new one fades in. At the landing/home
// view every lamp is off. The active lamp shows a lit bulb, a glow and a visible beam cone.
const LAMP_COLOR = '#ffb46e';   // ~2700 K amber
const LAMP_POWER = 42;
const LAMP_ANGLE = 0.5;         // cone half-angle in radians
const LAMP_PENUMBRA = 0.62;
const ARM_Y = 3.55;             // arm height on the wall
const ARM_L = 1.3;              // how far the arm reaches out from the wall
const HEAD_Z = ARM_L - 0.04;    // yoke pivot, distance from the wall
const HEAD_DROP = 0.17;         // yoke pivot, below the arm
const HEAD_FWD = 0.02;          // the can's centre sits this far in front of the pivot
const FRONT_Z = HEAD_FWD + 0.095; // front bezel along the head's axis
const POOL_OPACITY = 0.3;       // painted warm pool on the wall, only under the active lamp
const BEAM_OPACITY = 0.32;      // peak alpha of the visible beam
const FOCUS_DIM = 0.6;          // an open print gets 60% of the spot, so the photograph keeps its colour
const SCREEN_DIM = 0.4;         // full screen: the view is close to the wall, so the spot and its pool are dimmed
const LAMP_FADE_OUT = 6;        // per second
const LAMP_FADE_IN = 3;         // per second
let lampLevel = 1;

// The single shadow-casting spot, moved to whichever lamp is on.
const spot = new THREE.SpotLight(LAMP_COLOR, 0, 0, LAMP_ANGLE, LAMP_PENUMBRA, 1.4);
spot.castShadow = true;
spot.shadow.mapSize.setScalar(2048);
spot.shadow.bias = -0.0002;
spot.shadow.normalBias = 0.01;
spot.shadow.camera.near = 0.3;
scene.add(spot, spot.target);

const lampAim = (theta) => polar(theta, R_OUT, HANG_Y - 0.12);   // a little low, so the pool runs down the wall
// Tilt of the head about the yoke pivot so its axis points at the aim point (fixture-local frame).
const HEAD_PITCH = Math.atan2(-((HANG_Y - 0.12) - (ARM_Y - HEAD_DROP)), -HEAD_Z);

// Visible beam: an open cone, brightest at the lens, fading along its length and at its silhouette
// edges, added on top of the scene. The wall and prints clip it by depth.
const beamVert = /* glsl */`
  varying float vT;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vT = uv.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const beamFrag = /* glsl */`
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vT;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float along = pow(1.0 - vT, 1.6) * smoothstep(0.0, 0.04, vT);
    float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.4);
    gl_FragColor = vec4(uColor * along * edge * uOpacity, 1.0);
  }`;

// One lamp per wall position (a stacked pair shares its lamp).
const lamps = [];
{
  const g = (geo) => geo;
  // Fixture (fixture-local: +z into the room, y up): wall rose, arm, knuckle, stem, U-yoke, pivot bolt.
  const P = new THREE.Vector3(0, ARM_Y - HEAD_DROP, HEAD_Z);   // pivot
  const YX = 0.098;                                           // half-width of the yoke
  const YT = P.y + 0.13;                                      // yoke crossbar height
  const fixtureGeo = mergeGeometries([
    g(new THREE.CylinderGeometry(0.045, 0.045, 0.018, 32)).rotateX(Math.PI / 2).translate(0, ARM_Y, 0.009),
    g(new THREE.CylinderGeometry(0.02, 0.026, 0.04, 20)).rotateX(Math.PI / 2).translate(0, ARM_Y, 0.038),
    g(new THREE.CylinderGeometry(0.011, 0.011, HEAD_Z - 0.05, 12)).rotateX(Math.PI / 2).translate(0, ARM_Y, 0.05 + (HEAD_Z - 0.05) / 2),
    g(new THREE.SphereGeometry(0.017, 16, 12)).translate(0, ARM_Y, HEAD_Z),
    g(new THREE.CylinderGeometry(0.009, 0.009, ARM_Y - YT, 10)).translate(0, (ARM_Y + YT) / 2, HEAD_Z),
    g(new THREE.BoxGeometry(2 * YX + 0.012, 0.012, 0.026)).translate(0, YT, HEAD_Z),
    g(new THREE.BoxGeometry(0.008, YT - P.y + 0.006, 0.026)).translate(-YX, (YT + P.y) / 2, HEAD_Z),
    g(new THREE.BoxGeometry(0.008, YT - P.y + 0.006, 0.026)).translate(YX, (YT + P.y) / 2, HEAD_Z),
    g(new THREE.CylinderGeometry(0.006, 0.006, 2 * YX, 10)).rotateZ(Math.PI / 2).translate(0, P.y, HEAD_Z),
    g(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 20)).rotateZ(Math.PI / 2).translate(-YX - 0.01, P.y, HEAD_Z),
    g(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 20)).rotateZ(Math.PI / 2).translate(YX + 0.01, P.y, HEAD_Z),
  ].map((x) => x.toNonIndexed()));
  // Head (head-local: +z along the beam): can body, tapered back cap, cooling fins, front bezel, side bosses.
  const fins = [0, 1, 2, 3, 4].map((k) => g(new THREE.CylinderGeometry(0.083, 0.083, 0.006, 36)).rotateX(Math.PI / 2).translate(0, 0, HEAD_FWD - 0.082 + k * 0.016));
  const headGeo = mergeGeometries([
    g(new THREE.CylinderGeometry(0.072, 0.072, 0.19, 36, 1, true)).rotateX(Math.PI / 2).translate(0, 0, HEAD_FWD),
    g(new THREE.CylinderGeometry(0.072, 0.056, 0.02, 36)).rotateX(Math.PI / 2).translate(0, 0, HEAD_FWD - 0.105),
    ...fins,
    g(new THREE.TorusGeometry(0.073, 0.007, 10, 40)).translate(0, 0, FRONT_Z),
    g(new THREE.CylinderGeometry(0.02, 0.02, 2 * 0.084, 16)).rotateZ(Math.PI / 2),
  ].map((x) => x.toNonIndexed()));
  // Inside the can: a bright conical reflector and a PAR-style bulb whose dome stands proud of the
  // bezel, so the bulb reads from the walking camera, which sees the head mostly from the side.
  const reflGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.068, 0.028, 0.08, 36, 1, true).rotateX(Math.PI / 2).translate(0, 0, FRONT_Z - 0.045),
    new THREE.CircleGeometry(0.028, 24).translate(0, 0, FRONT_Z - 0.085),
    new THREE.CylinderGeometry(0.012, 0.014, 0.06, 14).rotateX(Math.PI / 2).translate(0, 0, FRONT_Z - 0.055),
  ].map((x) => x.toNonIndexed()));
  const bulbGeo = new THREE.SphereGeometry(0.036, 28, 18).scale(1, 1, 0.9).translate(0, 0, FRONT_Z - 0.004);

  const black = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide });
  const poolMat = new THREE.MeshBasicMaterial({
    color: LAMP_COLOR, map: poolTex, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const glowMat = new THREE.SpriteMaterial({
    map: poolTex, color: LAMP_COLOR, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });

  SLOTS.forEach((members, slot) => {
    const th = angleOf(slot);
    const fixture = new THREE.Group();
    fixture.position.copy(polar(th, R_OUT, 0));
    fixture.lookAt(0, 0, 0);                       // local +z points into the room, away from the wall
    fixture.add(new THREE.Mesh(fixtureGeo, black));

    const head = new THREE.Group();
    head.position.copy(P);
    head.rotation.x = HEAD_PITCH;
    head.add(new THREE.Mesh(headGeo, black));
    const refl = new THREE.MeshStandardMaterial({
      color: '#d8d2c8', roughness: 0.22, metalness: 0.85, side: THREE.DoubleSide,
      emissive: LAMP_COLOR, emissiveIntensity: 0,
    });
    head.add(new THREE.Mesh(reflGeo, refl));
    const bulb = new THREE.MeshStandardMaterial({
      color: '#efe8dc', roughness: 0.35, emissive: '#ffe3bd', emissiveIntensity: 0, toneMapped: false,
    });
    head.add(new THREE.Mesh(bulbGeo, bulb));
    const glow = new THREE.Sprite(glowMat.clone());
    glow.position.z = FRONT_Z + 0.04;
    glow.scale.setScalar(0.5);
    glow.visible = false;
    head.add(glow);
    fixture.add(head);
    slotRigs[slot].g.add(fixture);

    // Beam cone from the bezel to (past) the wall; depth clips it where it meets the wall.
    fixture.updateWorldMatrix(true, true);
    const front = head.localToWorld(new THREE.Vector3(0, 0, FRONT_Z));
    const aim = lampAim(th);
    const len = front.distanceTo(aim) + 0.7;
    const r0 = 0.066; const r1 = r0 + Math.tan(LAMP_ANGLE * 0.82) * len;
    const beamGeo = new THREE.CylinderGeometry(r1, r0, len, 48, 1, true).translate(0, len / 2, 0).rotateX(Math.PI / 2);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: beamVert, fragmentShader: beamFrag,
      uniforms: { uColor: { value: new THREE.Color(LAMP_COLOR) }, uOpacity: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      // Skip pixels where a photograph is: the artwork stays exactly as the file.
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.z = FRONT_Z;
    beam.renderOrder = 3;
    beam.visible = false;
    head.add(beam);

    // Painted pool: a tall warm oval behind the print, only while this lamp is on.
    const pool = wallPatch(R_OUT - 0.006, 2.7, 3.3, poolMat.clone());
    pool.rotation.y = th;
    pool.position.y = HANG_Y + 0.2;
    pool.renderOrder = 1;
    pool.visible = false;
    slotRigs[slot].g.add(pool);

    const lamp = {
      slot, rig: slotRigs[slot], level: 0, bulb, refl, glow, beam, pool,
      pos: head.localToWorld(new THREE.Vector3(0, 0, FRONT_Z - 0.03)),   // the bulb
      aim,
    };
    lamps.push(lamp);
    members.forEach((i) => { exhibits[i].lamp = lamp; });
  });
}

// Which print's lamp should be on: the open print, else the print in front (full screen: the lamp over
// the spot the view faces); none at the opening view or on the stretch with the title. Hand-off has a
// little hysteresis, so scrolling back and forth near the midpoint between two prints doesn't toggle
// their lamps on and off.
let lampFor = -1;
function activeLamp() {
  if (state.focused !== null) return (lampFor = PRINTS[state.focused].slot);
  if (state.mode === 'full') return (lampFor = screen.slot);
  const u = inLap(state.scrollS);
  if (u < LANDING_END) return (lampFor = -1);
  const s = THREE.MathUtils.clamp(u, 0, S_MAX);
  if (lampFor < 0 || Math.abs(s - lampFor) > 0.6) lampFor = THREE.MathUtils.clamp(Math.round(s), 0, S_MAX);
  return lampFor;
}

function updateLamps(dt) {
  const active = activeLamp();
  const level = state.focused !== null ? FOCUS_DIM : state.mode === 'full' ? SCREEN_DIM : 1;
  lampLevel += (level - lampLevel) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 4));
  // Strictly one at a time: everything else fades to zero before the active lamp starts to rise.
  let othersOn = false;
  for (const L of lamps) {
    if (L.slot === active) continue;
    L.level = reduceMotion ? 0 : Math.max(0, L.level - dt * LAMP_FADE_OUT);
    if (L.level > 0) othersOn = true;
  }
  if (active >= 0) {
    const L = lamps[active];
    if (!othersOn) L.level = reduceMotion ? 1 : Math.min(1, L.level + dt * LAMP_FADE_IN);
  }
  let lit = null;
  for (const L of lamps) {
    const k = THREE.MathUtils.smoothstep(L.level, 0, 1);
    const on = k > 0.001;
    if (on) lit = L;
    L.bulb.emissiveIntensity = 4 * k;
    L.refl.emissiveIntensity = 0.55 * k;
    L.glow.visible = on; L.glow.material.opacity = k;
    L.beam.visible = on; L.beam.material.uniforms.uOpacity.value = BEAM_OPACITY * k * lampLevel;
    L.pool.visible = on; L.pool.material.opacity = POOL_OPACITY * k * lampLevel;
  }
  if (lit) {
    // The lamp's bulb and aim in the room: turned with its rig.
    const turn = lit.rig.g.rotation.y; const up = new THREE.Vector3(0, 1, 0);
    const pos = lit.pos.clone().applyAxisAngle(up, turn); const aim = lit.aim.clone().applyAxisAngle(up, turn);
    if (!spot.position.equals(pos) || !spot.target.position.equals(aim)) renderer.shadowMap.needsUpdate = true;
    spot.position.copy(pos);
    spot.target.position.copy(aim);
    spot.intensity = LAMP_POWER * lampLevel * THREE.MathUtils.smoothstep(lit.level, 0, 1);
  } else {
    spot.intensity = 0;
  }
  // Still fading (a frame to draw) or settled.
  const settled = lamps.every((L) => L.level === 0 || L.level === 1) && Math.abs(lampLevel - level) < 1e-4;
  return !settled;
}

// Exhibition title on the wall right of the first print, in white vinyl lettering, set like the
// reference: two solid lines and an outlined word stepped in below them.
const WALL_TITLE = { theta: angleOf(0) + TITLE_AT, w: TITLE_W, h: 1.3, y: 2.12 };
let wallTitle = null;   // its rig (hidden in the full-screen view, where only the print hangs on the wall)
{
  const PX = 1000;   // canvas pixels per metre
  const W = Math.round(WALL_TITLE.w * PX); const H = Math.round(WALL_TITLE.h * PX);
  const c = canvasOf(W, H, () => {});
  const t = tex(c);
  t.repeat.x = -1;   // the wall is seen from inside the cylinder
  const draw = () => {
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    const face = (size) => `400 ${size}px "Trattatello", "Apple Chancery", "Palatino", serif`;
    // Fit from the face's real ink box, so a wide or tall face (Trattatello) never clips.
    g.font = face(100);
    const widest = Math.max(...['Eviatar', 'Berkovich', 'PRINTS'].map((t) => g.measureText(t).width)) / 100;
    const m = g.measureText('EviatarBerkovichPRINTS');
    const asc = m.actualBoundingBoxAscent / 100; const desc = m.actualBoundingBoxDescent / 100;
    const LEAD = 1.0;                                     // line spacing, in font sizes
    const fs = Math.min((W * 0.94) / widest, (H * 0.94) / (asc + desc + 2 * LEAD));
    const lead = fs * LEAD;
    const top = (H - fs * (asc + desc + 2 * LEAD)) / 2 + fs * asc;
    g.font = face(fs);
    g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    g.textBaseline = 'alphabetic';
    g.fillText('Eviatar', 0, top);
    g.fillText('Berkovich', 0, top + lead);
    g.lineWidth = Math.max(3, fs * 0.022);
    g.lineJoin = 'round';
    const wPrints = g.measureText('PRINTS').width;
    g.strokeText('PRINTS', Math.min(g.measureText('Eviatar').width * 0.55, W - wPrints - g.lineWidth), top + 2 * lead);
    t.needsUpdate = true;
    invalidate();
  };
  // Draw once the brand face is ready (or with the fallback after 3 s), never in the wrong font first;
  // if the face arrives later than that (a slow connection), redraw in it.
  const face = document.fonts.load(`400 100px "Trattatello"`);
  let drawn = false;
  Promise.race([face, new Promise((r) => setTimeout(r, 3000))]).then(() => { drawn = true; draw(); }, draw);
  face.then(() => { if (drawn) draw(); }, () => {});
  // Vinyl sticker: the letters take the exact relief and grime of the concrete under them. The wall's
  // own bump and colour maps are re-mapped onto this patch so every pinhole, seam and cold-joint ridge
  // lines up with the wall around the letters.
  const r = R_OUT - 0.008; const len = WALL_TITLE.w / r;
  const k = WALL_TEX.outer.reps / (2 * Math.PI);
  const onWall = (src) => {
    const m = src.clone(); m.needsUpdate = true;
    m.repeat.set(k * len, WALL_TITLE.h / ROOM_H);
    m.offset.set(k * (WALL_TITLE.theta - len / 2), (WALL_TITLE.y - WALL_TITLE.h / 2) / ROOM_H);
    return m;
  };
  const mat = new THREE.MeshStandardMaterial({
    map: t, transparent: true, depthWrite: false, roughness: 0.42,
    bumpMap: onWall(WALL_TEX.outer.bumpMap), bumpScale: 1.4,          // same relief as the wall
    aoMap: onWall(WALL_TEX.outer.map), aoMapIntensity: 0.35,          // concrete mottling shows through
    emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.3,      // vinyl stays white in the shade
  });
  const title = wallPatch(r, WALL_TITLE.w, WALL_TITLE.h, mat);
  title.rotation.y = WALL_TITLE.theta;
  title.position.y = WALL_TITLE.y;
  title.renderOrder = 2;
  // On another lap the title sits on another stretch of concrete: its relief and mottling follow.
  const titleRig = rig(WALL_TITLE.theta / STEP, () => {
    for (const m of [mat.bumpMap, mat.aoMap]) m.offset.x = k * (WALL_TITLE.theta + titleRig.g.rotation.y - len / 2);
  });
  titleRig.g.add(title);
  wallTitle = titleRig.g;
}

// One sun for the whole building. Because the inner wall curves, every window meets it at a
// different angle, so each throws its own patch: square and bright, long and slanted, faint, or none.
const SUN_AZIMUTH = 0.9;   // direction the light travels across the floor (radians, same convention as polar())
const SUN_ELEVATION = THREE.MathUtils.degToRad(31);
const SUN_DIR = new THREE.Vector3(
  Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION), -Math.sin(SUN_ELEVATION), Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
);

{
  const softEdge = feather(64, 0.0, 0.14);
  const rnd = rng(77);
  // Window openings (never drawn: from the corridor they're always out of view; only the sunlight
  // they throw on the floor is). Types: [columns, rows, width, sill height, height].
  const TYPES = [[3, 4, 1.5, 0.85, 2.7], [2, 3, 1.15, 0.95, 2.4], [4, 5, 1.8, 0.7, 2.9], [3, 3, 1.4, 1.1, 2.2], [2, 5, 1.0, 0.75, 2.8]];
  // One lap's windows, a print apart; the lap isn't a whole number of prints long, so the gap where
  // one lap's run meets the next is a little longer (never shorter, so no two overlap).
  for (let i = -2; i <= PERIOD - 3; i++) {
    const th = angleOf(i) - WINDOW_LEAD;
    const [cols, rows, W, sill, H] = TYPES[Math.floor(rnd() * TYPES.length)];
    const facing = Math.cos(th - SUN_AZIMUTH);            // how squarely the sun meets this window
    const cy = sill + H / 2;

    const win = new THREE.Object3D();                       // the opening's frame of reference
    const b = 0.035;
    win.position.copy(polar(th, R_IN + 0.02, cy));
    win.lookAt(polar(th, R_OUT, cy));
    if (facing < 0.12) continue;                            // this window faces away from the sun

    // Project every pane through the window onto the floor along the sun direction.
    win.updateMatrixWorld();
    const pos = []; const uv = []; const idx = [];
    const toFloor = (local) => {
      const p = win.localToWorld(local);
      return p.addScaledVector(SUN_DIR, p.y / -SUN_DIR.y).setY(0.006);
    };
    const pw = W / cols; const ph = H / rows; const m = b * 0.5;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const x0 = -W / 2 + c * pw + m; const x1 = x0 + pw - 2 * m;
      const y0 = -H / 2 + r * ph + m; const y1 = y0 + ph - 2 * m;
      const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => toFloor(new THREE.Vector3(x, y, 0)));
      if (corners.some((p) => Math.hypot(p.x, p.z) > R_OUT - 0.03)) continue;   // falls beyond the room
      const base = pos.length / 3;
      corners.forEach((p) => pos.push(p.x, p.y, p.z));
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    // Grazing sun spreads the same light over a longer patch, so it reads fainter; a passing cloud dims some.
    const strength = THREE.MathUtils.clamp(facing, 0, 1) * (0.75 + rnd() * 0.25);
    const patch = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: '#ffe5b8', alphaMap: softEdge, transparent: true, opacity: 0.62 * strength,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    }));
    patch.renderOrder = 1;
    rig(th / STEP).g.add(patch);
  }
}

/* ---------- Furnishings ---------- */

await pause();

const FURN = {
  walnut: new THREE.MeshStandardMaterial({ map: tex(oakV), color: '#7a5236', roughness: 0.5 }),
  walnutH: new THREE.MeshStandardMaterial({ map: tex(oakH), color: '#7a5236', roughness: 0.5 }),
  leather: new THREE.MeshStandardMaterial({
    color: '#8f5734', roughness: 0.5,
    bumpMap: tex(canvasOf(256, 256, (g, w, h) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); grain(g, w, h, 60, 19); paintNoise(g, w, h, { scales: [16, 48], alpha: 0.4, seed: 5 }); }), { color: false, repeat: [3, 3] }),
    bumpScale: 0.35,
  }),
  blackMetal: new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.45, metalness: 0.6 }),
};

const mesh = (geo, mat, x = 0, y = 0, z = 0, parent) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
};
// Put an object on the floor at (theta, r) with its front (+z) facing the outer wall or the walker.
const decor = [];
function place(obj, theta, r, faceOut, turn = 0, name = 'decor') {
  obj.name = name;
  obj.traverse((o) => { o.userData.owner = name; });
  obj.position.copy(polar(theta, r));
  const t = polar(theta, faceOut ? r + 1 : r - 1);
  obj.lookAt(t.x, 0, t.z);
  obj.rotateY(turn);
  obj.traverse((o) => { if (o.isMesh) decor.push(o); });
  rig(theta / STEP).g.add(obj);
  return obj;
}

/* Rugs */

function persianRugCanvas(seed) {
  // Mashhad-style: madder-red field, navy medallion with a gold heart, navy corner spandrels,
  // a wide navy border between ivory guard stripes, all densely filled with small flowers.
  const W = 1024; const H = 1400;
  return canvasOf(W, H, (g) => {
    const rnd = rng(seed);
    const flowers = (x0, y0, x1, y1, n, palette, rMax = 7) => {
      for (let i = 0; i < n; i++) {
        const x = x0 + rnd() * (x1 - x0); const y = y0 + rnd() * (y1 - y0);
        const r = 2 + rnd() * rMax; const col = palette[Math.floor(rnd() * palette.length)];
        g.fillStyle = col;
        if (rnd() > 0.5) {
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2 + rnd();
            g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, r * 0.55, r * 0.3, a, 0, Math.PI * 2); g.fill();
          }
        } else {
          g.beginPath(); g.ellipse(x, y, r, r * (0.4 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2); g.fill();
        }
      }
    };
    const vines = (x0, y0, x1, y1, n, col) => {
      g.strokeStyle = col; g.lineWidth = 1.6;
      for (let i = 0; i < n; i++) {
        let x = x0 + rnd() * (x1 - x0); let y = y0 + rnd() * (y1 - y0);
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 60; y += (rnd() - 0.5) * 60; g.quadraticCurveTo(x + 20, y - 20, x, y); }
        g.stroke();
      }
    };
    const warm = ['#e8d3a8', '#c9a46a', '#2a3350', '#5b7a8c', '#a63a32', '#f0e4cc', '#3e5a3a', '#7a2a2a'];
    // Field
    g.fillStyle = '#8b2b29'; g.fillRect(0, 0, W, H);
    vines(0, 0, W, H, 260, 'rgba(40,30,45,0.55)');
    flowers(0, 0, W, H, 2600, warm);
    // Corner spandrels (quarter medallions)
    const quarter = (cx, cy) => {
      g.fillStyle = '#1f2640';
      g.beginPath(); g.ellipse(cx, cy, 250, 200, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d9c08e'; g.lineWidth = 4; g.stroke();
      flowers(cx - 230, cy - 180, cx + 230, cy + 180, 260, ['#c9a46a', '#a63a32', '#e8d3a8', '#5b7a8c']);
    };
    quarter(130, 160); quarter(W - 130, 160); quarter(130, H - 160); quarter(W - 130, H - 160);
    // Central medallion: scalloped navy lobe, gold heart, red core.
    const lobe = (rx, ry, fill, n, depth) => {
      g.fillStyle = fill;
      g.beginPath();
      for (let k = 0; k <= 200; k++) {
        const a = (k / 200) * Math.PI * 2;
        const wob = 1 + depth * Math.cos(a * n);
        g.lineTo(W / 2 + Math.cos(a) * rx * wob, H / 2 + Math.sin(a) * ry * wob);
      }
      g.fill();
    };
    lobe(250, 330, '#d9c08e', 16, 0.06);
    lobe(238, 318, '#1f2640', 16, 0.06);
    flowers(W / 2 - 230, H / 2 - 300, W / 2 + 230, H / 2 + 300, 500, ['#c9a46a', '#a63a32', '#e8d3a8', '#5b7a8c', '#7a2a2a']);
    lobe(140, 175, '#c9a046', 8, 0.12);
    flowers(W / 2 - 120, H / 2 - 150, W / 2 + 120, H / 2 + 150, 180, ['#7a2a2a', '#2a3350', '#e8d3a8']);
    lobe(55, 70, '#9a2e2a', 8, 0.15);
    // Borders: ivory guard, wide navy main border, ivory guard, thin red outer band.
    const band = (inset, width, fill, n, palette) => {
      g.fillStyle = fill;
      g.fillRect(inset, inset, W - 2 * inset, width);
      g.fillRect(inset, H - inset - width, W - 2 * inset, width);
      g.fillRect(inset, inset, width, H - 2 * inset);
      g.fillRect(W - inset - width, inset, width, H - 2 * inset);
      if (n) {
        flowers(inset, inset, W - inset, inset + width, n, palette, 6);
        flowers(inset, H - inset - width, W - inset, H - inset, n, palette, 6);
        flowers(inset, inset, inset + width, H - inset, n * 1.4, palette, 6);
        flowers(W - inset - width, inset, W - inset, H - inset, n * 1.4, palette, 6);
      }
    };
    band(0, 16, '#7d2624');
    band(16, 22, '#e3d2b0', 120, ['#7d2624', '#2a3350']);
    band(38, 74, '#232a46', 420, ['#c9a46a', '#a63a32', '#e8d3a8', '#5b7a8c']);
    band(112, 22, '#e3d2b0', 120, ['#7d2624', '#2a3350']);
    band(134, 8, '#2a3350');
    // Wear, pile and a little fading toward the edges.
    paintNoise(g, W, H, { scales: [6, 20, 60], alpha: 0.18, seed: seed + 5 });
    grain(g, W, H, 26, seed + 9);
  });
}

function makeRug(kind, w, d, seed = 3) {
  const grp = new THREE.Group();
  const pile = tex(canvasOf(256, 256, (g, cw, ch) => { g.fillStyle = '#808080'; g.fillRect(0, 0, cw, ch); grain(g, cw, ch, 150, seed); }), { color: false, repeat: [w * 4, d * 4] });
  let mat;
  if (kind === 'persian') {
    mat = new THREE.MeshStandardMaterial({ map: tex(persianRugCanvas(seed)), roughness: 0.95, bumpMap: pile, bumpScale: 1.2 });
  } else {
    // Olive viscose "velvet" rug with a mottled sheen, as under the plants in the reference.
    const c = canvasOf(1024, 1024, (g, cw, ch) => {
      g.fillStyle = '#6b6236'; g.fillRect(0, 0, cw, ch);
      paintNoise(g, cw, ch, { scales: [3, 6, 14, 40], alpha: 0.45, seed: seed + 2 });
      const rnd = rng(seed);
      for (let i = 0; i < 160; i++) {
        g.strokeStyle = rnd() > 0.5 ? `rgba(150,140,90,${0.15 + rnd() * 0.2})` : `rgba(45,40,22,${0.15 + rnd() * 0.2})`;
        g.lineWidth = 6 + rnd() * 30;
        const x = rnd() * cw; const y = rnd() * ch;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (rnd() - 0.5) * 300, y + (rnd() - 0.5) * 80, x + (rnd() - 0.5) * 400, y + (rnd() - 0.5) * 120); g.stroke();
      }
      grain(g, cw, ch, 18, seed + 3);
    });
    mat = new THREE.MeshPhysicalMaterial({
      map: tex(c), roughness: 0.75, sheen: 1, sheenColor: new THREE.Color('#c9bd7a'), sheenRoughness: 0.45,
      bumpMap: pile, bumpScale: 0.6,
    });
  }
  const rug = mesh(new RoundedBoxGeometry(w, 0.012, d, 2, 0.005), mat, 0, 0.006, 0, grp);
  rug.castShadow = false;
  if (kind === 'persian') {
    // Ivory fringe on the short ends.
    const fringe = new THREE.MeshStandardMaterial({ color: '#e9e0cc', roughness: 1, side: THREE.DoubleSide });
    for (const sz of [-1, 1]) {
      const f = mesh(new THREE.PlaneGeometry(w - 0.04, 0.07), fringe, 0, 0.004, sz * (d / 2 + 0.034), grp);
      f.rotation.x = -Math.PI / 2; f.castShadow = false;
    }
  }
  return grp;
}

/* Plants */

// A plane whose +y runs along its length, base at y = 0, arched forward (toward +z) and drooping.
function bentLeaf(width, length, bend, segs = 10, curl = 0) {
  const geo = new THREE.PlaneGeometry(width, length, 4, segs);
  geo.translate(0, length / 2, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i); const y = p.getY(i); const t = y / length;
    p.setZ(i, bend * t * t * length + curl * Math.pow(Math.abs(x) / (width / 2), 2) * width * 0.25);
    p.setY(i, y * (1 - 0.25 * bend * t * t));
  }
  geo.computeVertexNormals();
  return geo;
}

function leafCanvas(kind, seed) {
  const rnd = rng(seed);
  if (kind === 'frond') {
    // Pinnate palm frond: central rachis with long drooping leaflets.
    return canvasOf(512, 1024, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = '#5d7a3a'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 10); g.stroke();
      for (let y = h - 60; y > 20; y -= 13) {
        const t = 1 - y / h;
        const L = w * 0.47 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.08)), 0.6);
        for (const sx of [-1, 1]) {
          const tone = 70 + rnd() * 40;
          g.fillStyle = `rgb(${tone * 0.55},${tone + 35},${tone * 0.45})`;
          const ang = 0.55 + rnd() * 0.15;
          const ex = w / 2 + sx * L * Math.cos(ang * 0.6); const ey = y - L * Math.sin(ang) * 0.75;
          g.beginPath();
          g.moveTo(w / 2, y + 3);
          g.quadraticCurveTo(w / 2 + sx * L * 0.5, y - L * 0.2 - 4, ex, ey);
          g.quadraticCurveTo(w / 2 + sx * L * 0.5, y - L * 0.2 + 5, w / 2, y - 3);
          g.fill();
        }
      }
    });
  }
  if (kind === 'fan') {
    // Fan palm: pleated circular blade split into drooping segments.
    return canvasOf(512, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const cx = w / 2; const cy = h * 0.95; const n = 34;
      for (let k = 0; k < n; k++) {
        const a0 = Math.PI * (1.03 + (k / n) * 0.94); const a1 = a0 + (Math.PI * 0.94) / n * 0.8;
        const R = h * (0.8 + rnd() * 0.12);
        const tone = 80 + rnd() * 30;
        g.fillStyle = `rgb(${tone * 0.5},${tone + 45},${tone * 0.45})`;
        g.beginPath(); g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
        g.lineTo(cx + Math.cos((a0 + a1) / 2) * R * 1.06, cy + Math.sin((a0 + a1) / 2) * R * 1.06);
        g.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R);
        g.fill();
        g.strokeStyle = 'rgba(30,60,25,0.6)'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a1) * R * 0.6, cy + Math.sin(a1) * R * 0.6); g.stroke();
      }
    });
  }
  if (kind === 'blade') {
    // Spider-plant blade: narrow, green with a pale centre stripe.
    return canvasOf(64, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#4f8a35';
      g.beginPath(); g.moveTo(w * 0.15, h); g.quadraticCurveTo(w * 0.1, h * 0.3, w / 2, 0); g.quadraticCurveTo(w * 0.9, h * 0.3, w * 0.85, h); g.fill();
      g.fillStyle = 'rgba(225,235,190,0.85)';
      g.beginPath(); g.moveTo(w * 0.42, h); g.quadraticCurveTo(w * 0.45, h * 0.3, w / 2, h * 0.05); g.quadraticCurveTo(w * 0.55, h * 0.3, w * 0.58, h); g.fill();
    });
  }
  // Alocasia / elephant ear: large arrow-shaped glossy leaf with pale veins.
  return canvasOf(512, 640, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#3f7a34'); grad.addColorStop(1, '#2a5a26');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(w / 2, h * 0.02);                                         // tip
    g.bezierCurveTo(w * 0.98, h * 0.25, w * 1.02, h * 0.75, w * 0.78, h * 0.98);
    g.quadraticCurveTo(w * 0.62, h * 0.9, w / 2, h * 0.78);           // sinus at the stem
    g.quadraticCurveTo(w * 0.38, h * 0.9, w * 0.22, h * 0.98);
    g.bezierCurveTo(-w * 0.02, h * 0.75, w * 0.02, h * 0.25, w / 2, h * 0.02);
    g.fill();
    g.strokeStyle = 'rgba(190,215,160,0.75)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(w / 2, h * 0.78); g.lineTo(w / 2, h * 0.05); g.stroke();
    g.lineWidth = 2.2;
    for (let k = 0; k < 6; k++) for (const sx of [-1, 1]) {
      const y = h * (0.68 - k * 0.11);
      g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + sx * w * 0.22, y - 10, w / 2 + sx * w * 0.42, y - 60 + k * 6); g.stroke();
    }
  });
}

const leafMat = (kind, seed, rough = 0.5) => {
  const m = new THREE.MeshStandardMaterial({ map: tex(leafCanvas(kind, seed)), alphaTest: 0.45, side: THREE.DoubleSide, roughness: rough });
  m.shadowSide = THREE.DoubleSide;
  return m;
};
const PLANT = {
  frond: leafMat('frond', 3, 0.55),
  fan: leafMat('fan', 5, 0.5),
  blade: leafMat('blade', 7, 0.55),
  elephant: leafMat('elephant', 9, 0.32),
  stem: new THREE.MeshStandardMaterial({ color: '#6b7a3c', roughness: 0.7 }),
  trunk: new THREE.MeshStandardMaterial({ color: '#5c4a36', roughness: 0.95 }),
  soil: new THREE.MeshStandardMaterial({ color: '#2b211a', roughness: 1 }),
  terracotta: new THREE.MeshStandardMaterial({ color: '#b3653f', roughness: 0.92 }),
  nursery: new THREE.MeshStandardMaterial({ color: '#1d1d1d', roughness: 0.6 }),
  concrete: new THREE.MeshStandardMaterial({ color: '#b5b0a6', roughness: 0.95 }),
};

function makePot(kind, r, h, parent) {
  // Lathe profile: tapered body, rolled rim; terracotta gets a saucer.
  const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(r * 0.78, 0), new THREE.Vector2(r * 0.95, h * 0.85),
    new THREE.Vector2(r * 1.04, h * 0.86), new THREE.Vector2(r * 1.04, h), new THREE.Vector2(r * 0.96, h), new THREE.Vector2(r * 0.9, h * 0.9)];
  mesh(new THREE.LatheGeometry(pts, 36), PLANT[kind], 0, 0, 0, parent);
  mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.01, 32), PLANT.soil, 0, h * 0.88, 0, parent);
  if (kind === 'terracotta') mesh(new THREE.CylinderGeometry(r * 0.98, r * 0.88, 0.03, 32), PLANT.terracotta, 0, 0.015, 0, parent);
  return h * 0.88;
}

function stemTo(parent, from, to, r0, r1, mat) {
  const len = from.distanceTo(to);
  const m = mesh(new THREE.CylinderGeometry(r1, r0, len, 6), mat, 0, 0, 0, parent);
  m.position.copy(from).add(to).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP_Y, to.clone().sub(from).normalize());
  return m;
}
const UP_Y = new THREE.Vector3(0, 1, 0);

// Hang a leaf at `base`, pointing along yaw (around y) and pitch (0 = straight up, π/2 = horizontal).
function addLeaf(parent, geo, mat, base, yaw, pitch, scale, roll = 0) {
  const leaf = mesh(geo, mat, base.x, base.y, base.z, parent);
  leaf.rotation.set(0, yaw, 0);
  leaf.rotateX(pitch);
  leaf.rotateY(roll);
  leaf.scale.setScalar(scale);
  return leaf;
}

function makeKentia(height, seed) {
  const p = new THREE.Group(); const rnd = rng(seed);
  const soil = makePot('terracotta', 0.24, 0.42, p);
  const frond = bentLeaf(0.62, 1.25, 0.55, 12);
  for (let s = 0; s < 3; s++) {
    const top = new THREE.Vector3((rnd() - 0.5) * 0.2, soil + (height - soil) * (0.55 + s * 0.17), (rnd() - 0.5) * 0.2);
    stemTo(p, new THREE.Vector3(0, soil, 0), top, 0.018, 0.012, PLANT.stem);
    const n = 5 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) addLeaf(p, frond, PLANT.frond, top, (k / n) * Math.PI * 2 + rnd() * 0.5, 0.35 + rnd() * 0.6, 0.75 + rnd() * 0.35, (rnd() - 0.5) * 0.6);
  }
  return p;
}

function makeAlocasia(height, seed) {
  const p = new THREE.Group(); const rnd = rng(seed);
  const soil = makePot('nursery', 0.2, 0.34, p);
  const leaf = bentLeaf(0.5, 0.62, -0.22, 8, 0.4);
  const n = 7;
  for (let k = 0; k < n; k++) {
    const yaw = (k / n) * Math.PI * 2 + rnd() * 0.5;
    const len = height * (0.55 + rnd() * 0.45) - soil;
    const top = new THREE.Vector3(Math.sin(yaw) * len * 0.35, soil + len, Math.cos(yaw) * len * 0.35);
    stemTo(p, new THREE.Vector3(0, soil, 0), top, 0.016, 0.01, PLANT.stem);
    // The blade hangs from the top of its stalk, tip angled down and out.
    addLeaf(p, leaf, PLANT.elephant, top, yaw, 1.9 + rnd() * 0.5, 0.75 + rnd() * 0.5);
  }
  return p;
}

function makeFanPalm(height, seed) {
  const p = new THREE.Group(); const rnd = rng(seed);
  const soil = makePot('nursery', 0.22, 0.36, p);
  const trunkH = height * 0.35;
  mesh(new THREE.CylinderGeometry(0.07, 0.09, trunkH, 10), PLANT.trunk, 0, soil + trunkH / 2, 0, p);
  const fan = bentLeaf(0.75, 0.6, 0.25, 8, 0.6);
  const top = new THREE.Vector3(0, soil + trunkH, 0);
  for (let k = 0; k < 9; k++) {
    const yaw = (k / 9) * Math.PI * 2 + rnd() * 0.4; const pitch = 0.5 + rnd() * 0.7;
    const len = 0.35 + rnd() * 0.35;
    const end = top.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.sin(pitch) * len, Math.cos(pitch) * len, Math.cos(yaw) * Math.sin(pitch) * len));
    stemTo(p, top, end, 0.012, 0.008, PLANT.stem);
    addLeaf(p, fan, PLANT.fan, end, yaw, pitch + 0.2, 0.8 + rnd() * 0.3);
  }
  return p;
}

function makeSpiderPlant(seed) {
  const p = new THREE.Group(); const rnd = rng(seed);
  const soil = makePot('terracotta', 0.16, 0.24, p);
  const blade = bentLeaf(0.03, 0.5, 0.9, 8);
  for (let k = 0; k < 46; k++) addLeaf(p, blade, PLANT.blade, new THREE.Vector3(0, soil, 0), rnd() * Math.PI * 2, 0.25 + rnd() * 0.9, 0.7 + rnd() * 0.5);
  return p;
}

// Merge a static plant group into one mesh per material (hundreds of leaves -> a handful of draw calls).
function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const geo = g.index ? g : g.setIndex([...Array(g.attributes.position.count).keys()]);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) mesh(mergeGeometries(geos), mat, 0, 0, 0, out);
  return out;
}

// A cluster in the spirit of the reference: tall palm at the back, elephant ears and a fan palm,
// a spider plant spilling onto an olive velvet rug.
// `tall` adds the kentia palm; low groups stay under ~1.1 m so they sit below every line of sight.
function makePlantCluster(seed, tall) {
  const c = new THREE.Group();
  const put = (obj, x, z, s = 1) => { obj.position.set(x, 0, z); obj.scale.setScalar(s); c.add(obj); };
  if (tall) {
    put(makeKentia(2.3, seed), -0.15, -0.25);
    put(makeAlocasia(1.55, seed + 1), 0.45, -0.05);
    put(makeFanPalm(1.3, seed + 2), -0.55, 0.15);
  } else {
    put(makeAlocasia(0.95, seed + 1), 0.3, -0.05, 0.85);
    put(makeFanPalm(0.95, seed + 2), -0.4, 0.05, 0.6);
  }
  put(makeSpiderPlant(seed + 3), 0.15, 0.4);
  const merged = mergeStatic(c);
  merged.add(makeRug('velvet', 2.0, 1.5, seed));
  merged.children.at(-1).position.set(0, 0, 0.1);
  return merged;
}

/* Furniture */

function makeSofa() {
  // Mid-century three-seater in worn cognac leather on tapered walnut legs.
  const s = new THREE.Group();
  const rb = (w, h, d, r, x, y, z, m = FURN.leather) => mesh(new RoundedBoxGeometry(w, h, d, 4, r), m, x, y, z, s);
  rb(2.05, 0.16, 0.82, 0.03, 0, 0.3, 0, FURN.walnut);
  for (const x of [-0.66, 0, 0.66]) rb(0.67, 0.16, 0.66, 0.06, x, 0.46, 0.06);
  for (const x of [-0.66, 0, 0.66]) rb(0.66, 0.42, 0.18, 0.07, x, 0.69, -0.3).rotation.x = -0.12;
  for (const sx of [-1, 1]) rb(0.1, 0.24, 0.8, 0.03, sx * 1.0, 0.48, 0, FURN.walnut);
  for (const [x, z] of [[-0.92, -0.32], [0.92, -0.32], [-0.92, 0.32], [0.92, 0.32]]) {
    const leg = mesh(new THREE.CylinderGeometry(0.022, 0.013, 0.23, 12), FURN.walnut, x, 0.115, z, s);
    leg.rotation.z = Math.sign(x) * 0.12; leg.rotation.x = Math.sign(z) * 0.12;
  }
  return s;
}

function makeFloorLamp() {
  // Small standing lamp: thin black stem, linen drum shade.
  const l = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.025, 32), FURN.blackMetal, 0, 0.0125, 0, l);
  mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 10), FURN.blackMetal, 0, 0.52, 0, l);
  const shade = mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.24, 40, 1, true), new THREE.MeshStandardMaterial({
    color: '#ede3cf', roughness: 0.9, side: THREE.DoubleSide, emissive: '#ffcf8f', emissiveIntensity: 0.4,
  }), 0, 1.08, 0, l);
  shade.castShadow = false;
  return l;
}

/* Layout. Everything stands against the inner wall, below and between the windows, so the outer
   wall with the prints stays clear. occlusionReport() (open the page with ?check) proves that nothing
   covers any part of a print from any point of the walk or preview, and that the camera never
   passes through anything. */
{
  const tW = (i) => angleOf(i) - WINDOW_LEAD;                 // window centres
  const between = (i) => tW(i) + STEP / 2;                     // wall between two windows
  const fits = (i) => i >= -0.5 && i <= S_MAX + 0.5;

  // Lounge under a window: sofa with its back to the glass, Persian rug, small lamp at the end.
  await pause();
  if (fits(1)) {
    place(makeRug('persian', 2.9, 2.0, 13), tW(1), R_IN + 1.25, true);
    place(makeSofa(), tW(1), R_IN + 0.5, true, 0, 'sofa');
    place(makeFloorLamp(), tW(1) + 1.3 / (R_IN + 0.4), R_IN + 0.3, true, 0, 'lamp');
  }
  // Low plant groups between the windows, kept shallow so leaves stay off the walking line.
  for (const [i, seed] of [[2, 202], [5, 303], [7, 404]]) {
    if (!fits(i + 0.5)) continue;
    await pause();
    const g = makePlantCluster(seed, false);
    g.scale.set(1, 1, 0.6);
    place(g, between(i), R_IN + 0.4, true, 0, `plants ${i}`);
  }
}

/* ------------------------------------------------------------------ */
/* Product view: the opened print alone on black                       */
/* ------------------------------------------------------------------ */

// A separate scene: pure black, no wall, no props. Neutral white studio light (key from the upper
// left, soft fill, neutral reflections) models the frame so every finish reads crisply on black;
// the photograph itself ignores light entirely (see photoMat), so it shows exactly as the file.
const homeScene = new THREE.Scene();
homeScene.background = new THREE.Color('#000000');
const homeRoot = new THREE.Group();     // kept well away from the gallery, so no ray ever crosses both
homeRoot.position.set(200, 0, 0);
const homeHang = new THREE.Group();     // the opened print hangs here; +z faces the viewer
homeHang.position.set(0, 1.5, 0);
homeHang.userData.isHome = true;
let homeBuilt = false;

function buildHome() {
  homeBuilt = true;
  homeScene.environment = scene.environment;          // neutral studio reflections on frame edges
  homeScene.environmentIntensity = 0.7;
  homeScene.add(new THREE.HemisphereLight('#ffffff', '#ffffff', 1.1));
  const key = new THREE.DirectionalLight('#ffffff', 1.5);   // upper left: lights the top and left mouldings
  key.position.set(-2, 3, 3);
  const fill = new THREE.DirectionalLight('#ffffff', 0.45); // lower right: keeps the other sides visible
  fill.position.set(2.5, -1.5, 3);
  homeRoot.add(key, key.target, fill, fill.target);
  key.target.position.copy(homeHang.position);
  fill.target.position.copy(homeHang.position);
  homeRoot.add(homeHang);
  homeScene.add(homeRoot);
}

/* View switch: gallery <-> black product view, behind a short black veil. */
let activeScene = scene;
const veil = $('.veil');
let viewToken = 0;
function setView(home, ex) {
  const token = ++viewToken;
  const swap = () => {
    if (token !== viewToken) return;
    if (home) {
      if (!homeBuilt) buildHome();
      // The print before it (the visitor swiped from one print to the next) goes back to its wall.
      for (const e of exhibits) if (e !== ex && e.holder.parent === homeHang) { e.group.add(e.holder); relayout(e); }
      homeHang.add(ex.holder);              // the print leaves the gallery for the black product view
      ex.holder.position.z = ex.lift = 0;
      MAT.glass.visible = false;            // nothing in front of the image: it shows exactly as the file
      activeScene = homeScene;
    } else {
      for (const e of exhibits) if (e.holder.parent !== e.group) e.group.add(e.holder);
      MAT.glass.visible = true;
      activeScene = scene;
    }
    snapCamera();
    invalidate();
    renderer.compile(activeScene, camera);  // any shader variants compile while the veil is up
    veil.classList.remove('is-on');
  };
  if (reduceMotion) { swap(); return; }
  veil.classList.add('is-on');
  setTimeout(swap, 240);
}

/* ------------------------------------------------------------------ */
/* Full-screen view: one print at a time on the wall straight ahead, as large as the screen allows */
/* ------------------------------------------------------------------ */

// The view faces one spot of the print wall (where the visitor was), lit by that spot's lamp, and one
// print hangs there. The arrows, a sideways swipe or the arrow keys slide it along the wall and the
// next one in from the other side. Walking order, looping: after the last print comes the first.
const SCREEN_SLIDE = 0.65;     // seconds for one print to slide out and the next in
const screen = {
  s: 0,          // the spot: the wall position the view faces, in scroll units (counted on across laps)
  slot: 0,       // that wall position, whose lamp lights the spot
  n: 0,          // the print on show is WALK_ORDER[n mod N]
  drag: 0,       // -1..1: how far the next (+) or the previous (-) print has come in
  anim: null,    // { from, to, t0, dur } while sliding
  halfW: 1.5,    // half the width of wall in view at the spot (metres)
};
const screenStatus = $('#screen-status');
const screenPrint = (k = 0) => WALK_ORDER[mod(screen.n + k, WALK_ORDER.length)];

// Along the wall from the spot (metres; + is toward the next print, which lies to the viewer's left).
function screenOffset(ex) {
  const D = screen.halfW + 0.85;    // far enough to be out of view
  if (ex.index === screenPrint(0)) return -screen.drag * D;
  const dir = Math.sign(screen.drag);
  if (dir && ex.index === screenPrint(dir)) return (dir - screen.drag) * D;
  return 0;
}

// Only the print on show (and, while sliding, the one coming in) hangs on the wall.
function screenShow() {
  const on = new Set([screenPrint(0)]);
  const dir = Math.sign(screen.drag);
  if (dir) on.add(screenPrint(dir));
  wallTitle.visible = state.mode !== 'full';
  for (const ex of exhibits) {
    const shown = state.mode !== 'full' || on.has(ex.index);
    ex.group.visible = shown; ex.shadow.visible = shown;
    if (shown && state.mode === 'full' && state.focused !== ex.index) poseExhibit(ex);
  }
  invalidate();
}
// A wall position's rig took another lap: its prints' place at the spot is measured in the rig's frame.
function slotMoved(slot) {
  if (state.mode !== 'full') return;
  for (const i of SLOTS[slot]) if (state.focused !== i) poseExhibit(exhibits[i]);
}

// The free area for the print: under the top bar, between the arrows (styles.css .screen-nav).
function screenArea() {
  const narrow = isNarrow();
  const top = narrow ? 64 : 80; const bottom = narrow ? 24 : 32; const side = narrow ? 50 : 100;
  return { hFrac: (view.h - top - bottom) / view.h, wFrac: (view.w - 2 * side) / view.w, shift: (top - bottom) / 2 };
}
const SCREEN_FILL = 0.94;
function screenDist(ex, t, area) {
  const { outerW, outerH, depth } = ex.built;
  return Math.max(outerH / (2 * t * area.hFrac * SCREEN_FILL), outerW / (2 * t * camera.aspect * area.wFrac * SCREEN_FILL)) + depth;
}
// Square on to the spot, at the distance that fits the print on show (blending to the next one's while
// it slides in). The camera can't back up past the inner wall: where a print wouldn't fit that way
// (tall phone screens), the lens widens instead; a flat print seen straight on doesn't distort.
function screenGoal() {
  const area = screenArea();
  const cur = exhibits[screenPrint(0)];
  const dir = Math.sign(screen.drag);
  const distAt = (t) => {
    const d = screenDist(cur, t, area);
    return dir ? d + (screenDist(exhibits[screenPrint(dir)], t, area) - d) * Math.abs(screen.drag) : d;
  };
  const maxDist = R_OUT - R_IN - 0.7;
  let t = Math.tan(THREE.MathUtils.degToRad(baseFov() / 2));
  let dist = distAt(t);
  if (dist > maxDist) { t *= dist / maxDist; dist = maxDist; }
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  const shift = (area.shift / view.h) * 2 * t * dist;   // centre the print in the free band
  const theta = screen.s * STEP;
  goalLook.copy(polar(theta, R_OUT, HANG_Y + shift));
  goalPos.copy(polar(theta, R_OUT - dist, HANG_Y + shift));
  goalAngle = theta;
  screen.halfW = dist * t * camera.aspect;
}

// Start at the wall position the visitor is at (at the opening view: the first print's).
function screenFrom(s) {
  const u = inLap(s);
  const slot = u < LANDING_END ? 0 : THREE.MathUtils.clamp(Math.round(u), 0, S_MAX);
  Object.assign(screen, { slot, s: lapOf(s) * PERIOD + slot, n: WALK_ORDER.indexOf(SLOTS[slot][0]), drag: 0, anim: null });
}
function announce() {
  const p = PRINTS[screenPrint(0)];
  screenStatus.textContent = `${p.title}, ${mod(screen.n, WALK_ORDER.length) + 1} מתוך ${WALK_ORDER.length}`;
}
// Show print i (the one just closed, for instance), without sliding.
function screenShowPrint(i) {
  screen.n += mod(WALK_ORDER.indexOf(i) - screen.n, WALK_ORDER.length);
  screen.drag = 0; screen.anim = null;
  screenShow();
}
// Slide to the next (+1) or previous (-1) print, or back (0) after a swipe that didn't go far enough.
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
function slideTo(to) {
  if (reduceMotion) { screen.drag = to; screenArrive(); return; }
  screen.anim = { from: screen.drag, to, t0: performance.now(), dur: SCREEN_SLIDE * 1000 * Math.max(0.35, Math.abs(to - screen.drag)) };
}
function screenArrive() {
  const d = Math.round(screen.drag);
  screen.n += d;
  screen.drag = 0; screen.anim = null;
  screenShow();
  if (d) announce();
}
function screenSettle() {
  if (!screen.anim) return;
  screen.drag = screen.anim.to;
  screenArrive();
}
function screenStep(dir) {
  if (state.mode !== 'full' || state.focused !== null) return;
  screenSettle();
  slideTo(dir);
}
// Each frame while sliding. Returns whether the picture changes.
function screenTick(now) {
  if (!screen.anim) return false;
  const { from, to, t0, dur } = screen.anim;
  const k = Math.min(1, (now - t0) / dur);
  screen.drag = from + (to - from) * easeInOut(k);
  if (k >= 1) screenArrive(); else screenShow();
  return true;
}
$$('[data-step]').forEach((b) => b.addEventListener('click', () => screenStep(Number(b.dataset.step))));

/* View mode: gallery (walk the corridor) <-> full screen (one print at a time). */
state.mode = 'gallery';
const modeBtns = $$('[data-mode]');
let galleryScroll = 0;
function setMode(mode) {
  if (mode === state.mode) return;
  endHint();
  modeBtns.forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.mode === mode));
    b.tabIndex = b.dataset.mode === mode ? 0 : -1;
  });
  clearHover();
  const token = ++viewToken;
  const swap = () => {
    if (token !== viewToken) return;
    if (mode === 'full') { galleryScroll = scrollY; screenFrom(state.scrollS); }
    state.mode = mode;
    document.body.classList.toggle('is-full', mode === 'full');
    for (const ex of exhibits) relayout(ex);     // re-hang every print for this view
    screenShow();
    if (mode === 'full') announce();
    if (mode === 'gallery') {
      scrollTo({ top: galleryScroll, behavior: 'instant' });
      readScroll();
      camera.fov = baseFov(); camera.updateProjectionMatrix();
    }
    snapCamera();
    renderer.compile(scene, camera);
    veil.classList.remove('is-on');
  };
  if (reduceMotion) { swap(); return; }
  veil.classList.add('is-on');
  setTimeout(swap, 240);
}
modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('.mode').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const next = modeBtns.find((b) => b.dataset.mode !== state.mode);
  next.focus();
  setMode(next.dataset.mode);
});

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

const pointer = new THREE.Vector2();
const pointerSmooth = new THREE.Vector2();
const UP = new THREE.Vector3(0, 1, 0);

// Walking pose at scroll position s: behind and to the side of the print in front, looking ahead.
function walkPose(s, pos, look) {
  const theta = s * STEP;
  // Tall phone screens: a little further from the wall and less far behind the print, so the print
  // is seen nearer square-on (a narrow view at a steep angle skews its shape).
  if (tallPhone()) pos.copy(polar(theta - 0.48, CAM_R + 0.9, EYE_Y));
  else pos.copy(polar(theta - LEAD, isNarrow() ? CAM_R + 1.2 : CAM_R, EYE_Y));
  look.copy(polar(theta, R_OUT, HANG_Y - 0.1));
}
const yawOf = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

// The opening view (desktop: LAND, phones: LAND_PHONE): where the camera stands, its heading, the
// distance to the wall point it looks at and that point's height.
function landingView() {
  let p0; let yaw0; let d0; let y0;
  if (isNarrow()) {
    p0 = polar(LAND_PHONE.theta, LAND_PHONE.r, EYE_Y);
    const l0 = polar(LAND_PHONE.lookTheta, R_OUT, HANG_Y - 0.1);
    yaw0 = yawOf(p0, l0); d0 = Math.hypot(l0.x - p0.x, l0.z - p0.z); y0 = l0.y;
  } else {
    p0 = polar(LAND.theta, LAND.r, EYE_Y); yaw0 = LAND.yaw; y0 = LAND.lookY;
    // Distance along the view to the print wall.
    const dx = Math.sin(yaw0); const dz = Math.cos(yaw0);
    const b = p0.x * dx + p0.z * dz;
    d0 = -b + Math.sqrt(b * b - (p0.x * p0.x + p0.z * p0.z - R_OUT * R_OUT));
  }
  return { p0, yaw0, d0, y0 };
}
const nearAngle = (ref, a) => ref + Math.atan2(Math.sin(a - ref), Math.cos(a - ref));   // a, within half a turn of ref

// Scroll position s, on any lap: that lap's pose, turned round the ring by whole laps.
function walkGoal(s) {
  const lap = lapOf(s); const u = s - lap * PERIOD;
  lapGoal(u);
  const turn = lap * PERIOD * STEP;
  goalAngle = nearAngle(u * STEP, Math.atan2(goalPos.x, goalPos.z)) + turn;
  if (turn) { goalPos.applyAxisAngle(UP, turn); goalLook.applyAxisAngle(UP, turn); }
}
// One lap, u from LAP_FROM (just past the last print) on: the walk turns into the opening view (wall
// title in full) by S_MIN; from there the camera glides in a straight line to print 1's walking pose,
// always forward (the opening view stands behind it), turning steadily one way; then it walks on.
function lapGoal(u) {
  if (u >= 0) { walkPose(u, goalPos, goalLook); return; }
  const { p0, yaw0, d0, y0 } = landingView();
  const p1 = new THREE.Vector3(); const l1 = new THREE.Vector3();
  let k;     // 0 at the opening view, 1 on the walk
  if (u >= S_MIN) { walkPose(0, p1, l1); k = THREE.MathUtils.smoothstep(u, S_MIN, 0); }
  else { walkPose(u, p1, l1); k = 1 - THREE.MathUtils.smoothstep(u, LAP_FROM, S_MIN); }
  const yaw1 = nearAngle(yaw0, yawOf(p1, l1)); const d1 = Math.hypot(l1.x - p1.x, l1.z - p1.z);
  goalPos.lerpVectors(p0, p1, k);
  const yaw = THREE.MathUtils.lerp(yaw0, yaw1, k); const d = THREE.MathUtils.lerp(d0, d1, k);
  goalLook.set(goalPos.x + Math.sin(yaw) * d, THREE.MathUtils.lerp(y0, l1.y, k), goalPos.z + Math.cos(yaw) * d);
}

// Share of the screen left for the artwork beside the panel (desktop) or above the sheet (phone).
function viewport() {
  if (isNarrow()) {
    // Between the top bar and the preview switcher that sits on top of the sheet.
    const top = 64; const bottom = innerHeight * (1 - SHEET) - 58;   // the sheet is placed in the visible screen
    return { wFrac: 1, hFrac: (bottom - top) / view.h, px: 0, py: view.h / 2 - (top + bottom) / 2 };
  }
  const panelW = Math.min(460, view.w);
  if (COARSE) {
    // Phones on their side: the print fills the height, so keep it between the links at the top
    // and the preview switcher at the bottom.
    const top = 56; const bottom = view.h - 80;
    return { wFrac: 1 - panelW / view.w, hFrac: (bottom - top) / view.h, px: panelW / 2, py: view.h / 2 - (top + bottom) / 2 };
  }
  return { wFrac: 1 - panelW / view.w, hFrac: 1, px: panelW / 2, py: 0 };
}

// Off-centre lens: shifts the image so what the camera looks at sits in the middle of the free area.
const lens = new THREE.Vector2();
function updateLens(dt) {
  const vp = viewport();
  const goal = state.focused === null ? new THREE.Vector2() : new THREE.Vector2(vp.px, vp.py);
  lens.lerp(goal, reduceMotion ? 1 : 1 - Math.exp(-dt * 6));
  if (lens.lengthSq() < 0.25 && state.focused === null) {
    lens.set(0, 0);
    if (camera.view?.enabled) camera.clearViewOffset();
    return;
  }
  camera.setViewOffset(view.w, view.h, lens.x, lens.y, view.w, view.h);
}

function exhibitFrame(i) {
  const ex = exhibits[i];
  if (ex.holder.parent === homeHang) {        // in the product view: flat, facing +z
    const centre = homeHang.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, ex.built.centreY, 0));
    return { ex, n: new THREE.Vector3(0, 0, 1), right: new THREE.Vector3(1, 0, 0), centre };
  }
  const at = ex.group.getWorldPosition(new THREE.Vector3());
  const n = inward(Math.atan2(at.x, at.z));
  const right = new THREE.Vector3().crossVectors(n.clone().negate(), UP).normalize();
  const centre = at.add(new THREE.Vector3(0, ex.built.centreY, 0));
  return { ex, n, right, centre };
}

// Outer size of a print at the largest size, framed (frames add at most 2 × 2.1 cm).
function largestOuter(ex) {
  const long = Math.max(...SIZES.map((s) => s.long)) / 100 + 0.042;
  const short = (Math.max(...SIZES.map((s) => s.long)) / 100) / Math.max(ex.aspect, 1 / ex.aspect) + 0.042;
  return ex.aspect >= 1 ? { w: long, h: short } : { w: short, h: long };
}

// Outer size of the print as it is now (frame and masking tape included), measured once per build.
function openedOuter(ex) {
  if (!ex.built.opened) {
    // In the print's own axes, wherever it hangs at the moment.
    const art = ex.built.art; art.updateWorldMatrix(true, true);
    const toArt = art.parent ? art.parent.matrixWorld.clone().invert() : new THREE.Matrix4(); const box = new THREE.Box3(); const m = new THREE.Matrix4();
    art.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(m.multiplyMatrices(toArt, o.matrixWorld)));
    });
    const size = box.getSize(new THREE.Vector3());
    ex.built.opened = { w: size.x, h: size.y };
  }
  return ex.built.opened;
}

// Camera distance for the whole print in view.
// The camera is placed for the largest size and stays there whatever size is chosen,
// so changing size changes how big the print looks on the wall (60 × 90 is twice
// the 30 × 45 on each side, four times the area).
// Phones: the screen is small, so the print chosen fills the free area instead (tape included),
// whatever its size; the two sizes then differ only in the size line of the sheet.
function fullDist(ex, vp, t) {
  const phone = COARSE || isNarrow();
  const fill = phone ? 0.94 : 0.8;
  const { w: refW, h: refH } = phone ? openedOuter(ex) : largestOuter(ex);
  return Math.max(
    refH / (2 * t * vp.hFrac * fill),
    refW / (2 * t * camera.aspect * vp.wFrac * fill),
  ) + ex.built.depth;
}

function fullGoal(i) {
  const { ex, n, right, centre } = exhibitFrame(i);
  const vp = viewport();
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = fullDist(ex, vp, t);
  if (state.pinch.scale > 1) { pinchGoal(); return; }
  if (state.zoom) { zoomGoal(ex, n, right, t, dist, vp); return; }
  goalLook.copy(centre);
  goalPos.copy(centre).addScaledVector(n, dist);
  if (!reduceMotion) goalPos.addScaledVector(right, pointerSmooth.x * dist * 0.04).addScaledVector(UP, -pointerSmooth.y * dist * 0.03);
}

// Loupe: close in on the image until about one image pixel fills one screen pixel (at least 2.5×
// closer than the full view), square on. The pointer's place over the free view area picks the
// part of the image in view (left edge of the screen = left edge of the image), never past its edges.
function zoomGoal(ex, n, right, t, fullDist, vp) {
  const photo = ex.built.photo;
  const w = photo.scale.x; const h = photo.scale.y;
  const texW = ex.photoMat.emissiveMap?.image?.width || 2000;
  const dz = THREE.MathUtils.clamp((w * view.h) / (2 * t * texW), 0.09, fullDist / 2.5);
  const hw = dz * t * camera.aspect * vp.wFrac; const hh = dz * t * vp.hFrac;
  const along = (u, size, half) => (half >= size / 2 ? 0 : THREE.MathUtils.clamp((u - 0.5) * size, -size / 2 + half, size / 2 - half));
  const at = photo.getWorldPosition(new THREE.Vector3())
    .addScaledVector(right, along(zoomAt.x, w, hw))
    .addScaledVector(UP, -along(zoomAt.y, h, hh));
  goalLook.copy(at);
  goalPos.copy(at).addScaledVector(n, dz);
}

// Phones: pinch to zoom. state.pinch.scale is 1 for the whole print (fullGoal) and larger closer in;
// x, y is the point the middle of the free view area looks at, in metres across and up the print
// from its centre.
state.pinch = { scale: 1, x: 0, y: 0 };
// Fingers on the open print (see "Phones: pinch, drag and swipe" below). live: last time they moved it.
const gest = { pts: new Map(), ref: null, x0: 0, y0: 0, multi: false, live: -1e9 };
function pinchFrame() {
  const { ex, n, right, centre } = exhibitFrame(state.focused);
  const vp = viewport();
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const photo = ex.built.photo;
  const off = photo.getWorldPosition(new THREE.Vector3()).sub(centre);
  const size = photo.getWorldScale(new THREE.Vector3());
  const along = off.dot(n);                              // the image's surface, in front of the centre
  const d1 = fullDist(ex, vp, t) - along;                // camera to image at scale 1
  // Closest: one pixel of the image over two pixels of the screen.
  const texW = ex.photoMat.emissiveMap?.image?.width || 2000;
  const near = Math.max(0.08, (size.x * view.h) / (2 * t * texW) / 2);
  return {
    n, right, centre, vp, t, along, d1, maxScale: Math.max(2.5, d1 / near),
    cx: off.dot(right), cy: off.dot(UP), w: size.x, h: size.y,
    sx: view.w / 2 - vp.px, sy: view.h / 2 - vp.py,      // the screen point the view centres on
  };
}
const metresPerPx = (f, scale) => (2 * (f.d1 / scale) * f.t) / view.h;
// While the image is smaller than the view it stays where it is; larger, it can be dragged up to its
// edges and no further.
function clampPinch(f) {
  const P = state.pinch;
  P.scale = THREE.MathUtils.clamp(P.scale, 1, f.maxScale);
  const d = f.d1 / P.scale;
  const fit = (v, c, half, size) => (half >= size / 2
    ? THREE.MathUtils.clamp(0, c - (half - size / 2), c + (half - size / 2))
    : THREE.MathUtils.clamp(v, c - (size / 2 - half), c + (size / 2 - half)));
  P.x = fit(P.x, f.cx, d * f.t * camera.aspect * f.vp.wFrac, f.w);
  P.y = fit(P.y, f.cy, d * f.t * f.vp.hFrac, f.h);
}
function pinchGoal() {
  const f = pinchFrame(); const P = state.pinch;
  clampPinch(f);
  goalLook.copy(f.centre).addScaledVector(f.right, P.x).addScaledVector(UP, P.y);
  goalPos.copy(goalLook).addScaledVector(f.n, f.along + f.d1 / P.scale);
}

function detailGoal(i) {
  const { ex, n, right, centre } = exhibitFrame(i);
  const { outerW, outerH, depth } = ex.built;
  // Raking view of the lower-right corner: frame profile, edge and paper texture.
  const scale = THREE.MathUtils.clamp(Math.max(outerW, outerH), 0.35, 1);
  const corner = centre.clone().addScaledVector(right, outerW / 2).addScaledVector(UP, -outerH / 2).addScaledVector(n, depth);
  goalLook.copy(corner).addScaledVector(right, -0.04 * scale).addScaledVector(UP, 0.04 * scale);
  goalPos.copy(corner).addScaledVector(n, 0.36 * scale).addScaledVector(right, 0.3 * scale).addScaledVector(UP, -0.03 * scale);
  if (!reduceMotion) {
    goalPos.addScaledVector(right, pointerSmooth.x * 0.06 * scale).addScaledVector(UP, -pointerSmooth.y * 0.04 * scale);
  }
}

// Gallery lens: the base fov while walking, widening toward the opening view (desktop only), coming
// to it from print 1 or from the last print.
function setWalkFov(s) {
  let t = Math.tan(THREE.MathUtils.degToRad(baseFov() / 2));
  if (!isNarrow()) {
    const u = inLap(s);
    const land = u >= S_MIN ? 1 - THREE.MathUtils.smoothstep(u, S_MIN, 0) : THREE.MathUtils.smoothstep(u, LAP_FROM, S_MIN);
    const landT = (Math.tan(THREE.MathUtils.degToRad(48 / 2)) * LAND.aspect) / camera.aspect;
    t += (landT - t) * land;
  }
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

function computeGoal() {
  if (state.focused === null) {
    if (state.mode === 'full') { screenGoal(); return; }
    setWalkFov(state.scrollS); walkGoal(state.scrollS); return;
  }
  if (Math.abs(camera.fov - baseFov()) > 0.01) { camera.fov = baseFov(); camera.updateProjectionMatrix(); }
  if (state.preview === 'detail') detailGoal(state.focused);
  else fullGoal(state.focused);
}

// Scroll distance per print, from the 3D view's height (which ignores the address bar), so the walk
// never jumps when the bar slides in or out mid-scroll.
const pxPerPrint = () => SCROLL_PER_PRINT * view.h;
// The page scrolls over LAPS laps on either side of the opening view, which sits mid-track.
const yOf = (s) => (LAPS * PERIOD + s - S_MIN) * pxPerPrint();
const sOf = (y) => S_MIN + y / pxPerPrint() - LAPS * PERIOD;
// The copy of wall position `slot` nearest scroll position s.
const nearestSlot = (slot, s = state.scrollS) => slot + PERIOD * Math.round((s - slot) / PERIOD);
// The places the walk stops at, in order: each lap's opening view, then its prints. d = 0: the stop
// nearest s; 1: the one after it; -1: the one before.
function stopNear(s, d = 0) {
  const lap = lapOf(s); const stops = [];
  for (let k = lap - 1; k <= lap + 1; k++) { stops.push(k * PERIOD + S_MIN); for (let i = 0; i <= S_MAX; i++) stops.push(k * PERIOD + i); }
  let best = 0;
  stops.forEach((x, j) => { if (Math.abs(x - s) < Math.abs(stops[best] - s)) best = j; });
  return stops[best + d];
}
let sized = false;
function resize() {
  const w = canvas.clientWidth || innerWidth; const h = canvas.clientHeight || innerHeight;
  if (sized && w === view.w && h === view.h) return;
  sized = true;
  view.w = w; view.h = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = baseFov();
  camera.updateProjectionMatrix();
  $('.scroll-track').style.height = `${2 * LAPS * PERIOD * pxPerPrint() + h}px`;
  // Rotation: stay at the same place in the walk.
  if (state.focused === null && state.mode === 'gallery' && document.documentElement.scrollHeight > h) {
    scrollTo({ top: yOf(state.scrollS), behavior: 'instant' });
  }
  invalidate();
}
addEventListener('resize', resize);
new ResizeObserver(() => resize()).observe(canvas);
resize();

function readScroll() {
  state.scrollS = sOf(scrollY);
}
addEventListener('scroll', () => {
  if (state.focused === null && state.mode === 'gallery') readScroll();
  if (!hintDone && Math.abs(scrollY - yOf(S_MIN)) > 4) endHint();
}, { passive: true });

// s: a scroll position, on any lap.
function scrollToPrint(s, smooth = !reduceMotion) {
  scrollTo({ top: yOf(s), behavior: smooth ? 'smooth' : 'instant' });
}

addEventListener('pointermove', (e) => {
  // Mouse only: on touch screens the view follows the swipe and pinch gestures, not the finger.
  if (e.pointerType === 'touch') return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
});

function snapCamera() {
  updateLens(1);
  computeGoal();
  camPos.copy(goalPos); camLook.copy(goalLook);
}
snapCamera();

// Drawing on demand. Each frame the camera and animations are updated (cheap), but the scene is only
// drawn when the picture would change: the camera moved, a lamp or print is animating, something was
// clicked or changed, or a photo arrived. Standing still costs nothing (cool phone, steady battery).
const lastView = new THREE.Matrix4(); const lastProj = new THREE.Matrix4();
let activeUntil = performance.now() + 3000;
let wantsRender = true;
invalidate = () => { wantsRender = true; renderer.shadowMap.needsUpdate = true; };
function sameMatrix(a, b) {
  for (let k = 0; k < 16; k++) if (Math.abs(a.elements[k] - b.elements[k]) > 1e-6) return false;
  return true;
}
// Discrete actions (taps, clicks, keys, form changes) keep drawing, and the lamp's shadow updating,
// for a moment, so anything they set off is drawn.
for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'change', 'input', 'touchend']) {
  addEventListener(type, () => { activeUntil = performance.now() + 1200; renderer.shadowMap.needsUpdate = true; }, { capture: true, passive: true });
}

function setPixelRatio(r) {
  if (r === pixelRatio) return;
  pixelRatio = r;
  renderer.setPixelRatio(r);
  renderer.setSize(view.w, view.h, false);
  invalidate();
}
// Phones, in the gallery: if drawing can't keep up while moving (under ~33 frames a second), draw
// a little fewer pixels, down to 1.5 per CSS pixel at the least.
const perf = { frames: 0, time: 0, lastDrawn: false };
function adaptResolution(dt, drew) {
  setPixelRatio(state.focused !== null ? RATIO_OPEN : walkRatio);
  if (!COARSE || state.focused !== null || walkRatio <= 1.5) { perf.frames = 0; perf.time = 0; perf.lastDrawn = false; return; }
  if (drew && perf.lastDrawn) {
    perf.frames += 1; perf.time += dt;
    if (perf.frames >= 45) {
      if (perf.time / perf.frames > 1 / 33) walkRatio = Math.max(1.5, walkRatio - 0.25);
      perf.frames = 0; perf.time = 0;
    }
  }
  perf.lastDrawn = drew;
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  pointerSmooth.lerp(pointer, reduceMotion ? 0 : 1 - Math.exp(-dt * 2));
  const sliding = state.mode === 'full' && screenTick(performance.now());
  computeGoal();
  updateLens(dt);

  // Pinching and dragging the open print: the camera keeps up with the fingers.
  const rate = state.focused === null ? 5 : (performance.now() - gest.live < 400 ? 24 : 3.4);
  const k = reduceMotion ? 1 : 1 - Math.exp(-dt * rate);
  camPos.lerp(goalPos, k);
  camLook.lerp(goalLook, k);
  camera.position.copy(camPos);
  const look = camLook.clone();
  if (!reduceMotion && state.focused === null && state.mode === 'gallery') {
    look.addScaledVector(new THREE.Vector3().crossVectors(look.clone().sub(camPos).normalize(), UP), pointerSmooth.x * 0.3);
    look.y -= pointerSmooth.y * 0.15;
  }
  camera.lookAt(look);
  // Everything along the walk at the copy of its lap nearest the camera.
  if (activeScene === scene) {
    const raw = Math.atan2(camPos.x, camPos.z);
    camAngle = raw + 2 * Math.PI * Math.round((goalAngle - raw) / (2 * Math.PI));
    updateRigs(camAngle);
  }

  // One lamp at a time: the print in front (or the open print); all off at the landing.
  let animating = updateLamps(dt) || sliding;

  for (const ex of exhibits) {
    if (Math.abs(ex.liftGoal - ex.lift) > 1e-4) animating = true;
    // Paper tooth only on the open print in Detail: elsewhere the lamp must not touch the image, and
    // fine bump noise shimmers when minified far down the room.
    const tooth = ex.index === state.focused && state.preview === 'detail';
    ex.photoBias.value = ex.index === state.focused ? PHOTO_BIAS.opened : PHOTO_BIAS.gallery;
    ex.photoMat.bumpScale = tooth ? 0.25 : 0;
    ex.photoMat.specularIntensity = tooth ? 0.15 : 0;
    ex.lift += (ex.liftGoal - ex.lift) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 6));
    ex.holder.position.z = ex.lift;
  }
  updateCaption();
  camera.updateMatrixWorld();
  const moved = !sameMatrix(camera.matrixWorld, lastView) || !sameMatrix(camera.projectionMatrix, lastProj);
  if (animating) renderer.shadowMap.needsUpdate = true;
  const draw = wantsRender || moved || animating || performance.now() < activeUntil;
  if (draw) {
    renderer.render(activeScene, camera);
    lastView.copy(camera.matrixWorld); lastProj.copy(camera.projectionMatrix);
    wantsRender = false;
  }
  adaptResolution(dt, draw);
  if (state.focused === null && moved) loadNextPhotos();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- Picking ---------- */

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let hovered = null;
// The print under the pointer lifts 4 cm off the wall.
function setHoverGoal(i, on) {
  if (i === null) return;
  exhibits[i].liftGoal = on ? 0.04 : 0;
}
function clearHover() {
  exhibits.forEach((ex) => { ex.liftGoal = 0; });
  hovered = null;
  canvas.classList.remove('is-hover');
}

function pick(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(exhibits.filter((ex) => ex.group.visible).map((ex) => ex.built.photo), false)[0];
  return hit ? hit.object.userData.index : null;
}

canvas.addEventListener('pointermove', (e) => {
  if (state.focused !== null) return;
  const i = pick(e);
  if (i !== hovered) {
    setHoverGoal(hovered, 0);
    hovered = i;
    setHoverGoal(i, 1);
    canvas.classList.toggle('is-hover', i !== null);
  }
});
canvas.addEventListener('pointerleave', () => clearHover());
canvas.addEventListener('click', (e) => {
  if (performance.now() - swipe.ended < 500) return;   // the end of a sideways swipe is not a tap
  const i = pick(e);
  if (i !== null) openPrint(i);
});

/* ------------------------------------------------------------------ */
/* Caption + keyboard walk                                             */
/* ------------------------------------------------------------------ */

const caption = {
  root: $('.caption'), title: $('.caption__title'), cta: $('.caption__cta'),
};
let captionFor = null;
function updateCaption() {
  const u = inLap(state.scrollS);
  const landing = u < LANDING_END;
  caption.root.classList.toggle('is-hidden', landing);
  const i = THREE.MathUtils.clamp(Math.round(u), 0, S_MAX);
  if (i === captionFor) return;
  captionFor = i;
  state.current = i;
  caption.title.textContent = SLOTS[i].map((k) => PRINTS[k].title).join(' / ');
}
// A stacked pair opens its upper print; either can be opened by clicking it on the wall.
caption.cta.addEventListener('click', () => openPrint(SLOTS[state.current][0]));

const walk = $('.sr-walk');
walk.innerHTML = walkHTML();
walk.addEventListener('focusin', (e) => {
  const i = Number(e.target.closest('[data-i]')?.dataset.i);
  if (!Number.isNaN(i)) scrollToPrint(nearestSlot(PRINTS[i].slot));
});
// Each link is the print's own page; here it opens in place instead of reloading.
walk.addEventListener('click', (e) => {
  const a = e.target.closest('[data-i]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  openPrint(Number(a.dataset.i));
});

/* ---------- Touch: swipe left and right to walk ---------- */
// Up and down is the page's own scrolling. Sideways swipes (CSS touch-action: pan-y on .gallery leaves
// them to the page) walk too: the view follows the finger, then settles on the next or previous print.
// The first few pixels of movement decide which of the two a gesture is, so they never mix.
// The corridor runs to the viewer's left, so the next print comes in from the left: dragging to the
// right walks forward (as ArrowLeft does), dragging to the left walks back. The full-screen view:
// the same gesture slides the next or previous print in.
const swipe = { on: false, dir: null, x0: 0, y0: 0, s0: 0, x: 0, t: 0, v: 0, ended: -1e9 };
const swipePx = () => Math.max(160, view.w * 0.45);     // finger travel for one print
function settleSwipe() {
  const moved = (swipe.x - swipe.x0) / swipePx();
  const flick = Math.abs(swipe.v) > 0.35 ? Math.sign(swipe.v) : 0;   // px per ms
  const d = flick || (Math.abs(moved) > 0.18 ? Math.sign(moved) : 0);
  if (state.mode === 'full') { slideTo(d); return; }
  scrollToPrint(d ? stopNear(swipe.s0, d) : stopNear(state.scrollS));
}
const galleryEl = $('.gallery');
galleryEl.addEventListener('touchstart', (e) => {
  if (swipe.on && swipe.dir === 'x') settleSwipe();
  swipe.on = false;
  if (e.touches.length !== 1 || state.focused !== null || e.target.closest('button, a')) return;
  if (state.mode === 'full') screenSettle();
  const t = e.touches[0];
  Object.assign(swipe, { on: true, dir: null, x0: t.clientX, y0: t.clientY, s0: state.scrollS, x: t.clientX, t: performance.now(), v: 0 });
}, { passive: true });
galleryEl.addEventListener('touchmove', (e) => {
  if (!swipe.on || e.touches.length !== 1) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x0; const dy = t.clientY - swipe.y0;
  if (!swipe.dir) {
    if (Math.hypot(dx, dy) < 10) return;
    swipe.dir = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  }
  if (swipe.dir !== 'x') return;
  const now = performance.now();
  if (now > swipe.t) swipe.v = 0.6 * swipe.v + 0.4 * ((t.clientX - swipe.x) / (now - swipe.t));
  swipe.x = t.clientX; swipe.t = now;
  if (state.mode === 'full') { screen.drag = THREE.MathUtils.clamp(dx / swipePx(), -1, 1); screenShow(); return; }
  scrollTo({ top: yOf(swipe.s0 + dx / swipePx()), behavior: 'instant' });
}, { passive: true });
const endSwipe = () => {
  if (!swipe.on) return;
  swipe.on = false;
  if (swipe.dir !== 'x') return;
  if (performance.now() - swipe.t > 120) swipe.v = 0;   // held still before letting go: no flick
  swipe.ended = performance.now();
  settleSwipe();
};
galleryEl.addEventListener('touchend', endSwipe, { passive: true });
galleryEl.addEventListener('touchcancel', endSwipe, { passive: true });

addEventListener('keydown', (e) => {
  if (state.focused !== null || document.querySelector('dialog[open]')) return;
  if (e.target.closest('input, textarea, select, .mode')) return;
  // Left advances (the corridor runs to the viewer's left); Right goes back. Both loop.
  if (state.mode === 'full') {
    if (e.key === 'ArrowLeft') { e.preventDefault(); screenStep(1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); screenStep(-1); }
    else if (e.key === 'Enter' && (e.target === document.body || e.target === canvas)) { e.preventDefault(); openPrint(screenPrint(0)); }
    return;
  }
  const landing = inLap(state.scrollS) < LANDING_END;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageDown') {
    e.preventDefault(); scrollToPrint(stopNear(state.scrollS, 1));
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'PageUp') {
    e.preventDefault(); scrollToPrint(stopNear(state.scrollS, -1));
  } else if (e.key === 'Enter' && (e.target === document.body || e.target === canvas)) {
    e.preventDefault(); if (!landing) openPrint(SLOTS[state.current][0]);
  }
});

/* ------------------------------------------------------------------ */
/* Product panel                                                       */
/* ------------------------------------------------------------------ */

const panel = $('#product');
const form = $('.options', panel);
const sizeGroup = $('[data-group="size"]', panel);
const finishGroup = $('[data-group="finish"]', panel);
const totalOut = $('.total__price', panel);
const added = $('.added', panel);
const previewBtns = $$('[data-preview]', panel);
let opener = null;


function openPrint(i) {
  endHint();
  const p = PRINTS[i];
  if (!panel.open) opener = document.activeElement;   // not when swiping from one print to the next
  clearHover();
  state.focused = i;
  setPreview('full');
  document.body.classList.add('is-focused');
  $('.panel__kicker', panel).textContent = placeYear(p);
  $('.panel__title', panel).textContent = p.title;
  const img = $('.panel__img', panel);
  img.src = p.src; img.alt = describe(p);   // for screen readers only: the image is visually hidden
  loadFullPhoto(exhibits[i]);
  added.textContent = '';
  renderOptions(p);
  if (!panel.open) panel.showModal();
  $('.back', panel).focus();
  panel.scrollTop = 0;
  // Each print has its own address (its page for search engines), shown while it is open.
  history.replaceState(null, '', printUrl(p) + location.search);
  document.title = printMeta(p).title;
  setView(true, exhibits[i]);                 // shown alone on black, not in the gallery
}

function setPreview(mode) {
  previewBtns.forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.preview === mode));
    b.tabIndex = b.dataset.preview === mode ? 0 : -1;
  });
  state.preview = mode;
  setZoom(false);
}
previewBtns.forEach((b) => b.addEventListener('click', () => setPreview(b.dataset.preview)));
$('.views', panel).addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const idx = previewBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true');
  const next = previewBtns[(idx + (e.key === 'ArrowRight' ? 1 : previewBtns.length - 1)) % previewBtns.length];
  next.focus();
  setPreview(next.dataset.preview);
});

/* ---------- Loupe: in the product view the cursor over the print is a magnifier; a click zooms in ---------- */

state.zoom = false;
const zoomAt = { x: 0.5, y: 0.5 };      // pointer position over the free view area beside the panel, 0..1

const stage = $('.panel__stage', panel);   // touch screens: the 3D view around the sheet
function onBackdrop(e) {
  if (e.target !== panel && e.target !== stage) return false;
  const r = panel.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}
function trackZoomPointer(e) {
  const vp = viewport();
  const W = innerWidth * vp.wFrac; const H = innerHeight * vp.hFrac;
  const left = innerWidth / 2 - vp.px - W / 2; const top = innerHeight / 2 - vp.py - H / 2;
  zoomAt.x = THREE.MathUtils.clamp((e.clientX - left) / W, 0, 1);
  zoomAt.y = THREE.MathUtils.clamp((e.clientY - top) / H, 0, 1);
}
function overOpenPrint(e) {
  if (state.focused === null || state.preview !== 'full') return false;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObject(exhibits[state.focused].built.photo, false).length > 0;
}
function setZoom(on) {
  state.zoom = on;
  if (!on) Object.assign(state.pinch, { scale: 1, x: 0, y: 0 });
  panel.classList.toggle('is-zoomed', on);
  panel.classList.remove('is-loupe');
}
panel.addEventListener('pointermove', (e) => {
  const back = onBackdrop(e);
  if (back) trackZoomPointer(e);
  panel.classList.toggle('is-loupe', back && !state.zoom && overOpenPrint(e));
});
panel.addEventListener('pointerleave', () => panel.classList.remove('is-loupe'));
// Esc steps out of the zoom first, then closes the panel.
panel.addEventListener('cancel', (e) => {
  if (state.zoom) { e.preventDefault(); setZoom(false); }
});

panel.addEventListener('close', () => {
  setZoom(false);
  const i = state.focused;
  state.focused = null;
  state.preview = 'full';
  if (i !== null) {
    relayout(exhibits[i]);
    if (state.mode === 'gallery') {
      const to = nearestSlot(PRINTS[i].slot);
      scrollToPrint(to, false);
      state.scrollS = to;
    } else if (state.mode === 'full') screenShowPrint(i);
  }
  document.body.classList.remove('is-focused');
  setView(false);
  history.replaceState(null, '', '/' + location.search);
  document.title = HOME_META.title;
  if (opener && document.contains(opener)) opener.focus();
});
// A click outside the panel (on the 3D view): on the print, zoom in; while zoomed, zoom back out;
// anywhere else, close the panel. (Touch screens: see below.)
panel.addEventListener('click', (e) => {
  if (!onBackdrop(e)) return;
  if (state.zoom) { setZoom(false); return; }
  if (overOpenPrint(e)) { trackZoomPointer(e); setZoom(true); return; }
  panel.close();
});

/* ---------- Phones: pinch, drag and swipe on the open print ---------- */
// Touches that start on the 3D view around the sheet (.panel__stage) are handled here; the
// sheet itself scrolls as usual. Two fingers zoom in and out about the point between them; one finger
// drags the zoomed print to look around. At normal size a sideways swipe opens the next or previous
// print (dragging right goes forward, as in the gallery). A tap on the black around the print closes
// it, as a click does; a tap on the print does nothing (no zoom on a tap).
function stepPrint(d) {
  const k = WALK_ORDER.indexOf(state.focused) + d;
  if (k >= 0 && k < WALK_ORDER.length) openPrint(WALK_ORDER[k]);
}
const outsideSheet = (t) => {
  const r = panel.getBoundingClientRect();
  return t.clientX < r.left || t.clientX > r.right || t.clientY < r.top || t.clientY > r.bottom;
};
const fingers = () => {
  const [a, b = a] = gest.pts.values();
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
};
// Fingers added or lifted: measure the gesture again from where they are now.
function regrip() {
  if (!gest.pts.size || state.preview !== 'full') return;
  const f = pinchFrame(); const P = state.pinch; const m = fingers(); const k = metresPerPx(f, P.scale);
  gest.ref = { scale: P.scale, d: m.d, x: P.x + (m.x - f.sx) * k, y: P.y - (m.y - f.sy) * k };
}
// The point of the print first under the fingers stays under them.
function followFingers() {
  const f = pinchFrame(); const P = state.pinch; const m = fingers(); const r = gest.ref;
  if (gest.pts.size > 1 && r.d > 0) P.scale = THREE.MathUtils.clamp(r.scale * (m.d / r.d), 1, f.maxScale);
  const k = metresPerPx(f, P.scale);
  P.x = r.x - (m.x - f.sx) * k; P.y = r.y + (m.y - f.sy) * k;
  clampPinch(f);
  gest.live = performance.now();
  invalidate();
}
panel.addEventListener('touchstart', (e) => {
  if (state.focused === null) return;
  let ours = false;
  for (const t of e.changedTouches) {
    if ((t.target !== panel && t.target !== stage) || !outsideSheet(t)) continue;
    if (!gest.pts.size) Object.assign(gest, { x0: t.clientX, y0: t.clientY, multi: false });
    gest.pts.set(t.identifier, { x: t.clientX, y: t.clientY });
    ours = true;
  }
  if (!ours) return;
  e.preventDefault();          // these fingers are ours: no page zoom, scrolling or click
  if (gest.pts.size > 1) gest.multi = true;
  regrip();
}, { passive: false });
panel.addEventListener('touchmove', (e) => {
  let ours = false;
  for (const t of e.changedTouches) {
    const p = gest.pts.get(t.identifier);
    if (p) { p.x = t.clientX; p.y = t.clientY; ours = true; }
  }
  if (!ours) return;
  e.preventDefault();
  if (state.preview === 'full' && gest.ref && (gest.pts.size > 1 || state.pinch.scale > 1)) followFingers();
}, { passive: false });
function liftFingers(e) {
  let last = null;
  // Where the fingers left the screen counts as their last move.
  for (const t of e.changedTouches) {
    const p = gest.pts.get(t.identifier);
    if (p && (p.x !== t.clientX || p.y !== t.clientY)) { p.x = t.clientX; p.y = t.clientY; last = t; }
  }
  if (last && e.type === 'touchend' && state.preview === 'full' && gest.ref && (gest.pts.size > 1 || state.pinch.scale > 1)) followFingers();
  last = null;
  for (const t of e.changedTouches) if (gest.pts.delete(t.identifier)) last = t;
  if (!last) return;
  if (e.cancelable) e.preventDefault();
  if (gest.pts.size) { regrip(); return; }
  if (e.type === 'touchcancel' || gest.multi || state.pinch.scale > 1) return;
  const dx = last.clientX - gest.x0; const dy = last.clientY - gest.y0;
  if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) stepPrint(dx > 0 ? 1 : -1);
  else if (Math.hypot(dx, dy) < 12 && !overOpenPrint(last)) panel.close();
}
panel.addEventListener('touchend', liftFingers, { passive: false });
panel.addEventListener('touchcancel', liftFingers, { passive: false });
// Safari's own pinch gesture events: not while the fingers are on the print.
addEventListener('gesturestart', (e) => { if (gest.pts.size) e.preventDefault(); }, { passive: false });
addEventListener('gesturechange', (e) => { if (gest.pts.size) e.preventDefault(); }, { passive: false });

/* ---------- Home: the logo ---------- */
// Every logo goes home: any open print, cart or page closes, and the gallery returns to the landing view.
function goHome() {
  const home = () => {
    const to = lapOf(state.mode === 'gallery' ? state.scrollS : sOf(galleryScroll)) * PERIOD + S_MIN;
    galleryScroll = yOf(to);
    if (state.mode !== 'gallery') setMode('gallery');
    else { scrollToPrint(to, false); state.scrollS = to; }
  };
  const printOpen = panel.open;
  // After the panel's own close handler, which returns to the print that was open.
  if (printOpen) panel.addEventListener('close', home, { once: true });
  $$('dialog[open]').forEach((d) => d.close());
  if (!printOpen) home();
}
$$('.brand, .panel__brand, .home-logo').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); goHome(); }));

// Phones and tablets: the logo stays at the top right on every screen, the open print, cart, about
// and checkout included. Those are modal dialogs, which cover the top bar and make it inert, so a
// second logo (.home-logo, the same size and place) goes into the dialog on top and is shown in the
// top layer as a popover, above the dialog and unaffected by its scrolling or animation.
const homeLogo = $('.home-logo');
const canPop = typeof homeLogo.showPopover === 'function';
const openOrder = [];
function placeHomeLogo() {
  const on = canPop && (COARSE || isNarrow());
  document.documentElement.classList.toggle('has-home-logo', on);
  if (!canPop) { homeLogo.hidden = true; return; }
  const host = on ? openOrder[openOrder.length - 1] : undefined;
  const shown = homeLogo.matches(':popover-open');
  if (homeLogo.parentElement !== (host || document.body)) {
    if (shown) homeLogo.hidePopover();
    (host || document.body).append(homeLogo);
    if (host) homeLogo.showPopover();
  } else if (host && !shown) homeLogo.showPopover();
  else if (!host && shown) homeLogo.hidePopover();
}
new MutationObserver(() => {
  for (const d of $$('dialog')) {
    const k = openOrder.indexOf(d);
    if (d.open && k < 0) openOrder.push(d);
    if (!d.open && k >= 0) openOrder.splice(k, 1);
  }
  placeHomeLogo();
}).observe(document.body, { attributes: true, attributeFilter: ['open'], subtree: true });
addEventListener('resize', placeHomeLogo);
placeHomeLogo();

function renderOptions(p) {
  const choice = state.choice[p.id];
  sizeGroup.innerHTML = SIZES.map((s) => `
    <label class="chip">
      <input type="radio" name="size" value="${s.id}" ${s.id === choice.size ? 'checked' : ''}>
      <span>${s.label}<small>החל מ־${formatILS(s.base)}</small></span>
    </label>`).join('');
  renderFinishes(p);
}

function renderFinishes(p) {
  const choice = state.choice[p.id];
  // Frame price depends on the size only, so all three frames show the same price.
  finishGroup.innerHTML = FINISHES.map((f) => {
    const price = isFramed(f.id) ? ltr(`+ ${formatILS(framePrice(choice.size, f.id))}`) : formatILS(sizeOf(choice.size).base);
    return `
    <label class="chip">
      <input type="radio" name="finish" value="${f.id}" ${f.id === choice.finish ? 'checked' : ''}>
      <span><span class="chip__name">${f.id === 'paper' ? '' : `<i class="swatch swatch--${f.id}" aria-hidden="true"></i>`}<bdi>${f.label}</bdi></span><small>${price}</small></span>
    </label>`;
  }).join('');
  updateTotal(p);
}

// Price, plus the 3D print rebuilt in the chosen size and finish.
function updateTotal(p) {
  const { size, finish } = state.choice[p.id];
  totalOut.textContent = formatILS(priceOf(size, finish));
  setZoom(false);
  if (state.focused !== null) {
    relayout(exhibits[state.focused]);
  }
}

const currentPanelPrint = () => (state.focused === null ? null : PRINTS[state.focused]);

form.addEventListener('change', (e) => {
  const p = currentPanelPrint();
  if (!p) return;
  if (e.target.name === 'size') {
    state.choice[p.id].size = e.target.value;
    renderFinishes(p);
    $(`input[name="size"][value="${e.target.value}"]`, form).focus();
  } else if (e.target.name === 'finish') {
    state.choice[p.id].finish = e.target.value;
    updateTotal(p);
  }
  added.textContent = '';
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const p = currentPanelPrint();
  if (!p) return;
  const { size, finish } = state.choice[p.id];
  const existing = state.cart.find((it) => it.id === p.id && it.size === size && it.finish === finish);
  if (existing) existing.qty += 1;
  else state.cart.push({ id: p.id, size, finish, qty: 1 });
  saveCart();
  renderCart();
  added.textContent = `נוסף לסל — ${sizeOf(size).label}, ${finishOf(finish).label}.`;
});

/* ------------------------------------------------------------------ */
/* Cart                                                                */
/* ------------------------------------------------------------------ */

function loadCart() {
  // Carts saved before the 20 × 30 size and the old finishes were retired are dropped item by item.
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('cart') || '[]'); } catch {}
  return Array.isArray(saved) ? saved.filter((it) => it && isValidChoice(it.size, it.finish) && it.qty > 0) : [];
}
function saveCart() {
  try { localStorage.setItem('cart', JSON.stringify(state.cart)); } catch {}
}

const cartDlg = $('#cart');
const checkoutDlg = $('#checkout');
let discount = null;   // { code, type, value } once a valid voucher / discount code is applied
function renderCart() {
  const items = state.cart.filter((it) => PRINTS.some((p) => p.id === it.id));
  const count = items.reduce((n, it) => n + it.qty, 0);
  const countEl = $('.cart-count');
  countEl.textContent = count;
  countEl.dataset.n = count;
  $('.cart-btn').setAttribute('aria-label', `סל, ${count === 1 ? 'פריט אחד' : `${count} פריטים`}`);

  $('.cart-items').innerHTML = items.map((it, idx) => {
    const p = PRINTS.find((x) => x.id === it.id);
    return `
    <li class="cart-item">
      <img src="${p.src}" alt="">
      <div>
        <h3 lang="en">${p.title}</h3>
        <p>${sizeOf(it.size).label} · <bdi>${finishOf(it.finish).label}</bdi>${it.qty > 1 ? ` · ${ltr(`×${it.qty}`)}` : ''}</p>
        <button class="remove" type="button" data-idx="${idx}">הסרה<span class="visually-hidden"> ${p.title}</span></button>
      </div>
      <span class="cart-item__price">${formatILS(priceOf(it.size, it.finish) * it.qty)}</span>
    </li>`;
  }).join('');
  const subtotal = items.reduce((n, it) => n + priceOf(it.size, it.finish) * it.qty, 0);
  $('.cart-subtotal').textContent = formatILS(subtotal);
  $('.cart-empty').hidden = items.length > 0;
  $('.drawer__foot', cartDlg).hidden = items.length === 0;
  renderSummary();
}
$('.cart-items').addEventListener('click', (e) => {
  const b = e.target.closest('.remove');
  if (!b) return;
  state.cart.splice(Number(b.dataset.idx), 1);
  saveCart();
  renderCart();
  ($('.cart-items .remove', cartDlg) || $('.icon-btn', cartDlg)).focus();
});
renderCart();

/* ---------- Checkout: contact details and the pickup place ---------- */

// Order summary beside the form: cart items, voucher / discount code, totals.
function cartLines() {
  return state.cart.filter((it) => PRINTS.some((p) => p.id === it.id)).map((it) => {
    const p = PRINTS.find((x) => x.id === it.id);
    return { p, it, price: priceOf(it.size, it.finish) };
  });
}
function orderTotals() {
  const subtotal = cartLines().reduce((n, l) => n + l.price * l.it.qty, 0);
  let off = 0;
  if (discount) off = discount.type === 'percent' ? Math.round((subtotal * discount.value) / 100) : discount.value;
  off = Math.min(off, subtotal);
  return { subtotal, off, total: subtotal - off };
}
function renderSummary() {
  $('.summary-items', checkoutDlg).innerHTML = cartLines().map(({ p, it, price }) => `
    <li class="cart-item">
      <img src="${p.src}" alt="">
      <div>
        <h3 lang="en">${p.title}</h3>
        <p>${sizeOf(it.size).label} · <bdi>${finishOf(it.finish).label}</bdi>${it.qty > 1 ? ` · ${ltr(`×${it.qty}`)}` : ''}</p>
      </div>
      <span class="cart-item__price">${formatILS(price * it.qty)}</span>
    </li>`).join('');
  const { subtotal, off, total } = orderTotals();
  $('.summary-subtotal', checkoutDlg).textContent = formatILS(subtotal);
  $('.summary-discount', checkoutDlg).hidden = !off;
  $('.summary-code', checkoutDlg).textContent = discount ? discount.code : '';
  $('.summary-discount__amount', checkoutDlg).textContent = off ? ltr(`−${formatILS(off)}`) : '';
  $('.summary-total', checkoutDlg).textContent = formatILS(total);
  $('.checkout-total', checkoutDlg).textContent = formatILS(total);
}
$('.discount', checkoutDlg).addEventListener('submit', (e) => {
  e.preventDefault();
  const input = e.target.elements.code;
  const msg = $('.discount__status', checkoutDlg);
  const code = input.value.trim().toUpperCase();
  if (!code) { discount = null; msg.textContent = ''; renderSummary(); return; }
  const found = Object.entries(DISCOUNTS).find(([k]) => k.toUpperCase() === code);
  if (!found) {
    discount = null;
    msg.textContent = 'הקוד אינו תקף';
    msg.classList.add('is-error');
    input.setAttribute('aria-invalid', 'true');
  } else {
    discount = { code, ...found[1] };
    msg.textContent = 'הקוד הוחל';
    msg.classList.remove('is-error');
    input.removeAttribute('aria-invalid');
  }
  renderSummary();
});
$('.discount input', checkoutDlg).addEventListener('input', (e) => {
  e.target.removeAttribute('aria-invalid');
  $('.discount__status', checkoutDlg).textContent = '';
});

const checkoutForm = $('.checkout-form');
const pickupBox = $('.pickup', checkoutForm);
const FIELD_ERRORS = {
  valueMissing: 'שדה חובה',
  typeMismatch: 'כתובת אימייל לא תקינה',
  patternMismatch: 'מספר טלפון לא תקין',
};
$('[name="phone"]', checkoutForm).pattern = '\\+?[0-9][0-9 \\-]{7,}';

let checkoutOpenedAt = 0;   // spam check: the server turns away forms sent in under 3 seconds
$('.checkout', cartDlg).addEventListener('click', () => {
  cartDlg.close();
  checkoutOpenedAt = performance.now();
  checkoutDlg.showModal();
});
$('[data-back-to-cart]', checkoutDlg).addEventListener('click', () => {
  checkoutDlg.close();
  cartDlg.showModal();
});

// Pickup place: one of the two must be chosen (the message sits under the choices).
function pickupError(show) {
  let msg = $('.field__error', pickupBox);
  const bad = show && !checkoutForm.elements.pickup.value;
  $$('input', pickupBox).forEach((i) => { if (bad) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
  if (!bad) { msg?.remove(); return false; }
  if (!msg) { msg = document.createElement('small'); msg.className = 'field__error'; pickupBox.append(msg); }
  msg.textContent = 'יש לבחור מקום איסוף';
  return true;
}
checkoutForm.addEventListener('change', (e) => { if (e.target.name === 'pickup') pickupError(false); });

function fieldError(input) {
  const label = input.closest('.field');
  let msg = $('.field__error', label);
  if (input.validity.valid) { msg?.remove(); input.removeAttribute('aria-invalid'); return; }
  if (!msg) { msg = document.createElement('small'); msg.className = 'field__error'; label.append(msg); }
  const key = Object.keys(FIELD_ERRORS).find((k) => input.validity[k]);
  msg.textContent = input.type === 'checkbox' ? 'יש לאשר את תקנון האתר' : FIELD_ERRORS[key] || 'ערך לא תקין';
  input.setAttribute('aria-invalid', 'true');
}
checkoutForm.addEventListener('input', (e) => {
  if (e.target.hasAttribute('aria-invalid') && e.target.closest('.field')) fieldError(e.target);
  $('.checkout-status', checkoutForm).textContent = '';
});
checkoutForm.addEventListener('focusout', (e) => { if (e.target.matches('input:not([type="radio"]):not([type="checkbox"]):not([name="website"])') && e.target.value) fieldError(e.target); });

checkoutForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const status = $('.checkout-status', checkoutForm);
  const inputs = $$('input:not([type="radio"]):not(:disabled):not([name="website"])', checkoutForm);
  inputs.forEach(fieldError);
  // The first problem in the form's order: contact fields, then the pickup place, then the terms.
  const noPickup = pickupError(true);
  const bad = inputs.find((i) => !i.validity.valid && i.name !== 'terms') || (noPickup && $('input', pickupBox)) || inputs.find((i) => !i.validity.valid);
  if (bad) { bad.focus(); status.textContent = 'נא להשלים את השדות המסומנים.'; return; }

  const f = Object.fromEntries(new FormData(checkoutForm));
  const order = {
    customer: { firstName: f.firstName, lastName: f.lastName, email: f.email, phone: f.phone },
    pickup: f.pickup,
    items: cartLines().map(({ p, it }) => ({ id: p.id, size: it.size, finish: it.finish, qty: it.qty })),
    discountCode: discount ? discount.code : '',
    termsAccepted: true,          // the customer ticked "קראתי ואני מסכים/ה לתקנון האתר"
    website: f.website || '',     // the hidden field (spam check)
    elapsed: Math.round(performance.now() - checkoutOpenedAt),
  };
  sendOrder(order);
});

/* ---------- Sending the order ---------- */
// The order goes to the site's server (api/order.js), which prices it again from the catalogue and
// emails it to the shop and a confirmation to the customer. Payment is arranged afterwards, directly.
const submitBtn = $('.checkout-submit', checkoutForm);
let sending = false;
async function sendOrder(order) {
  if (sending) return;
  sending = true;
  const status = $('.checkout-status', checkoutForm);
  status.textContent = '';
  submitBtn.disabled = true;
  submitBtn.textContent = 'שולח את ההזמנה…';
  let res = null; let data = {};
  try {
    res = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order) });
    data = await res.json().catch(() => ({}));
  } catch { /* no connection: handled below */ }
  sending = false;
  submitBtn.disabled = false;
  submitBtn.textContent = 'שליחת ההזמנה';
  if (res?.ok && data.ok) { orderDone(order, data); return; }
  const contact = `<a href="tel:${SHOP.contactPhone}" dir="ltr">${SHOP.contactPhone}</a>`;
  if (data.error === 'too-fast') status.textContent = 'נא לנסות שוב בעוד רגע.';
  else if (data.error === 'rate') status.innerHTML = `נשלחו כמה הזמנות ברצף. אפשר לנסות שוב בעוד כמה דקות, או להתקשר: ${contact}.`;
  else if (data.error === 'invalid') {
    const input = data.field && checkoutForm.elements[data.field];
    if (data.field === 'pickup') { pickupError(true); $('input', pickupBox).focus(); }
    else if (input instanceof HTMLInputElement) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
    status.textContent = 'חלק מהפרטים אינם תקינים. נא לבדוק אותם ולנסות שוב.';
  } else {
    // The order did not reach the shop: say so, and offer the customer's own email as a way round.
    const mail = `mailto:${SHOP.contactEmail}?subject=${encodeURIComponent('הזמנה מהאתר')}&body=${encodeURIComponent(orderText(order))}`;
    status.innerHTML = `ההזמנה לא נשלחה בגלל תקלה. אפשר לנסות שוב, <a href="${mail}">לשלוח אותה במייל</a> או להתקשר: ${contact}.`;
  }
}

function orderText(o) {
  const lines = cartLines();
  const { subtotal, off, total } = orderTotals();
  return [
    ...lines.map(({ p, it, price }) => `${it.qty} × ${p.title} — ${sizeOf(it.size).label.replace(/[\u2066\u2069]/g, '')}, ${finishOf(it.finish).label} — ${formatILS(price * it.qty)}`),
    '',
    `סכום ביניים: ${formatILS(subtotal)}`,
    ...(off ? [`הנחה (${discount.code}): −${formatILS(off)}`] : []),
    `סה״כ לתשלום: ${formatILS(total)}`,
    '',
    `שם: ${o.customer.firstName} ${o.customer.lastName}`,
    `אימייל: ${o.customer.email}`,
    `טלפון: ${o.customer.phone}`,
    `מקום איסוף: ${pickupOf(o.pickup)?.label || ''} (בתיאום מראש)`,
    '',
    'קראתי ואני מסכים/ה לתקנון האתר.',
  ].join('\n');
}

// Sent: the confirmation replaces the form, and the cart empties.
const doneBox = $('.order-done', checkoutDlg);
function orderDone(order, data) {
  $('.order-no', doneBox).textContent = data.number;
  $('.order-email', doneBox).textContent = order.customer.email;
  $('.order-done__mail', doneBox).hidden = data.customerSent === false;
  $('.order-done__next', doneBox).textContent = `${data.weekend ? 'ההזמנה התקבלה בסוף השבוע, ולכן אטפל בה החל מיום ראשון. ' : ''}אצור איתך קשר ${data.contactBy || 'בתוך יום עסקים אחד'} כדי להשלים את התשלום ולתאם את האיסוף.`;
  checkoutDlg.classList.add('is-done');
  $('#checkout-title').textContent = 'אישור הזמנה';
  doneBox.hidden = false;
  checkoutDlg.scrollTop = 0;
  doneBox.focus();
  state.cart = [];
  saveCart();
  discount = null;
  $('.discount input', checkoutDlg).value = '';
  $('.discount__status', checkoutDlg).textContent = '';
  renderCart();
  checkoutForm.reset();
  pickupError(false);
}
$('.order-done__close', doneBox).addEventListener('click', () => checkoutDlg.close());
checkoutDlg.addEventListener('close', () => {
  checkoutDlg.classList.remove('is-done');
  $('#checkout-title').textContent = 'פרטי תקשורת';
  doneBox.hidden = true;
});

/* ---------- Info: bio / CV ---------- */
// Already in the built pages (build.mjs); filled here too so the unbuilt page works the same.
$('.info-body').innerHTML = bioHTML();

/* ---------- About & cart: print, frame, pickup and returns, contact, legal ---------- */
$('.about-sections', panel).innerHTML = SECTIONS;
$('#info .drawer__more').innerHTML = infoMoreHTML();
$('#cart .drawer__more').innerHTML = cartMoreHTML();

/* ---------- Dialog wiring ---------- */
$$('[data-open]').forEach((b) => b.addEventListener('click', () => {
  if (panel.open) panel.close();
  $(`#${b.dataset.open}`).showModal();
}));
$$('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
$$('.drawer').forEach((d) => d.addEventListener('click', (e) => {
  if (e.target === d && e.clientX < d.getBoundingClientRect().left) d.close();
}));

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

// A print's own address (/stages-of-sleep), or the older #print-03 form, opens that print.
const deepSlug = decodeURIComponent(location.pathname).replace(/^\/+|\/+$/g, '');
const deepHash = location.hash.match(/^#print-(.+)$/);
const deepIndex = PRINTS.findIndex((p) => (deepSlug && p.slug === deepSlug) || (deepHash && p.id === deepHash[1]));
// The text summary for crawlers that don't run the page: the panel shows the same, so drop it.
document.getElementById('nojs-summary')?.remove();
if (deepIndex >= 0) {
  const i = deepIndex;
  // A variant's address (from search results), ?size=60x90&finish=oak, opens with it chosen.
  const q = new URLSearchParams(location.search);
  if (q.has('size') || q.has('finish')) {
    const c = state.choice[PRINTS[i].id];
    if (sizeOf(q.get('size'))) c.size = q.get('size');
    if (finishOf(q.get('finish'))) c.finish = q.get('finish');
    q.delete('size'); q.delete('finish');
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }
  {
    scrollToPrint(PRINTS[i].slot, false);
    state.scrollS = PRINTS[i].slot;
    openPrint(i);
    snapCamera();
  }
} else {
  readScroll();
}
for (const ex of exhibits) loadImage(PHOTO.preview(ex.print)).then((img) => applyPhoto(ex, img, 1)).catch(() => {});
loadNextPhotos();

/* ------------------------------------------------------------------ */
/* Dev check: ?check exposes occlusionReport()                         */
/* ------------------------------------------------------------------ */

// Walks the whole path (and every Full/Detail preview) and casts rays at a grid of points on every
// visible print. Reports any decor mesh in front of a print, and any camera position inside decor.
function occlusionReport() {
  const ray = new THREE.Raycaster();
  const blocked = new Map(); const collisions = [];
  // Collision: camera inside an object's own (rotated) bounding box, padded by 25 cm.
  const inv = new THREE.Matrix4();
  const inside = (o, pt) => {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    o.updateMatrixWorld();
    const local = pt.clone().applyMatrix4(inv.copy(o.matrixWorld).invert());
    const sc = new THREE.Vector3().setFromMatrixScale(o.matrixWorld);
    const pad = 0.25 / Math.min(sc.x, sc.y, sc.z);
    return o.geometry.boundingBox.clone().expandByScalar(pad).containsPoint(local);
  };
  const test = (label) => {
    camera.position.copy(goalPos); camera.lookAt(goalLook); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    updateRigs(goalAngle); corridor.updateMatrixWorld(true);
    const hitObj = decor.find((o) => inside(o, goalPos));
    if (hitObj) collisions.push(`${label} ${hitObj.userData.owner}`);
    for (const ex of exhibits) {
      const photo = ex.built.photo; photo.updateMatrixWorld();
      for (let u = 0; u <= 6; u++) for (let v = 0; v <= 6; v++) {
        const p = photo.localToWorld(new THREE.Vector3(u / 6 - 0.5, v / 6 - 0.5, 0.001));
        const ndcP = p.clone().project(camera);
        if (Math.abs(ndcP.x) > 1 || Math.abs(ndcP.y) > 1 || ndcP.z > 1) continue;
        const dir = p.clone().sub(camera.position); const dist = dir.length();
        ray.set(camera.position, dir.normalize()); ray.far = dist - 0.01;
        const hit = ray.intersectObjects(decor, false)[0];
        if (hit) {
          const key = `print ${ex.index + 1} by ${hit.object.userData.owner}@${hit.point.toArray().map((n) => n.toFixed(1)).join(',')}`;
          if (!blocked.has(key)) blocked.set(key, label);
        }
      }
    }
  };
  // Full / Detail previews happen in the black product view, where nothing stands in front of the print.
  for (let s = LAP_FROM; s <= LAP_FROM + PERIOD + 1e-6; s += 0.05) { walkGoal(s); test(`walk s=${s.toFixed(2)}`); }
  return { blocked: [...blocked].map(([k, v]) => `${k} (${v})`), collisions };
}
if (location.search.includes('check')) {
  window.occlusionReport = occlusionReport;
  window.__dbg = {
    THREE, scene, homeScene, camera, renderer, exhibits, state, spot, screen, yOf, sOf, PERIOD, LAP_FROM, rigs, screenStep,
    walkGoal, setWalkFov, updateRigs, goal: () => ({ pos: goalPos.clone(), look: goalLook.clone(), angle: goalAngle }),
  };   // dev-only handle for automated checks
}
