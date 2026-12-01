import * as THREE from 'three';
import { Domino } from '../elements/domino.js';

export class CircleDemo {
  static ID = 'circle';
  static DESCRIPTION = '500 dominoes / two parallel circles';
  static COUNT = 500;
  static RING_COUNT = 2;
  static SPACING = 0.19;
  static GROUND = Object.freeze({
    width: 23,
    depth: 19.2,
    thickness: 0.36,
    centerX: 0,
    friction: 0.8
  });
  static CAMERA = Object.freeze({
    position: Object.freeze({ x: 0, y: 14, z: 30 }),
    target: Object.freeze({ x: 0, y: 0.45, z: 0 })
  });

  create() {
    const dominoesPerRing = CircleDemo.COUNT / CircleDemo.RING_COUNT;
    const innerRadius = CircleDemo.SPACING
      / (2 * Math.sin(Math.PI / dominoesPerRing));
    const ringRadii = [
      innerRadius,
      innerRadius + Domino.DEFAULTS.size.z + 0.08
    ];
    const dominoes = [];
    const starters = [];

    for (let ringIndex = 0; ringIndex < CircleDemo.RING_COUNT; ringIndex += 1) {
      for (let indexInRing = 0; indexInRing < dominoesPerRing; indexInRing += 1) {
        const angle = 2 * Math.PI * indexInRing / dominoesPerRing;
        const domino = new Domino({
          position: new THREE.Vector3(
            ringRadii[ringIndex] * Math.cos(angle),
            Domino.DEFAULTS.size.y / 2,
            ringRadii[ringIndex] * Math.sin(angle)
          ),
          rotation: new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            -angle - Math.PI / 2
          )
        });
        dominoes.push(domino);
        if (indexInRing === 0) starters.push(domino);
      }
    }

    return {
      dominoes,
      surfaces: [],
      pivots: [],
      balls: [],
      starters,
      ground: CircleDemo.GROUND,
      camera: CircleDemo.CAMERA
    };
  }
}
