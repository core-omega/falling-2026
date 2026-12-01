import * as THREE from 'three';
import { Domino } from '../elements/domino.js';
import { Pivot } from '../elements/pivot.js';

export class SwitchbackDemo {
  static ID = 'switchback';
  static DESCRIPTION = '200 dominoes / 180° return via spinning sign';
  static DOMINO_COUNT = 200;
  static ROW_COUNT = 2;
  static SPACING = 0.19;
  static ROW_OFFSET = 0.42;
  static PIVOT_POSITION = Object.freeze({ x: 9.65, y: 0.43, z: 0 });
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
    const dominoesPerRow = SwitchbackDemo.DOMINO_COUNT / SwitchbackDemo.ROW_COUNT;
    const dominoes = [];
    for (let rowIndex = 0; rowIndex < SwitchbackDemo.ROW_COUNT; rowIndex += 1) {
      const direction = rowIndex === 0 ? 1 : -1;
      const rotation = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        rowIndex * Math.PI
      );
      for (let indexInRing = 0; indexInRing < dominoesPerRow; indexInRing += 1) {
        const x = direction === 1
          ? (indexInRing - (dominoesPerRow - 1) / 2) * SwitchbackDemo.SPACING
          : ((dominoesPerRow - 1) / 2 - indexInRing) * SwitchbackDemo.SPACING;
        dominoes.push(new Domino({
          position: new THREE.Vector3(
            x,
            Domino.DEFAULTS.size.y / 2,
            rowIndex === 0 ? -SwitchbackDemo.ROW_OFFSET : SwitchbackDemo.ROW_OFFSET
          ),
          rotation
        }));
      }
    }

    const anchor = new THREE.Vector3(
      SwitchbackDemo.PIVOT_POSITION.x,
      SwitchbackDemo.PIVOT_POSITION.y,
      SwitchbackDemo.PIVOT_POSITION.z
    );
    const pivot = new Pivot({
      anchor,
      postPose: {
        position: new THREE.Vector3(
          anchor.x,
          Pivot.DEFAULTS.postSize.y / 2,
          anchor.z
        )
      }
    });

    return {
      dominoes,
      surfaces: [],
      pivots: [pivot],
      balls: [],
      starters: [dominoes[0]],
      ground: SwitchbackDemo.GROUND,
      camera: SwitchbackDemo.CAMERA
    };
  }
}
