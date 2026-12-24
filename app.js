'use strict';

const STEPS = 16;
const STEP_SEC = 0.33;
const DEGREES = 15;                       // three octaves of C major pentatonic
const PENTA = [0, 2, 4, 7, 9];
const DURATION_MS = 180000;
const FADE_MS = 2500;
const GUARD_MS = 500;                     // ignore presses this soon after the buttons appear
const LAYER_AT = [0, 15, 40, 70, 100, 135]; // seconds: lead, echo, pad, bass, harmony, sparkle
// Every chord stays inside the pentatonic scale, so nothing can clash.
const CHORDS = [
  [48, 55, 62, 64], [45, 52, 55, 60], [50, 57, 60, 64], [43, 50, 57, 62],
];

const RESULTS_KEY = 'half-a-song.results';
const KEPT_KEY = 'half-a-song.kept';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const g = canvas.getContext('2d');

let melody = new Array(STEPS).fill(null); // melody[step] = scale degree or null
let phase = 'idle';                       // idle -> playing -> fading -> choosing -> done
let played = 0;                           // ms of visible play
let lastTick = 0;
let level = 0;
let ripples = [];

// ---------- storage ----------
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}

// ---------- sound ----------
let ctx, master, dry, echoSend, verbSend;
let timer = null, nextTime = 0, nextStep = 0, loop = 0, queue = [];

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const degreeMidi = (d) => 48 + 12 * Math.floor(d / 5) + PENTA[d % 5];

function initAudio() {
  if (ctx) return;
  // Lets iPhones play even with the silent switch on (iOS 16.4+).
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  ctx = new (window.AudioContext || window.webkitAudioContext)();

  const comp = ctx.createDynamicsCompressor();
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.connect(comp);
  dry = ctx.createGain();
  dry.connect(master);

  echoSend = ctx.createGain();
  echoSend.gain.value = 0;
  const delay = ctx.createDelay(2);
  delay.delayTime.value = STEP_SEC * 3;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.35;
  echoSend.connect(delay);
  delay.connect(feedback).connect(delay);
  delay.connect(master);

  verbSend = ctx.createGain();
  verbSend.gain.value = 0.15;
  const verb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 2.8);
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  verb.buffer = impulse;
  verbSend.connect(verb).connect(master);
}

function tone(note, when, dur, { type = 'triangle', gain = 0.2, attack = 0.01, echo = true } = {}) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.value = midi(note);
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(gain, when + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(env);
  env.connect(dry);
  env.connect(verbSend);
  if (echo) env.connect(echoSend);
  osc.start(when);
  osc.stop(when + dur + 0.05);
}

function lead(degree, when) {
  const note = degreeMidi(degree);
  tone(note, when, 0.9, { gain: 0.22 });
  tone(note + 12, when, 0.5, { type: 'sine', gain: 0.05 });
  if (level >= 4) tone(degreeMidi(Math.max(0, degree - 3)), when, 0.9, { type: 'sine', gain: 0.09 });
}

function scheduleStep(step, when) {
  const chord = CHORDS[loop % CHORDS.length];
  if (step === 0 && level >= 2) {
    for (const n of chord) tone(n, when, STEP_SEC * STEPS * 1.1, { type: 'sine', gain: 0.045, attack: 1.2, echo: false });
  }
  if (level >= 3 && step % 8 === 0) tone(chord[0] - 12, when, STEP_SEC * 7, { type: 'sine', gain: 0.2, attack: 0.05, echo: false });
  if (level >= 5 && step % 4 === 2) tone(chord[(step >> 2) % 4] + 24, when, 0.6, { type: 'sine', gain: 0.04 });
  if (melody[step] !== null) lead(melody[step], when);
}

function setLevel(next) {
  level = next;
  if (!ctx) return;
  echoSend.gain.setTargetAtTime(level >= 1 ? 0.3 : 0, ctx.currentTime, 2);
  verbSend.gain.setTargetAtTime(0.15 + level * 0.07, ctx.currentTime, 2);
}

function tick() {
  while (nextTime < ctx.currentTime + 0.12) {
    scheduleStep(nextStep, nextTime);
    queue.push({ step: nextStep, time: nextTime });
    nextTime += STEP_SEC;
    nextStep = (nextStep + 1) % STEPS;
    if (nextStep === 0) loop++;
  }
}

function startLoop() {
  stopLoop();
  ctx.resume();
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(0.9, ctx.currentTime);
  nextTime = ctx.currentTime + 0.06;
  nextStep = 0;
  loop = 0;
  timer = setInterval(tick, 25);
}

function stopLoop() {
  clearInterval(timer);
  timer = null;
  queue = [];
}

function silence(seconds) {
  if (!ctx) return;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
  master.gain.linearRampToValueAtTime(0, ctx.currentTime + seconds);
}

// Play the melody through once more, as many times as `loops`.
let replayTimeout = null;
function playMelody(notes, loops = 2) {
  initAudio();
  clearTimeout(replayTimeout);
  melody = notes.slice();
  setLevel(LAYER_AT.length - 1);
  startLoop();
  replayTimeout = setTimeout(() => {
    silence(1);
    replayTimeout = setTimeout(stopLoop, 1100);
  }, STEP_SEC * STEPS * loops * 1000);
}

function stopReplay() {
  clearTimeout(replayTimeout);
  silence(0.3);
  stopLoop();
}

// ---------- drawing and touch ----------
let W = 0, H = 0;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const stepX = (s) => (s + 0.5) * (W / STEPS);
const degreeY = (d) => H * 0.9 - (d / (DEGREES - 1)) * H * 0.8;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function cellAt(x, y) {
  return {
    step: clamp(Math.floor((x / W) * STEPS), 0, STEPS - 1),
    degree: clamp(Math.round(((H * 0.9 - y) / (H * 0.8)) * (DEGREES - 1)), 0, DEGREES - 1),
  };
}

let drag = null;
let sounded = 0;

function place(step, degree) {
  if (melody[step] === degree) return;
  melody[step] = degree;
  ripples.push({ x: stepX(step), y: degreeY(degree), born: performance.now() });
  const now = performance.now();
  if (now - sounded > 70) { sounded = now; lead(degree, ctx.currentTime); }
}

canvas.addEventListener('pointerdown', (e) => {
  if (phase !== 'idle' && phase !== 'playing') return;
  e.preventDefault();
  initAudio();
  ctx.resume();
  if (phase === 'idle') {
    phase = 'playing';
    $('hint').style.opacity = 0;
    $('kept').hidden = true;
    stopReplay();
    melody = new Array(STEPS).fill(null);
    setLevel(0);
    startLoop();
    lastTick = performance.now();
  }
  canvas.setPointerCapture(e.pointerId);
  const cell = cellAt(e.clientX, e.clientY);
  // Tapping an existing note takes it away.
  const erase = melody[cell.step] === cell.degree;
  drag = { id: e.pointerId, ...cell, erase };
  if (!erase) place(cell.step, cell.degree);
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id || phase !== 'playing') return;
  const cell = cellAt(e.clientX, e.clientY);
  if (cell.step === drag.step && cell.degree === drag.degree) return;
  drag.erase = false;
  // Fill the columns a fast swipe jumps over.
  const span = Math.abs(cell.step - drag.step);
  for (let i = 1; i < span; i++) {
    const s = drag.step + Math.sign(cell.step - drag.step) * i;
    place(s, Math.round(drag.degree + (cell.degree - drag.degree) * (i / span)));
  }
  place(cell.step, cell.degree);
  Object.assign(drag, cell);
});

function endDrag(e) {
  // Touch screens only allow sound to start once the finger lifts, not when it lands.
  if (ctx && e.type === 'pointerup') ctx.resume();
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.erase && e.type === 'pointerup' && phase === 'playing') melody[drag.step] = null;
  drag = null;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

let dissolve = null;

function draw() {
  const now = performance.now();
  g.clearRect(0, 0, W, H);

  if (dissolve) {
    const t = (now - dissolve.born) / 2500;
    if (t >= 1) dissolve = null;
    else {
      g.fillStyle = `rgba(232,230,240,${1 - t})`;
      for (const p of dissolve.parts) {
        g.fillRect(p.x + p.vx * t * 90, p.y + p.vy * t * 90 + t * t * 80, 2.5, 2.5);
      }
    }
  } else if (phase === 'playing' || phase === 'fading') {
    if (level >= 2) {
      const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
      glow.addColorStop(0, `hsla(${255 + 30 * Math.sin(now / 7000)},60%,45%,${(level - 1) * 0.045})`);
      glow.addColorStop(1, 'transparent');
      g.fillStyle = glow;
      g.fillRect(0, 0, W, H);
    }
    while (queue.length > 1 && queue[1].time <= ctx.currentTime) queue.shift();
    const head = queue.length ? queue[0].step : -1;

    g.strokeStyle = 'rgba(160,140,255,0.3)';
    g.lineWidth = 1 + level * 0.4;
    g.beginPath();
    melody.forEach((d, s) => { if (d !== null) g.lineTo(stepX(s), degreeY(d)); });
    g.stroke();

    melody.forEach((d, s) => {
      if (d === null) return;
      g.fillStyle = `hsl(${230 + d * 9},80%,${s === head ? 92 : 68}%)`;
      g.shadowColor = g.fillStyle;
      g.shadowBlur = s === head ? 28 : 6 + level * 2;
      g.beginPath();
      g.arc(stepX(s), degreeY(d), s === head ? 10 : 6, 0, Math.PI * 2);
      g.fill();
    });
    g.shadowBlur = 0;
    if (head >= 0) {
      g.fillStyle = 'rgba(255,255,255,0.04)';
      g.fillRect(head * (W / STEPS), 0, W / STEPS, H);
    }
  }

  if (phase === 'playing' || phase === 'fading') {
    // A very faint line along the bottom edge, so players can tell it ends.
    g.fillStyle = 'rgba(232,230,240,0.22)';
    g.fillRect(0, H - 2, W * Math.min(played / DURATION_MS, 1), 2);
  }

  ripples = ripples.filter((r) => now - r.born < 700);
  for (const r of ripples) {
    const t = (now - r.born) / 700;
    g.strokeStyle = `rgba(200,190,255,${0.5 * (1 - t)})`;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(r.x, r.y, 8 + t * 40, 0, Math.PI * 2);
    g.stroke();
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// ---------- the three minutes ----------
setInterval(() => {
  if (phase !== 'playing') return;
  const now = performance.now();
  if (!document.hidden) played += Math.min(now - lastTick, 1000);
  lastTick = now;
  const next = LAYER_AT.filter((s) => played >= s * 1000).length - 1;
  if (next !== level) setLevel(next);
  if (played >= DURATION_MS) finish();
}, 250);

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend();
  else { ctx.resume(); lastTick = performance.now(); }
});

// ---------- the choice ----------
let record = null;   // index of this session in the stored results
let shownAt = 0;

function updateRecord(change) {
  const all = load(RESULTS_KEY, []);
  if (!all[record]) return;
  Object.assign(all[record], change);
  save(RESULTS_KEY, all);
}

function finish() {
  phase = 'fading';
  drag = null;
  silence(FADE_MS / 1000);
  setTimeout(() => {
    stopLoop();
    phase = 'choosing';
    $('end').hidden = false;
    shownAt = performance.now();
    const all = load(RESULTS_KEY, []);
    record = all.push({ ms: null, choice: null, replayed: false }) - 1;
    save(RESULTS_KEY, all);
  }, FADE_MS);
}

$('replay').addEventListener('click', () => {
  if (phase !== 'choosing') return;
  updateRecord({ replayed: true });
  playMelody(melody);
});

function choose(choice) {
  const ms = Math.round(performance.now() - shownAt);
  if (phase !== 'choosing' || ms < GUARD_MS) return;
  phase = 'done';
  updateRecord({ ms, choice });
  stopReplay();
  $('end').hidden = true;
  $('after').hidden = false;

  if (choice === 'delete') {
    const parts = [];
    melody.forEach((d, s) => {
      if (d === null) return;
      for (let i = 0; i < 40; i++) {
        parts.push({ x: stepX(s), y: degreeY(d), vx: Math.random() - 0.5, vy: Math.random() - 0.5 });
      }
    });
    dissolve = { born: performance.now(), parts };
    melody = new Array(STEPS).fill(null);
    $('word').textContent = 'gone';
  } else {
    save(KEPT_KEY, melody);
    $('word').textContent = 'kept';
    $('hear').hidden = false;
  }
}
$('delete').addEventListener('click', () => choose('delete'));
$('keep').addEventListener('click', () => choose('keep'));
$('hear').addEventListener('click', () => playMelody(load(KEPT_KEY, melody)));

// A melody kept on an earlier visit can still be played before starting a new one.
if (load(KEPT_KEY, null)) {
  $('kept').hidden = false;
  $('kept').addEventListener('click', () => playMelody(load(KEPT_KEY, [])));
}
