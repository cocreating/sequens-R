import type { ModuleType, ParamDefinition } from '../core/pattern';

export interface ModuleHelpInfo {
  title: string;
  body: string;
}

const CONTROL_HELP: Readonly<Record<string, ModuleHelpInfo>> = {
  module: {
    title: 'Module panel',
    body: 'This panel generates or controls one musical layer. Hover a control to learn what it changes; the controls remain usable while Help is on.',
  },
  'help-toggle': {
    title: 'Contextual help',
    body: 'Keeps help active for this module. Hover a control or move to it with the keyboard to see its explanation here.',
  },
  reorder: {
    title: 'Reorder module',
    body: 'Drag this handle to move the module earlier or later in the rack. Reordering changes the studio layout, not the generated notes.',
  },
  'module-name': {
    title: 'Module name',
    body: 'Rename this module for easier routing, scene recall, mixer control, and exported file identification.',
  },
  'module-width': {
    title: 'Full-width module',
    body: 'Makes this module span every desktop studio lane in its own row. Toggle it again to restore the regular multi-column layout.',
  },
  'module-color': {
    title: 'Module color',
    body: 'Chooses a dark background tone for this module. The choice is saved in project files and does not change its sound or pattern.',
  },
  monitor: {
    title: 'Monitor',
    body: 'Turns this module’s internal sound on or off. MIDI can still be routed to external hardware independently.',
  },
  solo: {
    title: 'Solo',
    body: 'Auditions this module by silencing other non-soloed sound modules. More than one module can be soloed.',
  },
  mute: {
    title: 'Mute',
    body: 'Stops this module from producing scheduled notes or control events until it is unmuted.',
  },
  duplicate: {
    title: 'Duplicate',
    body: 'Creates a copy directly after this module, including its generator settings, routing, pattern slots, and automation.',
  },
  collapse: {
    title: 'Collapse / expand',
    body: 'Hides or reveals the module editor without changing playback, routing, or saved settings.',
  },
  delete: {
    title: 'Delete module',
    body: 'Removes this module from the current rack. At least one module must remain, and the action can be undone.',
  },
  'midi-output': {
    title: 'MIDI output',
    body: 'Routes this module to a connected MIDI destination. Choose None to keep it local; selecting hardware turns internal monitoring off to avoid doubling.',
  },
  'midi-channel': {
    title: 'MIDI channel',
    body: 'Sets the base MIDI channel used by this module. Multi-channel generators may add channel offsets to this value.',
  },
  'export-midi': {
    title: 'Export module MIDI',
    body: 'Saves only this module’s deterministic note and control events as a Standard MIDI File for the selected export length.',
  },
  'pattern-slots': {
    title: 'Pattern slots',
    body: 'Stores eight deterministic variations inside the module. Selecting a slot recalls its seed and pattern state.',
  },
  seed: {
    title: 'Seed',
    body: 'The number that makes generation repeatable. The same seed and settings always reproduce the same pattern.',
  },
  'copy-seed': {
    title: 'Copy seed',
    body: 'Copies the current seed to the clipboard so this exact variation can be recorded or shared.',
  },
  'mutation-intensity': {
    title: 'Mutation level',
    body: 'Levels 1–4 mutate immediately, from subtle to broad. Random fully regenerates the pattern. Auto Mutate reuses the last choice.',
  },
  mutate: {
    title: 'Mutate',
    body: 'Click a numbered level to make that mutation immediately, or Random for a complete fresh variation. The result remains repeatable from its saved seed.',
  },
  revert: {
    title: 'Revert mutation',
    body: 'Restores the pattern from immediately before the most recent mutation.',
  },
  'auto-mutate': {
    title: 'Automatic mutation',
    body: 'Applies a new deterministic mutation at the chosen loop interval while the transport runs.',
  },
  'mutation-frequency': {
    title: 'Mutation interval',
    body: 'Sets how many completed loops pass before automatic mutation is applied.',
  },
  orbit: {
    title: 'Orbit editor',
    body: 'Open the circular editor for this pattern. Edit drum hits, rotate Euclidean rings, inspect Acid, Bass, Synth, Arp, Chords, and Resonator events, or explore continuous Drone fields during playback. Close with Escape to return to the rack.',
  },
  'step-grid': {
    title: 'Pattern steps',
    body: 'Shows generated events across time. In a Drums module, click a step to toggle it; other generators display their resulting pattern here.',
  },
  'drone-field': {
    title: 'Continuous drone field',
    body: 'Shows each sustained voice across the loop. The anchor never drops; upper lanes can glide to new scale tones at bar boundaries.',
  },
  'piano-roll': {
    title: 'Piano roll',
    body: 'Author or load key-aware melodies, edit velocity and accents, transpose by degree or octave, zoom or scroll with the piano keyboard, and audition through the current monitor and MIDI route.',
  },
  'add-note': {
    title: 'Add note',
    body: 'Adds a note at the first available step, using the current pitch mode and project key.',
  },
  'record-movement': {
    title: 'Record movement',
    body: 'Captures changes to the four CC value controls into the module loop while recording is active.',
  },
  'clear-automation': {
    title: 'Clear automation',
    body: 'Removes every recorded CC movement point from this module. The static control values remain unchanged.',
  },
  'automation-count': {
    title: 'Recorded automation',
    body: 'Shows how many CC movement points are stored in this module’s loop.',
  },
  'mixer-solo': {
    title: 'Mixer solo',
    body: 'Auditions this channel while silencing other non-soloed sound modules.',
  },
  'mixer-mute': {
    title: 'Mixer mute',
    body: 'Silences this channel without changing its generator or saved level.',
  },
  'mixer-level': {
    title: 'Mixer level',
    body: 'Sets this module’s internal audio level. It does not scale outgoing MIDI velocity or CC values.',
  },
};

const PARAMETER_HELP: Readonly<Record<string, string>> = {
  'drums.steps': 'Sets the pattern length to 16 or 32 sixteenth-note steps.',
  'drums.groove': 'Chooses the rhythmic style used to distribute hits across the drum lanes.',
  'drums.swing': 'Delays alternating sixteenth notes to add shuffle while preserving the loop length.',
  'drums.humanize': 'Adds deterministic timing and velocity variation so repeated hits feel less rigid.',
  'bass.style': 'Chooses the melodic and rhythmic strategy used to generate the bass line.',
  'bass.steps': 'Sets the bass pattern length in sixteenth-note steps.',
  'bass.range': 'Sets how many octaves the generated bass line may travel.',
  'bass.density': 'Controls how many available steps receive bass notes.',
  'bass.drive': 'Raises generated Bass note velocity for a more forceful sequence. This changes outgoing MIDI velocity; use Sound Drive for audio saturation.',
  'bass.octave': 'Sets the register around which bass pitches are generated.',
  'bass.gate': 'Sets note length as a percentage of each occupied step.',
  'acid.fill': 'Controls how densely the acid line fills the available steps.',
  'acid.steps': 'Sets the acid pattern length in sixteenth-note steps.',
  'acid.range': 'Sets the available pitch span in octaves.',
  'acid.decay': 'Sets generated Acid note duration, including outgoing MIDI note length. Use Sound Decay for the internal envelope.',
  'chords.length': 'Sets how many chord events are generated in the progression.',
  'chords.quality': 'Chooses the chord voicing family: triad, seventh, ninth, suspended second, or suspended fourth.',
  'chords.duration': 'Sets the duration of each generated chord in sixteenth-note steps.',
  'chords.strum': 'Offsets notes inside each chord for a deterministic strummed attack.',
  'arp.direction': 'Chooses how chord tones are traversed: upward, downward, alternating, or random.',
  'arp.rate': 'Sets the note division used by the arpeggiator.',
  'arp.span': 'Sets how many octaves the arpeggio can cover.',
  'arp.gate': 'Sets each arpeggiated note’s length as a percentage of its step.',
  'arp.followChords': 'When on, the arpeggiator follows the first Chords module in this rack; when off, it uses the project key.',
  'arp.octave': 'Sets the base register for arpeggiated notes.',
  'euclid.separateChannels': 'Together uses the module channel for all rings. Separate sends rings 2 and 3 on the next two MIDI channels.',
  'piano.length': 'Sets the editable piano-roll loop to 16, 32, or 64 steps.',
  'piano.inKey': 'Chromatic allows all semitones. In key snaps added and moved notes to the current project scale.',
  'cc.bars': 'Sets the length of the recorded CC automation loop in bars.',
  'mod.bars': 'Sets the length before all three tempo-synchronised LFOs repeat.',
  'synth.style': 'Chooses the melodic contour used to build the seeded lead phrase.',
  'synth.steps': 'Sets the Synth loop length in sixteenth-note steps.',
  'synth.density': 'Controls how many two-step phrase positions receive notes while retaining the final tonic cadence.',
  'synth.range': 'Bounds how many octaves the generated lead phrase may travel.',
  'synth.octave': 'Sets the base register for the generated lead phrase.',
  'synth.gate': 'Sets generated note length and outgoing MIDI gate. Sound Release changes only the internal voice tail.',
  'synth.repeat': 'Controls how often the phrase repeats its previous scale degree instead of moving along the selected contour.',
  'drone.field': 'Chooses the deterministic harmonic layout, from stable roots and open fifths to clusters, undertones, and wandering scale tones.',
  'drone.bars': 'Sets the Drone cycle to 1, 2, 4, or 8 bars. Every voice remains continuously covered across the full loop.',
  'drone.voices': 'Sets two to four sustained MIDI voices. The first voice is always the continuous tonal anchor.',
  'drone.octave': 'Sets the base register of the harmonic field before voice spread is applied.',
  'drone.spread': 'Distributes upper voices across as much as two additional octaves while keeping the anchor in place.',
  'drone.change': 'Controls how often upper voices move at bar boundaries. This changes generated notes and outgoing MIDI.',
  'drone.tension': 'Introduces neighboring scale degrees into upper-voice changes without leaving the project key.',
  'resonator.style': 'Chooses how notes fall: Rain scatters single notes, Pulse keeps a wandering beat, Chime cascades chord tones, Strum rolls three or four chord tones.',
  'resonator.steps': 'Sets the Resonator loop length in sixteenth-note steps.',
  'resonator.density': 'Controls how many notes, cascades or strums the loop receives. The first step always sounds.',
  'resonator.octave': 'Sets the base register of the generated notes.',
  'resonator.range': 'Bounds how many octaves above the base register notes may reach.',
  'resonator.length': 'Sets generated note length and the outgoing MIDI gate. A bowed note sustains for this long; Sound Damper decides how much the gate end chokes the ring.',
  'resonator.dynamics': 'Widens the spread of note velocities. Velocity also brightens the pluck or strike in the internal voice.',
};

const SOUND_HELP: Readonly<Record<string, ModuleHelpInfo>> = {
  'bass.wave': {
    title: 'Sound waveform',
    body: 'Selects the preallocated sine, square, or saw oscillator without changing the notes generated by the Bass module.',
  },
  'bass.cutoff': {
    title: 'Filter cutoff',
    body: 'Sets the base frequency of the internal resonant low-pass filter. The cutoff gently follows note pitch; velocity and the filter envelope can open it further.',
  },
  'bass.resonance': {
    title: 'Filter resonance',
    body: 'Raises the low-pass filter emphasis around its cutoff frequency. The value is smoothed during playback.',
  },
  'bass.envelope': {
    title: 'Filter envelope',
    body: 'Sets how far and how long each note opens the internal low-pass filter. Higher MIDI velocity also produces a brighter attack.',
  },
  'bass.drive': {
    title: 'Audio drive',
    body: 'Crossfades the internal Bass voice into a real waveshaper, adding harmonics while leaving generated notes and outgoing MIDI velocity unchanged.',
  },
  'bass.glide': {
    title: 'Legato glide',
    body: 'Sets pitch transition time only when a new Bass note begins before the previous gate closes. Separate notes retrigger immediately.',
  },
  'bass.sub': {
    title: 'Sub oscillator',
    body: 'Sets the level of the internal sine oscillator one octave below the main Bass waveform.',
  },
  'acid.wave': {
    title: 'Acid waveform',
    body: 'Selects an antialiased PolyBLEP saw or square source inside the Acid AudioWorklet without changing generated notes.',
  },
  'acid.cutoff': {
    title: 'Acid cutoff',
    body: 'Sets the smoothed base frequency of the four-stage TPT low-pass filter. The filter envelope and accents open it further.',
  },
  'acid.resonance': {
    title: 'Acid resonance',
    body: 'Sets bounded feedback around the TPT filter cutoff, from subdued to strongly resonant.',
  },
  'acid.envAmount': {
    title: 'Acid envelope amount',
    body: 'Sets how many octaves the internal decay envelope opens the filter. Generated notes and MIDI remain unchanged.',
  },
  'acid.decay': {
    title: 'Acid sound decay',
    body: 'Sets the internal amplitude and filter-envelope decay while leaving generated and outgoing MIDI note duration unchanged.',
  },
  'acid.accent': {
    title: 'Acid accent depth',
    body: 'Sets the extra amplitude, filter movement, and envelope persistence applied to generated accent events.',
  },
  'acid.slide': {
    title: 'Acid slide time',
    body: 'Sets continuous portamento time when an outgoing slide event overlaps the following note. Non-slide notes retrigger.',
  },
  'acid.drive': {
    title: 'Acid audio drive',
    body: 'Adds bounded saturation before and after the internal resonant filter. It changes harmonics without changing MIDI velocity.',
  },
  'synth.wave': {
    title: 'Synth waveform',
    body: 'Selects the persistent triangle, saw, or square oscillator without changing the generated melody or outgoing MIDI.',
  },
  'synth.shape': {
    title: 'Oscillator shape',
    body: 'Blends and detunes the secondary oscillator and adds gentle saturation before the filter. Zero keeps a single clean oscillator. Generated notes remain unchanged.',
  },
  'synth.cutoff': {
    title: 'Synth cutoff',
    body: 'Sets the smoothed base frequency of the internal resonant low-pass filter, with gentle note-pitch tracking.',
  },
  'synth.resonance': {
    title: 'Synth resonance',
    body: 'Raises bounded emphasis around the internal filter cutoff without affecting MIDI.',
  },
  'synth.envelope': {
    title: 'Synth filter envelope',
    body: 'Sets how far note velocity opens the internal filter during each attack.',
  },
  'synth.attack': {
    title: 'Synth attack',
    body: 'Sets the internal amplitude fade-in from a quick lead attack to a softer onset.',
  },
  'synth.release': {
    title: 'Synth release',
    body: 'Sets the internal voice tail after the gate closes. Generated and outgoing MIDI note length remain unchanged.',
  },
  'synth.glide': {
    title: 'Synth glide',
    body: 'Sets pitch transition time between contiguous full-gate notes. Notes separated by a rest retrigger normally.',
  },
  'drone.body': {
    title: 'Drone body',
    body: 'Shapes the relationship between each persistent triangle fundamental and its sine partial, from pure to warm, reed-like, or glassy.',
  },
  'drone.tone': {
    title: 'Drone tone',
    body: 'Sets the base low-pass range of the sustained sound. The cutoff follows each voice gently as its pitch changes.',
  },
  'drone.motion': {
    title: 'Drone motion',
    body: 'Sets slow filter and stereo movement plus the glide time between sustained pitches. With Shimmer above zero, it adds subtle movement to the secondary oscillator. Motion affects internal monitoring only.',
  },
  'drone.air': {
    title: 'Drone air',
    body: 'Blends a quiet deterministic, band-limited noise layer through the same envelopes as the sustained voices.',
  },
  'drone.shimmer': {
    title: 'Drone shimmer',
    body: 'Raises the upper sine partial and gentle filter emphasis without adding a private reverb or changing MIDI.',
  },
  'drone.width': {
    title: 'Drone width',
    body: 'Spreads the four bounded voice lanes across stereo and scales their slow panorama movement. Zero remains centered.',
  },
  'drone.attack': {
    title: 'Drone attack',
    body: 'Sets the internal fade-in time from 80 milliseconds to six seconds. Generated MIDI starts at the unchanged pattern boundary.',
  },
  'drone.release': {
    title: 'Drone release',
    body: 'Sets the internal fade after a sustained gate ends. Adjacent lane events cancel that fade and remain continuous.',
  },
  'resonator.material': {
    title: 'Resonator material',
    body: 'Chooses the physical model: a plucked or bowed String, or Bar, Bell and Glass modal bodies with their own inharmonic partials. MIDI is unchanged.',
  },
  'resonator.exciter': {
    title: 'Resonator exciter',
    body: 'Chooses how each note is set in motion: a Pluck, a mallet Strike, or a Bow that keeps exciting the body for the whole note.',
  },
  'resonator.tone': {
    title: 'Resonator tone',
    body: 'Sets the brightness of the excitation and how long the upper harmonics survive. Low values sound soft and woody, high values bright and metallic.',
  },
  'resonator.decay': {
    title: 'Resonator decay',
    body: 'Sets how long the body rings, from a quarter of a second to about twelve seconds.',
  },
  'resonator.damper': {
    title: 'Resonator damper',
    body: 'Sets how much the end of each note chokes the ring. Zero lets every note ring out; 100 stops it within about 80 milliseconds.',
  },
  'resonator.position': {
    title: 'Pluck or strike position',
    body: 'Moves the excitation from near the end of the string or bar towards its middle, which removes the harmonics that have a node there.',
  },
  'resonator.sympathy': {
    title: 'Sympathetic strings',
    body: 'Raises three sympathetic strings that retune themselves to the pitches you play and keep ringing in the music\'s key after the notes stop.',
  },
  'resonator.width': {
    title: 'Resonator width',
    body: 'Spreads the six voices and the sympathetic strings across stereo. Zero is centred.',
  },
  'euclid.tone': {
    title: 'Ring tone',
    body: 'Moves all three tuned-percussion rings from a round harmonic strike toward a brighter metallic attack.',
  },
  'euclid.decay': {
    title: 'Ring decay',
    body: 'Sets the monitored decay of each Euclid ring, with a distinct fixed contour per ring. MIDI note durations remain unchanged.',
  },
  'euclid.spread': {
    title: 'Ring spread',
    body: 'Sets the internal left-to-right separation of the three Euclid rings. It affects monitoring only; the module output Pan remains separate.',
  },
  'chords.tone': {
    title: 'Chord tone',
    body: 'Blends the bounded dual oscillators and sets the base low-pass cutoff. Each filter gently follows its note pitch; velocity opens it further without changing MIDI.',
  },
  'chords.attack': {
    title: 'Chord attack',
    body: 'Sets the fade-in time of each internal chord voice while leaving generated note timing and strum unchanged.',
  },
  'chords.release': {
    title: 'Chord release',
    body: 'Sets how long each internal voice fades after its note gate ends. Outgoing MIDI note length is unchanged.',
  },
  'chords.width': {
    title: 'Chord width',
    body: 'Spreads the available deterministic voice slots across stereo. At zero, all musical material remains centered and mono-compatible.',
  },
  'chords.chorus': {
    title: 'Shared chord chorus',
    body: 'Feeds the available voices into one bounded dual-delay chorus contribution; it does not create a separate effect graph per note.',
  },
  'arp.tone': {
    title: 'Arp tone',
    body: 'Sets the base cutoff of the bounded pluck voice with gentle note-pitch tracking, without changing generated pitches or outgoing MIDI.',
  },
  'arp.brightness': {
    title: 'Arp brightness',
    body: 'Sets the velocity-sensitive filter snap and resonance at each internal pluck attack.',
  },
  'arp.decay': {
    title: 'Arp sound decay',
    body: 'Sets the internal pluck envelope decay. Generator Gate still determines note duration and outgoing MIDI note length.',
  },
  'arp.character': {
    title: 'Arp character',
    body: 'Blends the preallocated triangle and square sources for a softer or more percussive harmonic attack.',
  },
  'piano.tone': {
    title: 'Piano tone',
    body: 'Sets the low-pass range of the eight-voice electric-piano engine. Higher note velocity still opens each voice further.',
  },
  'piano.bell': {
    title: 'Piano bell',
    body: 'Raises the bounded FM strike and the upper partial at the start of each note. The strike fades into a softer body.',
  },
  'piano.decay': {
    title: 'Piano decay',
    body: 'Sets how long the internal struck-key envelope rings before returning fully to silence.',
  },
  'piano.tremolo': {
    title: 'Shared piano tremolo',
    body: 'Sets the depth and speed of one shared amplitude LFO for the available Piano voices; it does not create modulation nodes per note.',
  },
  'output.pan': {
    title: 'Sound panorama',
    body: 'Places this internal voice between the left and right channels. Outgoing MIDI notes are unchanged.',
  },
  'output.delaySend': {
    title: 'Delay send',
    body: 'Sets how much of this internal voice feeds the shared tempo-synchronised delay.',
  },
  'output.reverbSend': {
    title: 'Reverb send',
    body: 'Sets how much of this internal voice feeds the shared reverb.',
  },
};

function generatedParameterHelp(type: ModuleType, key: string): string | undefined {
  if (type === 'euclid') {
    if (/^steps[1-3]$/u.test(key)) return 'Sets the number of steps in this Euclidean ring’s independent cycle.';
    if (/^hits[1-3]$/u.test(key)) return 'Sets how many hits are distributed as evenly as possible around this Euclidean ring.';
    if (/^rotation[1-3]$/u.test(key)) return 'Rotates this Euclidean rhythm around its ring without changing the hit count.';
    if (/^note[1-3]$/u.test(key)) return 'Sets the MIDI note number emitted by this Euclidean ring.';
  }
  if (type === 'cc') {
    if (/^cc[1-4]$/u.test(key)) return 'Sets the MIDI Control Change number for this control.';
    if (/^channel[1-4]$/u.test(key)) return 'Sets the absolute MIDI channel used by this control.';
    if (/^value[1-4]$/u.test(key)) return 'Sets and immediately sends this control’s MIDI value. Changes are captured when movement recording is active.';
  }
  if (type === 'mod') {
    if (/^enabled[1-3]$/u.test(key)) return 'Turns this tempo-synchronised LFO on or off.';
    if (/^cc[1-3]$/u.test(key)) return 'Sets the MIDI Control Change number modulated by this LFO.';
    if (/^channel[1-3]$/u.test(key)) return 'Sets the MIDI channel used by this LFO.';
    if (/^shape[1-3]$/u.test(key)) return 'Chooses the LFO waveform used to produce modulation values.';
    if (/^rate[1-3]$/u.test(key)) return 'Sets the LFO cycle length in tempo-synchronised beats.';
    if (/^depth[1-3]$/u.test(key)) return 'Sets how far the LFO moves away from its center value.';
    if (/^fade[1-3]$/u.test(key)) return 'Gradually raises modulation depth over this many beats after playback begins.';
    if (/^center[1-3]$/u.test(key)) return 'Sets the MIDI value around which bipolar modulation moves, or the top of a unipolar range.';
    if (/^bipolar[1-3]$/u.test(key)) return 'Bipolar moves above and below center. Unipolar moves in one direction from its baseline.';
  }
  return undefined;
}

export function moduleHelpFor(key: string, type: ModuleType, moduleName: string, definition?: ParamDefinition): ModuleHelpInfo {
  if (key === 'module') return { title: moduleName, body: CONTROL_HELP.module!.body };
  if (key.startsWith('sound:')) {
    const soundKey = key.slice('sound:'.length).replace(':', '.');
    return SOUND_HELP[soundKey] ?? {
      title: 'Sound parameter',
      body: 'Changes the internal voice without changing the deterministic pattern or outgoing MIDI events.',
    };
  }
  if (key.startsWith('param:')) {
    const parameterKey = key.slice('param:'.length);
    return {
      title: definition?.label ?? 'Module parameter',
      body: PARAMETER_HELP[`${type}.${parameterKey}`]
        ?? generatedParameterHelp(type, parameterKey)
        ?? 'Changes this generator parameter. The value is saved with the rack and immediately updates the deterministic pattern.',
    };
  }
  return CONTROL_HELP[key] ?? CONTROL_HELP.module!;
}
