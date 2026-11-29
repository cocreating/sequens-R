//! Shared Tape delay (AD-021). The same topology as the native Clean delay in rack-graph.ts — two taps
//! (the second 1.5× the first), cross feedback, a 160 Hz high-pass and a 4.8 kHz low-pass on every
//! repeat, taps panned ±0.72 — with what native nodes cannot do sample by sample:
//! - cubic (Hermite) fractional reads, so wow, flutter and drift bend the pitch without zipper noise;
//! - delay-time changes glide like a tape speed change (the repeats re-pitch) instead of jumping;
//! - drive saturates inside the loop at every pass and darkens the low-pass (4.8 kHz → ≈2.95 kHz);
//! - every render is bit-identical, live or offline, on every engine.
//! Wear and drive use the same depths and curves as the Clean delay (rack-graph.ts) so the knobs mean
//! the same thing on both types. Static memory only; nothing allocates while processing.
#![no_std]

use core::f64::consts::PI;
use libm::{cos, sin, tanh};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

pub const MAX_BLOCK: usize = 1024;
const BUFFER: usize = 1 << 19; // 524,288 samples: 5 s up to 96 kHz (shorter above)
const MASK: usize = BUFFER - 1;
const PAN: f64 = 0.72;
const WOW_HZ: f64 = 0.55;
const FLUTTER_HZ: f64 = 6.7;
const WOW_SECONDS: f64 = 0.0024;
const FLUTTER_SECONDS: f64 = 0.00011;
const DRIFT_SECONDS: f64 = 0.0011;
const DRIFT_POINT_SECONDS: f64 = 0.35;
const GLIDE_SECONDS: f64 = 0.12;

#[derive(Clone, Copy)]
struct Biquad { b0: f64, b1: f64, b2: f64, a1: f64, a2: f64, z1: f64, z2: f64 }

impl Biquad {
    const fn new() -> Self { Biquad { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0, z1: 0.0, z2: 0.0 } }

    /// RBJ Butterworth (Q = 1/√2) low- or high-pass, coefficients only (state kept).
    fn set(&mut self, high: bool, frequency: f64, sample_rate: f64) {
        let w = 2.0 * PI * frequency / sample_rate;
        let (sw, cw) = (sin(w), cos(w));
        let alpha = sw / (2.0 * core::f64::consts::FRAC_1_SQRT_2);
        let a0 = 1.0 + alpha;
        let (b0, b1, b2) = if high { ((1.0 + cw) / 2.0, -(1.0 + cw), (1.0 + cw) / 2.0) } else { ((1.0 - cw) / 2.0, 1.0 - cw, (1.0 - cw) / 2.0) };
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = -2.0 * cw / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    #[inline(always)]
    fn run(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        if self.z1.abs() < 1e-25 { self.z1 = 0.0; }
        if self.z2.abs() < 1e-25 { self.z2 = 0.0; }
        y
    }
}

/// Seeded, cosine-smoothed random walk in [-1, 1] with a point every 0.35 s; never repeats.
#[derive(Clone, Copy)]
struct Drift { state: u32, from: f64, to: f64, phase: f64, step: f64 }

impl Drift {
    const fn new(seed: u32) -> Self { Drift { state: seed, from: 0.0, to: 0.0, phase: 0.0, step: 0.0 } }

    fn next_point(&mut self) -> f64 {
        let mut s = self.state;
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        self.state = s;
        s as f64 / 4_294_967_295.0 * 2.0 - 1.0
    }

    fn init(&mut self, sample_rate: f64) {
        self.from = self.next_point();
        self.to = self.next_point();
        self.phase = 0.0;
        self.step = 1.0 / (DRIFT_POINT_SECONDS * sample_rate);
    }

    #[inline(always)]
    fn run(&mut self) -> f64 {
        let value = self.from + (self.to - self.from) * (1.0 - cos(PI * self.phase)) * 0.5;
        self.phase += self.step;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
            self.from = self.to;
            self.to = self.next_point();
        }
        value
    }
}

struct Tape {
    sample_rate: f64,
    write: usize,
    delay: [f64; 2],      // smoothed delay, samples
    target: [f64; 2],
    started: bool,
    glide: f64,
    feedback: f64,
    wear_depths: [f64; 3], // wow, flutter, drift (samples)
    drive_mix: f64,
    drive_k: f64,
    drive: f64,
    high: [Biquad; 2],
    low: [Biquad; 2],
    wow_phase: f64,
    flutter_phase: f64,
    drift: [Drift; 2],
    pans: [[f64; 2]; 2],   // tap → (left, right) gains
}

static mut TAPE: Tape = Tape {
    sample_rate: 48_000.0, write: 0, delay: [0.0; 2], target: [0.0; 2], started: false, glide: 0.0, feedback: 0.0,
    wear_depths: [0.0; 3], drive_mix: 0.0, drive_k: 1.0, drive: -1.0, high: [Biquad::new(); 2], low: [Biquad::new(); 2],
    wow_phase: 0.0, flutter_phase: 0.0, drift: [Drift::new(0x5eed_7a9e), Drift::new(0x0b1d_c4a1)], pans: [[0.0; 2]; 2],
};
static mut LINES: [[f32; BUFFER]; 2] = [[0.0; BUFFER]; 2];
static mut INPUT: [f32; 2 * MAX_BLOCK] = [0.0; 2 * MAX_BLOCK];
static mut OUTPUT: [f32; 2 * MAX_BLOCK] = [0.0; 2 * MAX_BLOCK];

#[inline(always)]
fn clamp(value: f64, min: f64, max: f64) -> f64 {
    let v = if value.is_finite() { value } else { min };
    if v < min { min } else if v > max { max } else { v }
}

/// Mono pan law of the Web Audio StereoPannerNode, for a mono source.
fn pan_gains(pan: f64) -> [f64; 2] {
    let x = (pan + 1.0) * 0.5 * PI * 0.5;
    [cos(x), sin(x)]
}

#[inline(always)]
fn hermite(line: &[f32; BUFFER], position: f64) -> f64 {
    let base = libm::floor(position);
    let t = position - base;
    let i = base as isize;
    let at = |offset: isize| line[((i + offset) as usize) & MASK] as f64;
    let (xm1, x0, x1, x2) = (at(-1), at(0), at(1), at(2));
    let c1 = 0.5 * (x1 - xm1);
    let c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
    let c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    ((c3 * t + c2) * t + c1) * t + x0
}

impl Tape {
    fn init(&mut self, sample_rate: f64) {
        self.sample_rate = clamp(sample_rate, 8_000.0, 192_000.0);
        self.write = 0;
        self.started = false;
        self.glide = 1.0 - libm::exp(-1.0 / (GLIDE_SECONDS * self.sample_rate));
        self.wow_phase = 0.0;
        self.flutter_phase = 0.0;
        self.drift = [Drift::new(0x5eed_7a9e), Drift::new(0x0b1d_c4a1)];
        for d in self.drift.iter_mut() { d.init(self.sample_rate); }
        self.pans = [pan_gains(-PAN), pan_gains(PAN)];
        for tap in 0..2 {
            self.high[tap] = Biquad::new();
            self.low[tap] = Biquad::new();
            self.high[tap].set(true, 160.0, self.sample_rate);
        }
        self.drive = -1.0;
        self.set_drive(0.0);
        unsafe { for line in (*core::ptr::addr_of_mut!(LINES)).iter_mut() { line.fill(0.0); } }
    }

    fn set_drive(&mut self, drive: f64) {
        if drive == self.drive { return; }
        self.drive = drive;
        let amount = clamp(drive, 0.0, 100.0) / 100.0;
        self.drive_k = 1.0 + amount * 3.0;
        // Fully in by 10% so small settings are audible, continuous from the clean loop at 0.
        self.drive_mix = if amount * 10.0 < 1.0 { amount * 10.0 } else { 1.0 };
        let cutoff = clamp(4_800.0 * libm::pow(2.0, -0.7 * amount), 30.0, self.sample_rate * 0.4);
        for tap in 0..2 { self.low[tap].set(false, cutoff, self.sample_rate); }
    }

    fn set_params(&mut self, delay_seconds: f64, feedback: f64, wear: f64, drive: f64) {
        let max = (BUFFER - 8) as f64;
        let a = clamp(delay_seconds * self.sample_rate, 4.0, max / 1.5);
        self.target = [a, a * 1.5];
        if !self.started {
            self.delay = self.target;
            self.started = true;
        }
        self.feedback = clamp(feedback, 0.0, 0.9);
        let amount = libm::pow(clamp(wear, 0.0, 100.0) / 100.0, 1.5);
        self.wear_depths = [amount * WOW_SECONDS * self.sample_rate, amount * FLUTTER_SECONDS * self.sample_rate, amount * DRIFT_SECONDS * self.sample_rate];
        self.set_drive(drive);
    }

    #[inline(always)]
    fn saturate(&self, x: f64) -> f64 {
        if self.drive_mix == 0.0 { return x; }
        let k = self.drive_k;
        x + (tanh(x * k) / k - x) * self.drive_mix
    }

    fn process(&mut self, n: usize) {
        let lines = unsafe { &mut *core::ptr::addr_of_mut!(LINES) };
        let input = unsafe { &*core::ptr::addr_of!(INPUT) };
        let output = unsafe { &mut *core::ptr::addr_of_mut!(OUTPUT) };
        let wow_step = 2.0 * PI * WOW_HZ / self.sample_rate;
        let flutter_step = 2.0 * PI * FLUTTER_HZ / self.sample_rate;
        let worn = self.wear_depths[0] > 0.0;
        for i in 0..n {
            // A stereo send summed, as the native taps hear a centred source through their panners.
            let source = input[i] as f64 + input[MAX_BLOCK + i] as f64;
            let shared = if worn { self.wear_depths[0] * sin(self.wow_phase) + self.wear_depths[1] * sin(self.flutter_phase) } else { 0.0 };
            let mut taps = [0.0f64; 2];
            for t in 0..2 {
                self.delay[t] += (self.target[t] - self.delay[t]) * self.glide;
                let modulation = if worn { shared + self.wear_depths[2] * self.drift[t].run() } else { 0.0 };
                let read = self.write as f64 - (self.delay[t] + modulation);
                let raw = hermite(&lines[t], read + BUFFER as f64);
                taps[t] = self.low[t].run(self.high[t].run(raw));
            }
            let loops = [self.saturate(taps[0]), self.saturate(taps[1])];
            lines[0][self.write] = (source + self.feedback * loops[1]) as f32;
            lines[1][self.write] = (source + self.feedback * loops[0]) as f32;
            self.write = (self.write + 1) & MASK;
            output[i] = (taps[0] * self.pans[0][0] + taps[1] * self.pans[1][0]) as f32;
            output[MAX_BLOCK + i] = (taps[0] * self.pans[0][1] + taps[1] * self.pans[1][1]) as f32;
            if worn {
                self.wow_phase += wow_step;
                if self.wow_phase > 2.0 * PI { self.wow_phase -= 2.0 * PI; }
                self.flutter_phase += flutter_step;
                if self.flutter_phase > 2.0 * PI { self.flutter_phase -= 2.0 * PI; }
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn init(sample_rate: f64) { unsafe { (*core::ptr::addr_of_mut!(TAPE)).init(sample_rate) } }

#[no_mangle]
pub extern "C" fn set_params(delay_seconds: f64, feedback: f64, wear: f64, drive: f64) {
    unsafe { (*core::ptr::addr_of_mut!(TAPE)).set_params(delay_seconds, feedback, wear, drive) }
}

/// 2 × MAX_BLOCK f32: left block then right block.
#[no_mangle]
pub extern "C" fn input_ptr() -> *mut f32 { core::ptr::addr_of_mut!(INPUT) as *mut f32 }

/// 2 × MAX_BLOCK f32: left block then right block (the wet return only).
#[no_mangle]
pub extern "C" fn output_ptr() -> *mut f32 { core::ptr::addr_of_mut!(OUTPUT) as *mut f32 }

#[no_mangle]
pub extern "C" fn max_block() -> u32 { MAX_BLOCK as u32 }

#[no_mangle]
pub extern "C" fn process_block(length: u32) -> u32 {
    let n = if (length as usize) < MAX_BLOCK { length as usize } else { MAX_BLOCK };
    unsafe { (*core::ptr::addr_of_mut!(TAPE)).process(n) }
    n as u32
}
