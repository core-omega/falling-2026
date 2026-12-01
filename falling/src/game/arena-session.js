import { Group } from 'three';
import { ArenaAvatars } from '../environment/arena-avatars.js';
import { CannonPlatforms } from '../environment/cannon-platforms.js';
import { EnergyEconomy } from './energy.js';
import { StrategicTrack } from './strategic-track.js';

export class ArenaSession {
  constructor({ role, year, settings, planets = [] }) {
    this.economy = new EnergyEconomy(planets, role, settings);
    this.strategicTrack = new StrategicTrack(year, settings);
  }

  mount(scene, center, surfaceTop, settings) {
    this.root = new Group();
    scene.add(this.root);
    this.avatars = new ArenaAvatars(this.root, center, surfaceTop, settings);
    this.cannons = new CannonPlatforms(this.root, center, surfaceTop, settings.cannonSeconds);
  }

  dispose() {
    this.avatars?.dispose();
    this.cannons?.dispose();
    this.root?.removeFromParent();
  }
}
