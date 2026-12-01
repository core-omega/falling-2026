import menuEntryUrl from '../../audio/sound/MenuEntry.wav?url';
import victoryUrl from '../../audio/sound/Victory.wav?url';
import defeatUrl from '../../audio/sound/Defeat.wav?url';
import shootUrl from '../../audio/sound/Shoot.wav?url';
import bonkUrl from '../../audio/sound/Bonk.wav?url';
import scoreUrl from '../../audio/sound/Score.wav?url';
import chargingUrl from '../../audio/sound/Charging.wav?url';
import cannonUrl from '../../audio/sound/Cannon.wav?url';
import impactUrl from '../../audio/sound/Impact.wav?url';
import collapseUrl from '../../audio/sound/Collapse.wav?url';
import battleMusicUrl from '../../audio/music/Falling.Battle.ogg?url';
import mapMusicUrl from '../../audio/music/Falling.Map.wav?url';
import { createLoopSource, prepareMusicLoop } from './music-loop.js';

const MUSIC_FADE_IN_SECONDS = 5;
const MUSIC_FADE_OUT_SECONDS = 1.2;
// The battle export includes a quiet outro. Loop between matching bars before it.
const BATTLE_BAR_SECONDS = 24 / 13;
const MUSIC_TRACKS = {
  map: { level: 0.38, loop: { start: 5.76, overlap: 1.92 } },
  battle: { level: 0.26, loop: { start: BATTLE_BAR_SECONDS * 4,
    end: BATTLE_BAR_SECONDS * 23, overlap: BATTLE_BAR_SECONDS, equalPower: true } }
};

const SOUND_URLS = {
  menuEntry: menuEntryUrl,
  victory: victoryUrl,
  defeat: defeatUrl,
  shoot: shootUrl,
  bonk: bonkUrl,
  score: scoreUrl,
  charging: chargingUrl,
  cannon: cannonUrl,
  impact: impactUrl,
  collapse: collapseUrl,
  map: mapMusicUrl,
  battle: battleMusicUrl
};

export class GameAudio {
  constructor(uiRoot) {
    this.uiRoot = uiRoot;
    this.context = null;
    this.sounds = Object.fromEntries(Object.entries(SOUND_URLS).map(([cue, url]) => [cue, { url }]));
    this.handleClick = this.handleClick.bind(this);
    this.uiRoot.addEventListener('click', this.handleClick, true);
  }

  handleClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest('button, input[type="button"], input[type="submit"], [role="menuitem"]');
    if (!control || !this.uiRoot.contains(control) || control.disabled || control.getAttribute('aria-disabled') === 'true') return;
    const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContextClass) return;

    try {
      this.context ??= new AudioContextClass();
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
      this.play('menuEntry');
      for (const cue of Object.keys(this.sounds)) this.load(cue, this.context);
      this.startRequestedMusic();
    } catch (error) {
      console.warn('Game audio is unavailable.', error);
    }
  }

  load(cue, context) {
    const sound = this.sounds[cue];
    sound.loading ??= fetch(sound.url)
      .then((response) => {
        if (!response.ok) throw new Error(`Unable to load ${cue} sound (${response.status}).`);
        return response.arrayBuffer();
      })
      .then((data) => context === this.context ? context.decodeAudioData(data) : null)
      .then((buffer) => {
        const track = MUSIC_TRACKS[cue];
        if (buffer && track) sound.loop = prepareMusicLoop(buffer, track.loop);
        sound.buffer = buffer;
        return buffer;
      })
      .catch((error) => {
        sound.loading = null;
        console.warn(`Unable to load ${cue} sound.`, error);
        return null;
      });
    return sound.loading;
  }

  play(cue) {
    const context = this.context;
    if (!context) return;
    const start = (buffer) => {
      if (!buffer || context !== this.context) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.start();
    };

    const { buffer } = this.sounds[cue];
    if (buffer) start(buffer);
    else this.load(cue, context).then(start);
  }

  playMusic(cue, after) {
    if (this.musicRequest?.cue === cue) return;
    const request = { cue, ready: !after };
    this.musicRequest = request;
    if (after) {
      after.then(() => {
        if (this.musicRequest !== request) return;
        request.ready = true;
        this.startRequestedMusic();
      });
    } else this.startRequestedMusic();
  }

  startRequestedMusic() {
    const context = this.context;
    const request = this.musicRequest;
    if (!context || !request?.ready || this.music?.cue === request.cue) return;
    const { cue } = request;
    const sound = this.sounds[cue];
    const start = (buffer) => {
      if (!buffer || this.musicRequest !== request || this.context !== context || this.music?.cue === cue) return;
      const now = context.currentTime;
      this.fadeMusic(now);
      const source = createLoopSource(context, buffer, sound.loop);
      const gain = context.createGain();
      const { level } = MUSIC_TRACKS[cue];
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(level, now + MUSIC_FADE_IN_SECONDS);
      source.connect(gain);
      gain.connect(context.destination);
      source.start(now);
      this.music = { cue, source, gain: gain.gain, level, startedAt: now };
    };
    if (sound.buffer) start(sound.buffer);
    else this.load(cue, context).then(start);
  }

  fadeMusic(now) {
    if (!this.music) return;
    const { source, gain, level, startedAt } = this.music;
    const progress = Math.min(1, (now - startedAt) / MUSIC_FADE_IN_SECONDS);
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(level * progress, now);
    gain.linearRampToValueAtTime(0, now + MUSIC_FADE_OUT_SECONDS);
    source.stop(now + MUSIC_FADE_OUT_SECONDS);
    this.music = null;
  }

  stopMusic() {
    this.musicRequest = null;
    if (this.context) this.fadeMusic(this.context.currentTime);
  }

  setCannonCharge(progress) {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    if (progress === null) {
      if (this.charging) {
        this.charging.gain.setTargetAtTime(0, now, 0.01);
        this.charging.source.stop(now + 0.06);
        this.charging = null;
      }
      return;
    }

    const { buffer } = this.sounds.charging;
    if (!buffer) return;
    if (!this.charging) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(context.destination);
      source.start(now);
      this.charging = { source, gain: gain.gain, level: 0 };
    }

    const level = Math.round(10 + 80 * (0.2 * progress + 0.8 * progress ** 3)) / 100;
    if (level !== this.charging.level) {
      this.charging.gain.setTargetAtTime(level, now, 0.06);
      this.charging.level = level;
    }
  }

  dispose() {
    this.uiRoot.removeEventListener('click', this.handleClick, true);
    if (this.context && this.context.state !== 'closed') this.context.close();
    this.context = null;
    this.charging = null;
    this.music = null;
    this.musicRequest = null;
  }
}
