import introMusicUrl from '../../audio/music/Falling.Intro.ogg?url';
import distortionUrl from '../../audio/sound/Distortion.wav?url';
import impactBellUrl from '../../audio/sound/Falling.Bell.wav?url';
import initializationUrl from '../../audio/sound/Initialization.wav?url';
import { createLoopSource, prepareMusicLoop } from './music-loop.js';

const MUSIC_GAIN = 0.42;
const FADE_IN_SECONDS = 2;
const FADE_OUT_SECONDS = 0.65;
const IMPACT_CUT_SECONDS = 0.025;
const INTRO_LOOP = { start: 19.2, end: 59.52, overlap: 1.92 };
const DISTORTION_LOOP = { start: 0.8, overlap: 0.8, equalPower: true };
const FILTER_TRANSITION_SECONDS = 0.12;
const DESTROY_OVERLAY_GAIN = 0.50;
const ROLE_FILTERS = {
  creator: { bassGain: -6, midFrequency: 680, midGain: -3, trebleGain: 6, distortionMix: 0, overlayGain: 0 },
  destroyer: { bassGain: -8, midFrequency: 1450, midGain: 6, trebleGain: -2, distortionMix: 0.25, overlayGain: DESTROY_OVERLAY_GAIN }
};
const DEFAULT_FILTER = { bassGain: 0, midFrequency: 680, midGain: 0, trebleGain: 0, distortionMix: 0, overlayGain: 0 };
const DISTORTION_DRIVE = 5;
const DISTORTION_CURVE = Float32Array.from({ length: 1025 }, (_, index) => {
  const sample = index / 512 - 1;
  return Math.tanh(sample * DISTORTION_DRIVE) / DISTORTION_DRIVE;
});

function fetchAudio(url, name) {
  return fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`Unable to load ${name} (${response.status}).`);
      return response.arrayBuffer();
    })
    .catch((error) => {
      console.warn(`Unable to load ${name}.`, error);
      return null;
    });
}

export class IntroMusic {
  constructor() {
    this.impactCue = { url: impactBellUrl, name: 'arena impact bell' };
    this.initializationCue = { url: initializationUrl, name: 'system initialization cue' };
  }

  preload() {
    this.trackData ??= fetchAudio(introMusicUrl, 'intro music');
    this.overlayData ??= fetchAudio(distortionUrl, 'Destroy music overlay');
    for (const cue of [this.impactCue, this.initializationCue]) {
      cue.data ??= fetchAudio(cue.url, cue.name);
    }
  }

  async decode(dataPromise, context, name) {
    const data = await dataPromise;
    if (!data || context !== this.context) return null;
    try {
      return await context.decodeAudioData(data);
    } catch (error) {
      console.warn(`Unable to decode ${name}.`, error);
      return null;
    }
  }

  async start() {
    const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContextClass || this.context || this.finished) return;

    try {
      const context = new AudioContextClass();
      this.context = context;
      const resumed = context.resume();
      this.preload();
      for (const cue of [this.impactCue, this.initializationCue]) {
        cue.loading = this.decode(cue.data, context, cue.name).then((buffer) => {
          if (context === this.context) cue.buffer = buffer;
          return buffer;
        });
        cue.data = null;
      }
      const overlayLoading = this.decode(this.overlayData, context, 'Destroy music overlay');
      this.overlayData = null;
      const [buffer] = await Promise.all([
        this.decode(this.trackData, context, 'intro music'),
        resumed
      ]);
      this.trackData = null;
      if (!buffer || this.finished) return;

      // The two pickups share a backing phrase. Complementary gains keep the
      // matching notes from getting louder where the crossfade overlaps.
      this.source = createLoopSource(context, buffer, prepareMusicLoop(buffer, INTRO_LOOP));

      this.bass = context.createBiquadFilter();
      this.bass.type = 'lowshelf';
      this.bass.frequency.value = 380;
      this.mids = context.createBiquadFilter();
      this.mids.type = 'peaking';
      this.mids.Q.value = 0.8;
      this.treble = context.createBiquadFilter();
      this.treble.type = 'highshelf';
      this.treble.frequency.value = 2100;
      const distortion = context.createWaveShaper();
      distortion.curve = DISTORTION_CURVE;
      distortion.oversample = '2x';
      this.dry = context.createGain();
      this.wet = context.createGain();
      this.overlayGain = context.createGain();
      this.gain = context.createGain();

      const filter = ROLE_FILTERS[this.role] ?? DEFAULT_FILTER;
      this.bass.gain.value = filter.bassGain;
      this.mids.frequency.value = filter.midFrequency;
      this.mids.gain.value = filter.midGain;
      this.treble.gain.value = filter.trebleGain;
      this.dry.gain.value = 1 - filter.distortionMix;
      this.wet.gain.value = filter.distortionMix;
      this.overlayGain.gain.value = filter.overlayGain;
      this.source.connect(this.bass);
      this.bass.connect(this.mids);
      this.mids.connect(this.treble);
      this.treble.connect(this.dry);
      this.treble.connect(distortion);
      distortion.connect(this.wet);
      this.dry.connect(this.gain);
      this.wet.connect(this.gain);
      this.overlayGain.connect(this.gain);
      this.gain.connect(context.destination);

      const now = context.currentTime;
      this.gain.gain.setValueAtTime(0, now);
      this.gain.gain.setTargetAtTime(MUSIC_GAIN, now, FADE_IN_SECONDS / 5);
      this.source.start(now);

      const overlayBuffer = await overlayLoading;
      if (overlayBuffer && !this.finished) {
        this.overlaySource = createLoopSource(context, overlayBuffer, prepareMusicLoop(overlayBuffer, DISTORTION_LOOP));
        this.overlaySource.connect(this.overlayGain);
        this.overlaySource.start();
      }
    } catch (error) {
      if (!this.finished) console.warn('Intro music is unavailable.', error);
      this.dispose();
    }
  }

  selectRole(role) {
    if (this.finished || this.role === role) return;
    this.role = role;
    if (!this.source) return;

    const { bassGain, midFrequency, midGain, trebleGain, distortionMix, overlayGain } = ROLE_FILTERS[role];
    const now = this.context.currentTime;
    this.bass.gain.setTargetAtTime(bassGain, now, FILTER_TRANSITION_SECONDS);
    this.mids.frequency.setTargetAtTime(midFrequency, now, FILTER_TRANSITION_SECONDS);
    this.mids.gain.setTargetAtTime(midGain, now, FILTER_TRANSITION_SECONDS);
    this.treble.gain.setTargetAtTime(trebleGain, now, FILTER_TRANSITION_SECONDS);
    this.dry.gain.setTargetAtTime(1 - distortionMix, now, FILTER_TRANSITION_SECONDS);
    this.wet.gain.setTargetAtTime(distortionMix, now, FILTER_TRANSITION_SECONDS);
    this.overlayGain.gain.setTargetAtTime(overlayGain, now, FILTER_TRANSITION_SECONDS);
  }

  fadeOut() {
    return this.finish(FADE_OUT_SECONDS);
  }

  playImpact() {
    this.impactEnd ??= this.finish(IMPACT_CUT_SECONDS, true);
    return this.impactEnd;
  }

  playCue(cue, context, when) {
    const play = (buffer) => {
      if (!buffer || context !== this.context) return;
      return new Promise((resolve) => {
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = resolve;
        source.start(when);
      });
    };
    // Schedule predecoded cues immediately, before the reveal is rendered.
    return cue.buffer ? play(cue.buffer) : cue.loading?.then(play);
  }

  async playInitialization() {
    const context = this.context;
    if (!context || this.initializationPlayed) return;
    this.initializationPlayed = true;
    try {
      const cueEnded = this.playCue(this.initializationCue, context, context.currentTime);
      await Promise.all([this.impactEnd, cueEnded]);
    } catch (error) {
      console.warn('Unable to play the system initialization cue.', error);
    } finally {
      this.dispose();
    }
  }

  async finish(fadeSeconds, withBell = false) {
    if (this.finished) return;
    this.finished = true;
    const context = this.context;
    if (!context) {
      this.dispose();
      return;
    }

    try {
      const now = context.currentTime;
      const musicEnded = this.source && new Promise((resolve) => {
        this.source.onended = resolve;
        this.gain.gain.setTargetAtTime(0, now, fadeSeconds / 6);
        this.source.stop(now + fadeSeconds);
        this.overlaySource?.stop(now + fadeSeconds);
      });
      const bellEnded = withBell ? this.playCue(this.impactCue, context, now) : null;
      await Promise.all([musicEnded, bellEnded]);
    } catch (error) {
      console.warn('Unable to finish intro audio.', error);
    } finally {
      if (!withBell) this.dispose();
    }
  }

  dispose() {
    this.finished = true;
    this.trackData = null;
    this.overlayData = null;
    for (const cue of [this.impactCue, this.initializationCue]) {
      cue.data = null;
      cue.buffer = null;
      cue.loading = null;
    }
    if (this.source) this.source.onended = null;
    this.source = null;
    this.bass = null;
    this.mids = null;
    this.treble = null;
    this.dry = null;
    this.wet = null;
    this.overlaySource = null;
    this.overlayGain = null;
    this.gain = null;
    if (this.context && this.context.state !== 'closed') this.context.close();
    this.context = null;
  }
}
