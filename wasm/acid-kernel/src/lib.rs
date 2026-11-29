//! Block-processing port of `AcidDspKernel` (src/lib/audio/acid-dsp.ts).
//!
//! The worklet writes one block of per-sample controls (frequency, amplitude, filter envelope,
//! accent and the eight smoothed sound parameters) into linear memory, calls `process_block`, and
//! reads the output block. Every arithmetic step mirrors the TypeScript kernel in the same order and
//! in f64, so the two agree to the last few bits (transcendentals may differ by an ulp).
//! No allocation, no panics on the processing path: all state is static.
#![no_std]

use core::f64::consts::PI;
use libm::{exp, pow, tan, tanh};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

/// Largest block `process_block` accepts (Chrome renders 128; room for larger render quanta).
pub const MAX_BLOCK: usize = 1024;

/// Control channels, each MAX_BLOCK f64 values, in this order.
const FREQUENCY: usize = 0;
const AMPLITUDE: usize = 1;
const FILTER_ENVELOPE: usize = 2;
const ACCENTED: usize = 3; // 0 or 1
const WAVE: usize = 4;
const CUTOFF: usize = 5;
const RESONANCE: usize = 6;
const ENV_AMOUNT: usize = 7;
const DECAY: usize = 8; // carried for completeness; the kernel itself does not read it
const ACCENT: usize = 9;
const SLIDE: usize = 10; // likewise unused by the kernel
const DRIVE: usize = 11;
const CHANNELS: usize = 12;

struct Kernel {
    sample_rate: f64,
    dc_coefficient: f64,
    filter_state: [f64; 4],
    phase: f64,
    dc_input: f64,
    dc_output: f64,
}

static mut KERNEL: Kernel = Kernel { sample_rate: 48_000.0, dc_coefficient: 0.0, filter_state: [0.0; 4], phase: 0.0, dc_input: 0.0, dc_output: 0.0 };
static mut CONTROLS: [f64; CHANNELS * MAX_BLOCK] = [0.0; CHANNELS * MAX_BLOCK];
static mut OUTPUT: [f32; MAX_BLOCK] = [0.0; MAX_BLOCK];

#[inline(always)]
fn clamp_acid(value: f64, min: f64, max: f64) -> f64 {
    // Math.max(min, Math.min(max, Number.isFinite(value) ? value : min))
    let v = if value.is_finite() { value } else { min };
    let upper = if v < max { v } else { max };
    if upper > min { upper } else { min }
}

#[inline(always)]
fn poly_blep(phase: f64, increment: f64) -> f64 {
    if phase < increment {
        let n = phase / increment;
        return n + n - n * n - 1.0;
    }
    if phase > 1.0 - increment {
        let n = (phase - 1.0) / increment;
        return n * n + n + n + 1.0;
    }
    0.0
}

#[inline(always)]
fn acid_cutoff_hz(value: f64) -> f64 {
    55.0 * pow(2.0, clamp_acid(value, 0.0, 100.0) / 100.0 * 7.9)
}

impl Kernel {
    fn init(&mut self, sample_rate: f64) {
        self.sample_rate = clamp_acid(sample_rate, 8_000.0, 192_000.0);
        self.dc_coefficient = exp(-2.0 * PI * 18.0 / self.sample_rate);
        self.phase = 0.0;
        self.reset();
    }

    fn reset(&mut self) {
        self.filter_state = [0.0; 4];
        self.dc_input = 0.0;
        self.dc_output = 0.0;
    }

    #[inline(always)]
    fn one_pole(&mut self, input: f64, stage: usize, coefficient: f64) -> f64 {
        let state = self.filter_state[stage];
        let delta = (input - state) * coefficient;
        let output = delta + state;
        self.filter_state[stage] = output + delta;
        output
    }

    #[inline(always)]
    fn ladder(&mut self, input: f64, cutoff: f64, resonance: f64, rate: f64) -> f64 {
        let normalized = clamp_acid(cutoff, 30.0, rate * 0.42);
        let g = tan(PI * normalized / rate);
        let c = g / (1.0 + g);
        let c2 = c * c;
        let c3 = c2 * c;
        let c4 = c3 * c;
        let s = self.filter_state;
        let sigma = c3 * s[0] + c2 * s[1] + c * s[2] + s[3];
        let driven = tanh(input - resonance * sigma) / (1.0 + resonance * c4);
        let first = self.one_pole(driven, 0, c);
        let second = self.one_pole(first, 1, c);
        let third = self.one_pole(second, 2, c);
        self.one_pole(third, 3, c)
    }

    #[inline(always)]
    fn process(&mut self, frequency: f64, amplitude: f64, filter_envelope: f64, accented: bool, p: &[f64; 8], oversampling: u32) -> f64 {
        let [wave, cutoff_param, resonance_param, env_amount, _decay, accent, _slide, drive_param] = *p;
        let mut sum = 0.0;
        let internal_rate = self.sample_rate * oversampling as f64;
        for _ in 0..oversampling {
            let safe_frequency = clamp_acid(frequency, 8.0, internal_rate * 0.225);
            let increment = safe_frequency / internal_rate;
            self.phase = (self.phase + increment) % 1.0;
            let phase = self.phase;
            let saw = phase * 2.0 - 1.0 - poly_blep(phase, increment);
            let square = (if phase < 0.5 { 1.0 } else { -1.0 }) + poly_blep(phase, increment) - poly_blep((phase + 0.5) % 1.0, increment);
            let wave_mix = clamp_acid(wave, 0.0, 1.0);
            let oscillator = saw + (square - saw) * wave_mix;

            let drive = clamp_acid(drive_param, 0.0, 100.0) / 100.0;
            let pre_driven = tanh(oscillator * (1.0 + drive * 5.5));
            let accent_depth = if accented { clamp_acid(accent, 0.0, 100.0) / 100.0 } else { 0.0 };
            let envelope_octaves = filter_envelope * clamp_acid(env_amount, 0.0, 100.0) / 100.0 * (4.8 + accent_depth * 2.4);
            let cutoff = acid_cutoff_hz(cutoff_param) * pow(2.0, envelope_octaves);
            let resonance = 0.15 + clamp_acid(resonance_param, 0.0, 100.0) / 100.0 * 3.68;
            let filtered = self.ladder(pre_driven, cutoff, resonance, internal_rate);
            sum += tanh(filtered * (1.0 + drive * 3.2)) * (0.72 - drive * 0.18);
        }
        let input = sum / oversampling as f64 * clamp_acid(amplitude, 0.0, 1.5);
        let blocked = input - self.dc_input + self.dc_coefficient * self.dc_output;
        if !blocked.is_finite() {
            self.reset();
            return 0.0;
        }
        self.dc_input = input;
        self.dc_output = blocked;
        clamp_acid(blocked * 4.0, -1.2, 1.2)
    }
}

/// Prepares the kernel for a sample rate (clamped to 8–192 kHz) and clears all state.
#[no_mangle]
pub extern "C" fn init(sample_rate: f64) {
    unsafe { (*core::ptr::addr_of_mut!(KERNEL)).init(sample_rate) }
}

/// Clears filter and DC state (panic), keeping the oscillator phase like the TS kernel.
#[no_mangle]
pub extern "C" fn reset() {
    unsafe { (*core::ptr::addr_of_mut!(KERNEL)).reset() }
}

/// Byte offset of the control block: CHANNELS × MAX_BLOCK f64, channel-major.
#[no_mangle]
pub extern "C" fn controls_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(CONTROLS) as *mut f64
}

/// Byte offset of the MAX_BLOCK f32 output block.
#[no_mangle]
pub extern "C" fn output_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(OUTPUT) as *mut f32
}

#[no_mangle]
pub extern "C" fn max_block() -> u32 {
    MAX_BLOCK as u32
}

/// Processes `length` samples (clamped to MAX_BLOCK) at 1× or 2× oversampling. Returns samples written.
#[no_mangle]
pub extern "C" fn process_block(length: u32, oversampling: u32) -> u32 {
    let n = if (length as usize) < MAX_BLOCK { length as usize } else { MAX_BLOCK };
    let os = if oversampling >= 2 { 2 } else { 1 };
    unsafe {
        let kernel = &mut *core::ptr::addr_of_mut!(KERNEL);
        let controls = &*core::ptr::addr_of!(CONTROLS);
        let output = &mut *core::ptr::addr_of_mut!(OUTPUT);
        let at = |channel: usize, index: usize| *controls.get_unchecked(channel * MAX_BLOCK + index);
        for i in 0..n {
            let params = [at(WAVE, i), at(CUTOFF, i), at(RESONANCE, i), at(ENV_AMOUNT, i), at(DECAY, i), at(ACCENT, i), at(SLIDE, i), at(DRIVE, i)];
            let sample = kernel.process(at(FREQUENCY, i), at(AMPLITUDE, i), at(FILTER_ENVELOPE, i), at(ACCENTED, i) != 0.0, &params, os);
            *output.get_unchecked_mut(i) = sample as f32;
        }
    }
    n as u32
}
