import * as THREE from 'three';
import { Domino } from '../elements/domino.js';

export class LineDemo {
  static ID = 'line';
  static DESCRIPTION = '100 dominoes / one straight line';
  static COUNT = 100;
  static SPACING = 0.19;
  static GROUND = Object.freeze({
    width: 23,
    depth: 4.8,
    thickness: 0.36,
    centerX: 0,
    friction: 0.8
  });
  static CAMERA = Object.freeze({
    position: Object.freeze({ x: 0, y: 9.5, z: 25 }),
    target: Object.freeze({ x: 0, y: 0.45, z: 0 })
  });

  create() {
    const dominoes = Array.from({ length: LineDemo.COUNT }, (_, index) => new Domino({
      position: new THREE.Vector3(
        (index - (LineDemo.COUNT - 1) / 2) * LineDemo.SPACING,
        Domino.DEFAULTS.size.y / 2,
        0
      )
    }));

    return {
      dominoes,
      surfaces: [],
      pivots: [],
      balls: [],
      starters: [dominoes[0]],
      ground: LineDemo.GROUND,
      camera: LineDemo.CAMERA
    };
  }
}
