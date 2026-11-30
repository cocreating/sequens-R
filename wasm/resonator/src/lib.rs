//! Resonator voice (AD-022): physical models that native Web Audio nodes cannot express.
//!
//! - String: Karplus–Strong with a first-order Thiran all-pass for exact tuning and a one-pole loss
//!   filter whose delay is compensated, so every pitch lands in tune.
//! - Bar, Bell, Glass: banks of six two-pole modal resonators at each material's inharmonic partial
//!   ratios; higher modes die faster, the strike point shapes which modes sound.
//! - Exciters: Pluck (a filtered noise burst one period long), Strike (a raised-cosine mallet whose
//!   width follows tone and velocity) and Bow (sustained filtered noise for the length of the gate).
//!   A comb at the pluck/strike position removes the harmonics with a node there.
//! - Damper: how much the note is choked when its gate ends (0 rings on, 100 stops in ~80 ms).
//! - Three sympathetic strings listen to everything played and retune themselves, least recently
//!   used first, to the pitch classes that sound, so the instrument resonates in the music's key.
//! Six voices; quiet voices are skipped. Static memory only, deterministic, no allocation.
#![no_std]

use core::f64::consts::PI;
use libm::{cos, exp, floor, pow, sin, tanh};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

pub const MAX_BLOCK: usize = 1024;
const VOICES: usize = 6;
const SYMPATHETIC: usize = 3;
const LINE: usize = 1 << 13; // 8,192 samples: down to ~23 Hz at 192 kHz
const MASK: usize = LINE - 1;
const MODES: usize = 6;
// Partial ratios: a free bar (marimba-like), a church-bell family (hum, prime, tierce, quint, nominal,
// superquint) and a glass/singing bowl.
const RATIOS: [[f64; MODES]; 3] = [
    [1.0, 2.756, 5.404, 8.933, 13.34, 18.64],
    [0.5, 1.0, 1.183, 1.506, 2.0, 2.514],
    [1.0, 2.32, 4.25, 6.63, 9.38, 12.4],
];
/// Output level per [material][exciter], measured so a reference phrase (five mid-velocity notes,
/// default tone and decay) sounds about as loud on every combination as a plucked string: a modal body
/// integrates a mallet's whole contact time, a bow keeps exciting it, so they need taming.
const LEVEL: [[f64; 3]; 4] = [
    [1.0, 1.413, 0.977],
    [3.055, 7.499, 5.821],
    [2.512, 8.913, 4.467],
    [3.589, 7.762, 6.457],
];
const SLOT_PAN: [f64; VOICES] = [-0.9, 0.9, -0.55, 0.55, -0.2, 0.2];
const SYM_PAN: [f64; SYMPATHETIC] = [-0.8, 0.0, 0.8];

#[derive(Clone, Copy)]
struct Params { material: usize, exciter: usize, tone: f64, t60: f64, damper: f64, position: f64, sympathy: f64, width: f64 }

#[derive(Clone, Copy)]
struct Mode { b1: f64, b2: f64, gain: f64, y1: f64, y2: f64, r: f64, r_release: f64, w: f64 }

impl Mode { const fn new() -> Self { Mode { b1: 0.0, b2: 0.0, gain: 0.0, y1: 0.0, y2: 0.0, r: 0.0, r_release: 0.0, w: 0.0 } } }

#[derive(Clone, Copy)]
struct Voice {
    active: bool,
    order: u64,
    frequency: f64,
    velocity: f64,
    gate: i64,
    modal: bool,
    // exciter
    exciter: usize,
    excite_n: u64,
    excite_len: u64,
    noise: u32,
    excite_lp: f64,
    excite_lp_coef: f64,
    bow: f64,
    comb: usize,
    // string
    write: usize,
    delay_int: usize,
    ap_a: f64,
    ap_x1: f64,
    ap_y1: f64,
    loss: f64,
    loss_state: f64,
    loop_gain: f64,
    loop_gain_release: f64,
    gain_now: f64,
    // modal
    modes: [Mode; MODES],
    // housekeeping
    pan: [f64; 2],
    level: f64,
    energy: f64,
    quiet: u32,
}

impl Voice {
    const fn new() -> Self {
        Voice {
            active: false, order: 0, frequency: 110.0, velocity: 0.0, gate: 0, modal: false, exciter: 0, excite_n: 0, excite_len: 0,
            noise: 0x1234_5678, excite_lp: 0.0, excite_lp_coef: 0.5, bow: 0.0, comb: 0, write: 0, delay_int: 2, ap_a: 0.0, ap_x1: 0.0,
            ap_y1: 0.0, loss: 0.1, loss_state: 0.0, loop_gain: 0.0, loop_gain_release: 0.0, gain_now: 0.0, modes: [Mode::new(); MODES],
            pan: [0.7, 0.7], level: 1.0, energy: 0.0, quiet: 0,
        }
    }
}

#[derive(Clone, Copy)]
struct Sympathetic { pitch_class: i32, used: u64, write: usize, delay_int: usize, ap_a: f64, ap_x1: f64, ap_y1: f64, loss_state: f64, gain: f64 }

impl Sympathetic { const fn new() -> Self { Sympathetic { pitch_class: -1, used: 0, write: 0, delay_int: 2, ap_a: 0.0, ap_x1: 0.0, ap_y1: 0.0, loss_state: 0.0, gain: 0.0 } } }

struct Engine {
    sample_rate: f64,
    params: Params,
    voices: [Voice; VOICES],
    sym: [Sympathetic; SYMPATHETIC],
    counter: u64,
    dc_x: [f64; 2],
    dc_y: [f64; 2],
    dc: f64,
}

static mut ENGINE: Engine = Engine {
    sample_rate: 48_000.0,
    params: Params { material: 0, exciter: 0, tone: 0.5, t60: 2.0, damper: 0.5, position: 0.2, sympathy: 0.3, width: 0.7 },
    voices: [Voice::new(); VOICES],
    sym: [Sympathetic::new(); SYMPATHETIC],
    counter: 0,
    dc_x: [0.0; 2],
    dc_y: [0.0; 2],
    dc: 0.999,
};
static mut LINES: [[f32; LINE]; VOICES] = [[0.0; LINE]; VOICES];
static mut EXCITE: [[f32; LINE]; VOICES] = [[0.0; LINE]; VOICES];
static mut SYM_LINES: [[f32; LINE]; SYMPATHETIC] = [[0.0; LINE]; SYMPATHETIC];
static mut OUTPUT: [f32; 2 * MAX_BLOCK] = [0.0; 2 * MAX_BLOCK];

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    let v = if value.is_finite() { value } else { min };
    if v < min { min } else if v > max { max } else { v }
}

fn pan_gains(pan: f64) -> [f64; 2] {
    let x = (clamp(pan, -1.0, 1.0) + 1.0) * 0.25 * PI;
    [cos(x), sin(x)]
}

fn random(state: &mut u32) -> f64 {
    let mut s = *state;
    s ^= s << 13;
    s ^= s >> 17;
    s ^= s << 5;
    *state = s;
    s as f64 / 4_294_967_295.0 * 2.0 - 1.0
}

/// Per-period loop gain for a decay to −60 dB in `t60` seconds at `frequency`.
fn period_gain(frequency: f64, t60: f64) -> f64 {
    pow(10.0, -3.0 / (frequency * t60))
}

/// Integer delay and first-order Thiran all-pass coefficient for a total loop of `period` samples, after
/// the loss filter's low-frequency delay `loss / (1 − loss)`.
fn tuning(period: f64, loss: f64) -> (usize, f64) {
    let d = clamp(period - loss / (1.0 - loss), 2.618, (LINE - 4) as f64);
    let integer = floor(d - 0.618);
    let fraction = d - integer;
    (integer as usize, (1.0 - fraction) / (1.0 + fraction))
}

impl Engine {
    fn init(&mut self, sample_rate: f64) {
        self.sample_rate = clamp(sample_rate, 8_000.0, 192_000.0);
        self.dc = exp(-2.0 * PI * 20.0 / self.sample_rate);
        self.voices = [Voice::new(); VOICES];
        for (i, v) in self.voices.iter_mut().enumerate() { v.noise = 0x9e37_79b9 ^ ((i as u32 + 1) * 0x85eb_ca6b); }
        self.sym = [Sympathetic::new(); SYMPATHETIC];
        self.counter = 0;
        self.dc_x = [0.0; 2];
        self.dc_y = [0.0; 2];
        unsafe {
            for l in (*core::ptr::addr_of_mut!(LINES)).iter_mut() { l.fill(0.0); }
            for l in (*core::ptr::addr_of_mut!(EXCITE)).iter_mut() { l.fill(0.0); }
            for l in (*core::ptr::addr_of_mut!(SYM_LINES)).iter_mut() { l.fill(0.0); }
        }
        self.apply_width();
    }

    fn apply_width(&mut self) {
        for (i, v) in self.voices.iter_mut().enumerate() { v.pan = pan_gains(SLOT_PAN[i] * self.params.width); }
    }

    fn set_params(&mut self, material: f64, exciter: f64, tone: f64, decay: f64, damper: f64, position: f64, sympathy: f64, width: f64) {
        let p = &mut self.params;
        p.material = clamp(material, 0.0, 3.0) as usize;
        p.exciter = clamp(exciter, 0.0, 2.0) as usize;
        p.tone = clamp(tone, 0.0, 100.0) / 100.0;
        p.t60 = 0.25 * pow(48.0, clamp(decay, 0.0, 100.0) / 100.0); // 0.25 s .. 12 s
        p.damper = clamp(damper, 0.0, 100.0) / 100.0;
        p.position = 0.04 + clamp(position, 0.0, 100.0) / 100.0 * 0.46;
        p.sympathy = clamp(sympathy, 0.0, 100.0) / 100.0;
        p.width = clamp(width, 0.0, 100.0) / 100.0;
        self.apply_width();
    }

    fn note_on(&mut self, frequency: f64, velocity: f64, gate_samples: f64) {
        let sr = self.sample_rate;
        let f = clamp(frequency, 20.0, sr * 0.3);
        let vel = clamp(velocity, 0.0, 1.0);
        let p = self.params;
        self.counter += 1;
        // Free voice, else the oldest.
        let mut slot = 0;
        let mut best = u64::MAX;
        for (i, v) in self.voices.iter().enumerate() {
            let key = if v.active { v.order } else { 0 };
            if key < best { best = key; slot = i; }
        }
        let release_t60 = p.t60 + (0.08 - p.t60) * p.damper;
        let v = &mut self.voices[slot];
        v.active = true;
        v.order = self.counter;
        v.frequency = f;
        v.velocity = pow(vel, 1.3);
        v.gate = clamp(gate_samples, 1.0, 1e12) as i64;
        v.modal = p.material > 0;
        v.level = 1.0 / LEVEL[p.material.min(3)][p.exciter.min(2)];
        v.exciter = p.exciter;
        v.excite_n = 0;
        v.energy = 1.0;
        v.quiet = 0;
        v.bow = 0.0;
        v.excite_lp = 0.0;
        // Exciter brightness: tone and velocity open a one-pole low-pass on the excitation.
        let bright = clamp(0.15 + 0.85 * p.tone * (0.55 + 0.45 * vel), 0.02, 1.0);
        v.excite_lp_coef = 1.0 - exp(-2.0 * PI * (200.0 + 12_000.0 * bright * bright) / sr);
        let period = sr / f;
        v.excite_len = match p.exciter {
            0 => period.max(0.002 * sr) as u64,                                   // pluck: one period
            1 => ((0.0003 + (1.0 - p.tone) * 0.0035) * (1.15 - 0.3 * vel) * sr).max(2.0) as u64, // mallet
            _ => 0,                                                                // bow: the gate
        };
        v.comb = clamp(p.position * period, 1.0, (LINE - 2) as f64) as usize;
        unsafe { (*core::ptr::addr_of_mut!(EXCITE))[slot].fill(0.0); }
        if !v.modal {
            v.loss = 0.04 + (1.0 - p.tone) * 0.5;
            let (integer, a) = tuning(period, v.loss);
            v.delay_int = integer;
            v.ap_a = a;
            v.ap_x1 = 0.0;
            v.ap_y1 = 0.0;
            v.loss_state = 0.0;
            v.loop_gain = period_gain(f, p.t60);
            v.loop_gain_release = period_gain(f, release_t60.max(0.02));
            v.gain_now = v.loop_gain;
            unsafe { (*core::ptr::addr_of_mut!(LINES))[slot].fill(0.0); }
            v.write = 0;
        } else {
            let ratios = RATIOS[p.material - 1];
            let hf = 0.15 + (1.0 - p.tone) * 0.6;
            let shape = 0.35 + 0.65 * p.tone;
            for k in 0..MODES {
                let fk = f * ratios[k];
                let m = &mut v.modes[k];
                if fk >= sr * 0.45 { *m = Mode::new(); continue; }
                let w = 2.0 * PI * fk / sr;
                let t60k = p.t60 / (1.0 + (ratios[k] - 1.0).max(0.0) * hf);
                let r = pow(10.0, -3.0 / (t60k * sr));
                let release = (t60k + (0.08 - t60k) * p.damper).max(0.02);
                let position_weight = sin(PI * (k as f64 + 1.0) * p.position).abs() * 0.7 + 0.3;
                m.w = w;
                m.r = r;
                m.r_release = pow(10.0, -3.0 / (release * sr));
                m.b1 = 2.0 * r * cos(w);
                m.b2 = r * r;
                m.gain = sin(w) * position_weight * pow(shape, k as f64);
                m.y1 = 0.0;
                m.y2 = 0.0;
            }
        }
        // Sympathetic strings: a pitch class already held keeps its string; otherwise the least recently
        // used string retunes to this note, folded into 110–440 Hz.
        let midi = 69.0 + 12.0 * libm::log2(f / 440.0);
        let pc = ((libm::round(midi) as i32 % 12) + 12) % 12;
        let mut target = SYMPATHETIC;
        for (i, s) in self.sym.iter().enumerate() { if s.pitch_class == pc { target = i; } }
        if target == SYMPATHETIC {
            let mut oldest = u64::MAX;
            for (i, s) in self.sym.iter().enumerate() { if s.used < oldest { oldest = s.used; target = i; } }
            let mut fs = f;
            while fs >= 440.0 { fs *= 0.5; }
            while fs < 110.0 { fs *= 2.0; }
            let s = &mut self.sym[target];
            s.pitch_class = pc;
            let (integer, a) = tuning(sr / fs, 0.25);
            s.delay_int = integer;
            s.ap_a = a;
            s.ap_x1 = 0.0;
            s.ap_y1 = 0.0;
            s.loss_state = 0.0;
            s.gain = period_gain(fs, 3.0 + 5.0 * p.t60 / 12.0);
            unsafe { (*core::ptr::addr_of_mut!(SYM_LINES))[target].fill(0.0); }
            s.write = 0;
        }
        self.sym[target].used = self.counter;
    }

    fn panic(&mut self) {
        for v in self.voices.iter_mut() { v.active = false; v.modes = [Mode::new(); MODES]; }
        unsafe {
            for l in (*core::ptr::addr_of_mut!(LINES)).iter_mut() { l.fill(0.0); }
            for l in (*core::ptr::addr_of_mut!(SYM_LINES)).iter_mut() { l.fill(0.0); }
        }
    }

    fn process(&mut self, n: usize) {
        let sr = self.sample_rate;
        let lines = unsafe { &mut *core::ptr::addr_of_mut!(LINES) };
        let excite = unsafe { &mut *core::ptr::addr_of_mut!(EXCITE) };
        let sym_lines = unsafe { &mut *core::ptr::addr_of_mut!(SYM_LINES) };
        let output = unsafe { &mut *core::ptr::addr_of_mut!(OUTPUT) };
        let p = self.params;
        let bow_attack = 1.0 - exp(-1.0 / (0.12 * sr));
        let bow_release = 1.0 - exp(-1.0 / (0.15 * sr));
        let energy_coef = 1.0 - exp(-1.0 / (0.05 * sr));
        let sym_in = 0.04 * p.sympathy;
        let sym_out = 0.9 * p.sympathy;
        let sym_pans = [pan_gains(SYM_PAN[0] * p.width), pan_gains(SYM_PAN[1] * p.width), pan_gains(SYM_PAN[2] * p.width)];
        for i in 0..n {
            let mut left = 0.0;
            let mut right = 0.0;
            let mut send = 0.0;
            for slot in 0..VOICES {
                let v = &mut self.voices[slot];
                if !v.active { continue; }
                let gated = v.gate > 0;
                if gated { v.gate -= 1; }
                // Excitation, then the position comb (x[n] − x[n − comb]).
                let raw = match v.exciter {
                    0 => if v.excite_n < v.excite_len { random(&mut v.noise) } else { 0.0 },
                    1 => if v.excite_n < v.excite_len {
                        let phase = v.excite_n as f64 / v.excite_len as f64;
                        0.5 - 0.5 * cos(2.0 * PI * phase) + 0.08 * random(&mut v.noise)
                    } else { 0.0 },
                    _ => {
                        // A bowed string sustains its own loop, so it needs far less drive than a body.
                        let level = if v.modal { 0.22 } else { 0.09 };
                        let target = if gated { level } else { 0.0 };
                        v.bow += (target - v.bow) * if gated { bow_attack } else { bow_release };
                        if v.bow.abs() < 1e-9 { v.bow = 0.0; }
                        random(&mut v.noise) * v.bow
                    }
                };
                v.excite_n += 1;
                v.excite_lp += (raw - v.excite_lp) * v.excite_lp_coef;
                let shaped = v.excite_lp * v.velocity;
                let history = &mut excite[slot];
                let index = (v.excite_n as usize) & MASK;
                history[index] = shaped as f32;
                let e = shaped - history[(index + LINE - v.comb) & MASK] as f64;

                let y = if !v.modal {
                    let line = &mut lines[slot];
                    let read = line[(v.write + LINE - v.delay_int) & MASK] as f64;
                    let ap = v.ap_a * read + v.ap_x1 - v.ap_a * v.ap_y1;
                    v.ap_x1 = read;
                    v.ap_y1 = ap;
                    v.loss_state += (ap - v.loss_state) * (1.0 - v.loss);
                    if v.loss_state.abs() < 1e-20 { v.loss_state = 0.0; }
                    let target = if gated { v.loop_gain } else { v.loop_gain_release };
                    v.gain_now += (target - v.gain_now) * 0.002;
                    // Soft limit inside the loop keeps bowed strings bounded.
                    let stored = tanh(v.loss_state * v.gain_now + e);
                    line[v.write] = stored as f32;
                    v.write = (v.write + 1) & MASK;
                    v.loss_state
                } else {
                    let mut sum = 0.0;
                    for m in v.modes.iter_mut() {
                        if m.gain == 0.0 { continue; }
                        if !gated && m.r > m.r_release {
                            m.r += (m.r_release - m.r) * 0.002;
                            m.b1 = 2.0 * m.r * cos(m.w);
                            m.b2 = m.r * m.r;
                        }
                        let out = m.b1 * m.y1 - m.b2 * m.y2 + e * m.gain;
                        m.y2 = m.y1;
                        m.y1 = if out.abs() < 1e-20 { 0.0 } else { out };
                        sum += out;
                    }
                    // Level-matched to the plucked string (within a few dB) so changing Material on a
                    // preset does not jump in loudness.
                    sum * 0.08
                };
                v.energy += (y * y - v.energy) * energy_coef;
                let y = y * v.level;
                left += y * v.pan[0];
                right += y * v.pan[1];
                send += y;
                if !gated && v.energy < 1e-12 {
                    v.quiet += 1;
                    if v.quiet > (0.1 * sr) as u32 { v.active = false; }
                } else {
                    v.quiet = 0;
                }
            }
            // Sympathetic strings, fed by everything played.
            if p.sympathy > 0.0 {
                for (k, s) in self.sym.iter_mut().enumerate() {
                    if s.pitch_class < 0 { continue; }
                    let line = &mut sym_lines[k];
                    let read = line[(s.write + LINE - s.delay_int) & MASK] as f64;
                    let ap = s.ap_a * read + s.ap_x1 - s.ap_a * s.ap_y1;
                    s.ap_x1 = read;
                    s.ap_y1 = ap;
                    s.loss_state += (ap - s.loss_state) * 0.75;
                    if s.loss_state.abs() < 1e-20 { s.loss_state = 0.0; }
                    line[s.write] = (s.loss_state * s.gain + send * sym_in) as f32;
                    s.write = (s.write + 1) & MASK;
                    left += s.loss_state * sym_out * sym_pans[k][0];
                    right += s.loss_state * sym_out * sym_pans[k][1];
                }
            }
            let outs = [left, right];
            for c in 0..2 {
                let y = outs[c] - self.dc_x[c] + self.dc * self.dc_y[c];
                self.dc_x[c] = outs[c];
                self.dc_y[c] = if y.abs() < 1e-20 { 0.0 } else { y };
                output[c * MAX_BLOCK + i] = tanh(y) as f32;
            }
        }
    }

    fn active_voices(&self) -> u32 { self.voices.iter().filter(|v| v.active).count() as u32 }
}

#[no_mangle]
pub extern "C" fn init(sample_rate: f64) { unsafe { (*core::ptr::addr_of_mut!(ENGINE)).init(sample_rate) } }

/// material 0 String, 1 Bar, 2 Bell, 3 Glass; exciter 0 Pluck, 1 Strike, 2 Bow; the rest 0–100.
#[no_mangle]
pub extern "C" fn set_params(material: f64, exciter: f64, tone: f64, decay: f64, damper: f64, position: f64, sympathy: f64, width: f64) {
    unsafe { (*core::ptr::addr_of_mut!(ENGINE)).set_params(material, exciter, tone, decay, damper, position, sympathy, width) }
}

/// Starts a note now (at the next processed sample). velocity 0–1; the gate counts down inside.
#[no_mangle]
pub extern "C" fn note_on(frequency: f64, velocity: f64, gate_samples: f64) {
    unsafe { (*core::ptr::addr_of_mut!(ENGINE)).note_on(frequency, velocity, gate_samples) }
}

#[no_mangle]
pub extern "C" fn panic_all() { unsafe { (*core::ptr::addr_of_mut!(ENGINE)).panic() } }

#[no_mangle]
pub extern "C" fn active_voices() -> u32 { unsafe { (*core::ptr::addr_of!(ENGINE)).active_voices() } }

/// 2 × MAX_BLOCK f32: left block then right block.
#[no_mangle]
pub extern "C" fn output_ptr() -> *mut f32 { core::ptr::addr_of_mut!(OUTPUT) as *mut f32 }

#[no_mangle]
pub extern "C" fn max_block() -> u32 { MAX_BLOCK as u32 }

#[no_mangle]
pub extern "C" fn process_block(length: u32) -> u32 {
    let n = if (length as usize) < MAX_BLOCK { length as usize } else { MAX_BLOCK };
    unsafe { (*core::ptr::addr_of_mut!(ENGINE)).process(n) }
    n as u32
}
