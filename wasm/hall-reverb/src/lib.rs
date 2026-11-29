//! Shared Hall reverb (AD-021): an eight-line feedback delay network. A stereo send (summed) passes an
//! 18 ms predelay, a 120 Hz high-pass and four series all-pass diffusers into eight delay lines (31–71
//! ms, mutually prime lengths) mixed by a Householder matrix. Each line's read point drifts slowly
//! (different sine rates), which keeps the tail from ringing metallically; each line has its own decay
//! gain for a 2.2 s low-frequency RT60 and a damping low-pass so highs die about twice as fast. Two
//! orthogonal output sums give a wide, decorrelated stereo tail. Static memory; deterministic.
#![no_std]

use core::f64::consts::PI;
use libm::{exp, pow, sin};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

pub const MAX_BLOCK: usize = 1024;
const LINES: usize = 8;
const LINE_BUFFER: usize = 1 << 14; // 16,384 samples: ≈85 ms at 192 kHz
const LINE_MASK: usize = LINE_BUFFER - 1;
const PRE_BUFFER: usize = 1 << 12; // predelay: 18 ms up to 192 kHz
const PRE_MASK: usize = PRE_BUFFER - 1;
const DIFFUSERS: usize = 4;
const DIFFUSER_BUFFER: usize = 1 << 12;
const DIFFUSER_MASK: usize = DIFFUSER_BUFFER - 1;
const LINE_MS: [f64; LINES] = [31.71, 37.11, 40.39, 45.37, 51.31, 57.07, 63.41, 70.93];
const LFO_HZ: [f64; LINES] = [0.11, 0.17, 0.23, 0.29, 0.37, 0.43, 0.53, 0.61];
const MOD_MS: f64 = 0.32;
const DIFFUSER_MS: [f64; DIFFUSERS] = [4.771, 3.595, 12.73, 9.307];
const DIFFUSION: f64 = 0.62;
const RT60_SECONDS: f64 = 2.2;
const DAMPING_HZ: f64 = 5_200.0;
const PREDELAY_MS: f64 = 18.0;
const OUT_LEFT: [f64; LINES] = [1.0, -1.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0];
const OUT_RIGHT: [f64; LINES] = [1.0, 1.0, -1.0, -1.0, 1.0, 1.0, -1.0, -1.0];
/// Output scale, calibrated so a centred impulse returns about the energy of the Room convolver.
const OUTPUT_GAIN: f64 = 0.36;

struct Hall {
    sample_rate: f64,
    write: usize,
    pre_write: usize,
    pre_delay: usize,
    lengths: [f64; LINES],
    mod_depth: f64,
    lfo_phase: [f64; LINES],
    lfo_step: [f64; LINES],
    gains: [f64; LINES],
    damping: f64,
    damp_state: [f64; LINES],
    diffuser_lengths: [usize; DIFFUSERS],
    diffuser_write: usize,
    highpass_coefficient: f64,
    highpass_x: f64,
    highpass_y: f64,
    out_highpass: [f64; 2],
    out_previous: [f64; 2],
}

static mut HALL: Hall = Hall {
    sample_rate: 48_000.0, write: 0, pre_write: 0, pre_delay: 0, lengths: [0.0; LINES], mod_depth: 0.0, lfo_phase: [0.0; LINES],
    lfo_step: [0.0; LINES], gains: [0.0; LINES], damping: 0.0, damp_state: [0.0; LINES], diffuser_lengths: [0; DIFFUSERS],
    diffuser_write: 0, highpass_coefficient: 0.0, highpass_x: 0.0, highpass_y: 0.0, out_highpass: [0.0; 2], out_previous: [0.0; 2],
};
static mut DELAYS: [[f32; LINE_BUFFER]; LINES] = [[0.0; LINE_BUFFER]; LINES];
static mut PRE: [f32; PRE_BUFFER] = [0.0; PRE_BUFFER];
static mut DIFFUSE: [[f32; DIFFUSER_BUFFER]; DIFFUSERS] = [[0.0; DIFFUSER_BUFFER]; DIFFUSERS];
static mut INPUT: [f32; 2 * MAX_BLOCK] = [0.0; 2 * MAX_BLOCK];
static mut OUTPUT: [f32; 2 * MAX_BLOCK] = [0.0; 2 * MAX_BLOCK];

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    let v = if value.is_finite() { value } else { min };
    if v < min { min } else if v > max { max } else { v }
}

impl Hall {
    fn init(&mut self, sample_rate: f64) {
        let sr = clamp(sample_rate, 8_000.0, 192_000.0);
        self.sample_rate = sr;
        self.write = 0;
        self.pre_write = 0;
        self.diffuser_write = 0;
        self.pre_delay = clamp(PREDELAY_MS * 0.001 * sr, 1.0, (PRE_BUFFER - 1) as f64) as usize;
        self.mod_depth = MOD_MS * 0.001 * sr;
        for i in 0..LINES {
            self.lengths[i] = LINE_MS[i] * 0.001 * sr;
            self.lfo_phase[i] = i as f64 * PI / 4.0;
            self.lfo_step[i] = 2.0 * PI * LFO_HZ[i] / sr;
            // −60 dB after RT60: per pass g = 10^(−3 · length / RT60).
            self.gains[i] = pow(10.0, -3.0 * (LINE_MS[i] * 0.001) / RT60_SECONDS);
            self.damp_state[i] = 0.0;
        }
        self.damping = 1.0 - exp(-2.0 * PI * DAMPING_HZ / sr);
        for i in 0..DIFFUSERS { self.diffuser_lengths[i] = clamp(DIFFUSER_MS[i] * 0.001 * sr, 1.0, (DIFFUSER_BUFFER - 1) as f64) as usize; }
        self.highpass_coefficient = exp(-2.0 * PI * 120.0 / sr);
        self.highpass_x = 0.0;
        self.highpass_y = 0.0;
        self.out_highpass = [0.0; 2];
        self.out_previous = [0.0; 2];
        unsafe {
            for line in (*core::ptr::addr_of_mut!(DELAYS)).iter_mut() { line.fill(0.0); }
            (*core::ptr::addr_of_mut!(PRE)).fill(0.0);
            for line in (*core::ptr::addr_of_mut!(DIFFUSE)).iter_mut() { line.fill(0.0); }
        }
    }

    fn process(&mut self, n: usize) {
        let delays = unsafe { &mut *core::ptr::addr_of_mut!(DELAYS) };
        let pre = unsafe { &mut *core::ptr::addr_of_mut!(PRE) };
        let diffuse = unsafe { &mut *core::ptr::addr_of_mut!(DIFFUSE) };
        let input = unsafe { &*core::ptr::addr_of!(INPUT) };
        let output = unsafe { &mut *core::ptr::addr_of_mut!(OUTPUT) };
        let dc = exp(-2.0 * PI * 18.0 / self.sample_rate);
        for i in 0..n {
            let source = (input[i] as f64 + input[MAX_BLOCK + i] as f64) * 0.5;
            pre[self.pre_write] = source as f32;
            let delayed = pre[(self.pre_write + PRE_BUFFER - self.pre_delay) & PRE_MASK] as f64;
            self.pre_write = (self.pre_write + 1) & PRE_MASK;
            // One-pole high-pass: keep low end out of the tail.
            let high = self.highpass_coefficient * (self.highpass_y + delayed - self.highpass_x);
            self.highpass_x = delayed;
            self.highpass_y = if high.abs() < 1e-25 { 0.0 } else { high };
            // Series Schroeder all-passes.
            let mut x = high;
            for d in 0..DIFFUSERS {
                let buffered = diffuse[d][(self.diffuser_write + DIFFUSER_BUFFER - self.diffuser_lengths[d]) & DIFFUSER_MASK] as f64;
                let v = x + DIFFUSION * buffered;
                diffuse[d][self.diffuser_write] = v as f32;
                x = buffered - DIFFUSION * v;
            }
            self.diffuser_write = (self.diffuser_write + 1) & DIFFUSER_MASK;

            // Read the eight lines (linearly interpolated, slowly modulated) and damp them.
            let mut taps = [0.0f64; LINES];
            let mut sum = 0.0;
            for l in 0..LINES {
                let length = self.lengths[l] + self.mod_depth * sin(self.lfo_phase[l]);
                self.lfo_phase[l] += self.lfo_step[l];
                if self.lfo_phase[l] > 2.0 * PI { self.lfo_phase[l] -= 2.0 * PI; }
                let position = self.write as f64 - length + LINE_BUFFER as f64;
                let base = libm::floor(position);
                let t = position - base;
                let j = base as usize;
                let a = delays[l][j & LINE_MASK] as f64;
                let b = delays[l][(j + 1) & LINE_MASK] as f64;
                let read = a + (b - a) * t;
                self.damp_state[l] += (read - self.damp_state[l]) * self.damping;
                if self.damp_state[l].abs() < 1e-25 { self.damp_state[l] = 0.0; }
                taps[l] = self.damp_state[l] * self.gains[l];
                sum += taps[l];
            }
            // Householder feedback: y = x − (2/N)·Σx, energy preserving; the line gains set the decay.
            let reflect = sum * (2.0 / LINES as f64);
            let mut left = 0.0;
            let mut right = 0.0;
            for l in 0..LINES {
                delays[l][self.write] = (taps[l] - reflect + x * 0.5) as f32;
                left += taps[l] * OUT_LEFT[l];
                right += taps[l] * OUT_RIGHT[l];
            }
            self.write = (self.write + 1) & LINE_MASK;
            // DC blockers on the outputs.
            let outs = [left * OUTPUT_GAIN, right * OUTPUT_GAIN];
            for c in 0..2 {
                let y = outs[c] - self.out_previous[c] + dc * self.out_highpass[c];
                self.out_previous[c] = outs[c];
                self.out_highpass[c] = if y.abs() < 1e-25 { 0.0 } else { y };
                output[c * MAX_BLOCK + i] = y as f32;
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn init(sample_rate: f64) { unsafe { (*core::ptr::addr_of_mut!(HALL)).init(sample_rate) } }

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
    unsafe { (*core::ptr::addr_of_mut!(HALL)).process(n) }
    n as u32
}
