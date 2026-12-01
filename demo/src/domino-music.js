import { Domino } from './elements/domino.js';

export class DominoMusic {
  static BPM = 112;
  static STEP_COUNT = 16;
  static SCHEDULE_INTERVAL = 25;
  static SCHEDULE_AHEAD = 0.12;
  static BASE_VOLUME = 0.06;
  static MAX_IMPACT_VOLUME = 0.72;
  static VOLUME_PER_IMPACT = 0.4;
  static IMPACTS_PER_FRAME_LIMIT = 8;
  static MELODY_NOTES_PER_FRAME_LIMIT = 4;
  static MELODY_NOTE_STAGGER = 0.025;
  static MELODY_NOTE_DURATION = 0.14;
  static VOLUME_DECAY_SECONDS = 0.35;
  static IMPACT_RATTLE_SECONDS = 0.22;
  static IMPACT_RATTLE_SHAPE = Object.freeze([
    0.18, 0.78, 0.14, 0.62, 0.22, 0.46, 0.18, 0.54, 0.32, 0.72, 0.55, 0.9
  ]);

  static LEAD_PATTERN = Object.freeze([
    0, 2, 3, 2, 4, 3, 2, 1, 0, 2, 4, 5, 4, 2, 1, 3
  ]);
  static LEAD_SCALE = Object.freeze([60, 63, 65, 67, 70, 72]);
  static BASS_PATTERN = Object.freeze([48, 43, 46, 41]);

  constructor() {
    this.context = null;
    this.masterGain = null;
    this.baselineGain = null;
    this.melodyFilter = null;
    this.melodyBus = null;
    this.bassFilter = null;
    this.bassBus = null;
    this.noiseBuffer = null;
    this.isPlaying = false;
    this.scheduler = 0;
    this.nextStepTime = 0;
    this.stepIndex = 0;
    this.melodyStep = 0;
    this.impactVolume = 0;
    this.lastImpactTime = 0;
    this.impactCurve = new Float32Array(DominoMusic.IMPACT_RATTLE_SHAPE.length + 2);
    this.stepDuration = 60 / DominoMusic.BPM / 4;
  }

  initializeAudio() {
    if (this.context) return;
    if (!window.AudioContext) {
      throw new Error('Web Audio is not supported by this browser.');
    }

    this.context = new window.AudioContext();
    this.masterGain = this.context.createGain();
    this.masterGain.gain.value = 0.7;
    this.masterGain.connect(this.context.destination);

    this.baselineGain = this.context.createGain();
    this.baselineGain.gain.value = DominoMusic.BASE_VOLUME;
    this.baselineGain.connect(this.masterGain);

    this.melodyFilter = this.context.createBiquadFilter();
    this.melodyFilter.type = 'lowpass';
    this.melodyFilter.frequency.value = 4200;
    this.melodyBus = this.context.createGain();
    this.melodyBus.gain.value = 0.32;
    this.melodyFilter.connect(this.melodyBus);
    this.melodyBus.connect(this.masterGain);

    this.bassFilter = this.context.createBiquadFilter();
    this.bassFilter.type = 'lowpass';
    this.bassFilter.frequency.value = 650;
    this.bassBus = this.context.createGain();
    this.bassBus.gain.value = 0.8;
    this.bassFilter.connect(this.bassBus);
    this.bassBus.connect(this.baselineGain);

    const sampleCount = Math.ceil(this.context.sampleRate * 0.08);
    this.noiseBuffer = this.context.createBuffer(
      1,
      sampleCount,
      this.context.sampleRate
    );
    const samples = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.random() * 2 - 1;
    }
  }

  start() {
    this.initializeAudio();
    if (this.isPlaying) return;

    if (this.context.state === 'suspended') {
      this.context.resume().catch((error) => {
        console.error('Unable to resume Web Audio.', error);
      });
    }

    this.isPlaying = true;
    this.stepIndex = 0;
    this.melodyStep = 0;
    this.nextStepTime = this.context.currentTime + 0.05;
    this.impactVolume = 0;
    this.lastImpactTime = this.context.currentTime;
    const now = this.context.currentTime;
    this.masterGain.gain.cancelAndHoldAtTime(now);
    this.masterGain.gain.setValueAtTime(0.7, now);
    this.baselineGain.gain.cancelAndHoldAtTime(now);
    this.baselineGain.gain.setValueAtTime(DominoMusic.BASE_VOLUME, now);
    this.scheduler = window.setInterval(
      () => this.scheduleAhead(),
      DominoMusic.SCHEDULE_INTERVAL
    );
    this.scheduleAhead();
  }

  stop() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    window.clearInterval(this.scheduler);
    this.scheduler = 0;

    const now = this.context.currentTime;
    this.masterGain.gain.cancelAndHoldAtTime(now);
    this.masterGain.gain.setTargetAtTime(0.0001, now, 0.04);
  }

  registerStrikes(dominoes) {
    if (!this.isPlaying || !this.context || this.context.state !== 'running') return;

    let redCount = 0;
    let yellowCount = 0;
    for (const domino of dominoes) {
      if (domino.color === Domino.COLORS.RED) redCount += 1;
      if (domino.color === Domino.COLORS.YELLOW) yellowCount += 1;
    }
    if (redCount > 0) this.increaseBassVolume(redCount);
    this.playMelodyNotes(yellowCount);
  }

  increaseBassVolume(count) {
    const now = this.context.currentTime;
    const elapsed = Math.max(0, now - this.lastImpactTime);
    this.impactVolume *= Math.exp(-elapsed / DominoMusic.VOLUME_DECAY_SECONDS);
    this.impactVolume = Math.min(
      DominoMusic.MAX_IMPACT_VOLUME,
      this.impactVolume
        + Math.min(count, DominoMusic.IMPACTS_PER_FRAME_LIMIT)
          * DominoMusic.VOLUME_PER_IMPACT
    );
    this.lastImpactTime = now;

    const curve = this.impactCurve;
    const lastIndex = curve.length - 1;
    curve[0] = DominoMusic.BASE_VOLUME + this.impactVolume;
    for (let i = 1; i < lastIndex; i += 1) {
      const progress = i / lastIndex;
      const elapsed = progress * DominoMusic.IMPACT_RATTLE_SECONDS;
      const pulse = DominoMusic.IMPACT_RATTLE_SHAPE[i - 1]
        * (0.85 + Math.random() * 0.3);
      curve[i] = DominoMusic.BASE_VOLUME
        + this.impactVolume
          * Math.exp(-elapsed / DominoMusic.VOLUME_DECAY_SECONDS)
          * Math.min(1, pulse);
    }
    curve[lastIndex] = DominoMusic.BASE_VOLUME
      + this.impactVolume
        * Math.exp(-DominoMusic.IMPACT_RATTLE_SECONDS / DominoMusic.VOLUME_DECAY_SECONDS);

    const gain = this.baselineGain.gain;
    gain.cancelAndHoldAtTime(now);
    gain.setValueAtTime(curve[0], now);
    for (let i = 1; i < curve.length; i += 1) {
      const progress = i / lastIndex;
      gain.linearRampToValueAtTime(
        curve[i],
        now + progress * DominoMusic.IMPACT_RATTLE_SECONDS
      );
    }
    gain.setTargetAtTime(
      DominoMusic.BASE_VOLUME,
      now + DominoMusic.IMPACT_RATTLE_SECONDS + 0.001,
      DominoMusic.VOLUME_DECAY_SECONDS
    );

  }

  playMelodyNotes(count) {
    const now = this.context.currentTime;
    const melodyNoteCount = Math.min(count, DominoMusic.MELODY_NOTES_PER_FRAME_LIMIT);
    for (let i = 0; i < melodyNoteCount; i += 1) {
      const scaleIndex = DominoMusic.LEAD_PATTERN[this.melodyStep];
      const note = DominoMusic.LEAD_SCALE[scaleIndex];
      const noteTime = now + i * DominoMusic.MELODY_NOTE_STAGGER;
      this.scheduleTone(
        'square',
        this.midiToFrequency(note),
        noteTime,
        DominoMusic.MELODY_NOTE_DURATION,
        this.melodyFilter,
        0.8
      );
      this.melodyStep = (this.melodyStep + 1) % DominoMusic.LEAD_PATTERN.length;
    }
  }

  scheduleAhead() {
    if (!this.isPlaying || this.context.state !== 'running') return;

    const scheduleUntil = this.context.currentTime + DominoMusic.SCHEDULE_AHEAD;
    while (this.nextStepTime < scheduleUntil) {
      this.scheduleStep(this.stepIndex, this.nextStepTime);
      this.stepIndex = (this.stepIndex + 1) % DominoMusic.STEP_COUNT;
      this.nextStepTime += this.stepDuration;
    }
  }

  scheduleStep(step, time) {
    if (step % 4 === 0) {
      const bassMidi = DominoMusic.BASS_PATTERN[step / 4];
      this.scheduleTone(
        'sawtooth',
        this.midiToFrequency(bassMidi),
        time,
        this.stepDuration * 4,
        this.bassFilter,
        0.7
      );
      this.scheduleNoise(time);
    }
  }

  scheduleTone(type, frequency, time, duration, destination, peakGain) {
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(peakGain, time + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.001, time + duration);
    oscillator.connect(envelope);
    envelope.connect(destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(time);
    oscillator.stop(time + duration + 0.005);
  }

  scheduleNoise(time) {
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const envelope = this.context.createGain();
    source.buffer = this.noiseBuffer;
    filter.type = 'highpass';
    filter.frequency.value = 4200;
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(0.16, time + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.baselineGain);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    };
    source.start(time);
    source.stop(time + 0.05);
  }

  midiToFrequency(note) {
    return 440 * 2 ** ((note - 69) / 12);
  }
}
