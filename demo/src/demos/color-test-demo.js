import * as THREE from 'three';
import { Domino } from '../elements/domino.js';

export class ColorTestDemo {
  static ID = 'color-test';
  static DESCRIPTION = '300 dominoes / yellow melody, red bass, clear silent';
  static COUNT_PER_LINE = 150;
  static SPACING = 0.19;
  static ROW_OFFSET = 1.15;
  static GROUND = Object.freeze({
    width: 32,
    depth: 7,
    thickness: 0.36,
    centerX: 0,
    friction: 0.8
  });
  static CAMERA = Object.freeze({
    position: Object.freeze({ x: 0, y: 15, z: 36 }),
    target: Object.freeze({ x: 0, y: 0.45, z: 0 })
  });

  create() {
    const makeRow = (chainId, z, colorAt) => Array.from(
      { length: ColorTestDemo.COUNT_PER_LINE },
      (_, index) => new Domino({
        position: new THREE.Vector3(
          (index - (ColorTestDemo.COUNT_PER_LINE - 1) / 2) * ColorTestDemo.SPACING,
          Domino.DEFAULTS.size.y / 2,
          z
        ),
        chainId,
        chainIndex: index,
        color: colorAt(index)
      })
    );
    const yellowDominoes = makeRow(
      'yellow',
      -ColorTestDemo.ROW_OFFSET,
      () => Domino.COLORS.YELLOW
    );
    const alternatingDominoes = makeRow(
      'red-clear',
      ColorTestDemo.ROW_OFFSET,
      (index) => index % 2 === 0 ? Domino.COLORS.RED : Domino.COLORS.CLEAR
    );

    return {
      dominoes: [...yellowDominoes, ...alternatingDominoes],
      surfaces: [],
      pivots: [],
      balls: [],
      starters: [yellowDominoes[0], alternatingDominoes[0]],
      ground: ColorTestDemo.GROUND,
      camera: ColorTestDemo.CAMERA
    };
  }
}
