import * as THREE from 'three';

export class Domino {
  static COLORS = Object.freeze({
    YELLOW: 'yellow',
    RED: 'red',
    CLEAR: 'clear'
  });

  static DEFAULTS = Object.freeze({
    size: Object.freeze({ x: 0.11, y: 0.74, z: 0.3 }),
    color: Domino.COLORS.YELLOW,
    chainId: null,
    chainIndex: null,
    friction: 0.72,
    restitution: 0.02,
    linearDamping: 0.02,
    angularDamping: 0.02,
    toppleAngleRadians: 25 * Math.PI / 180
  });

  constructor({
    position,
    rotation = new THREE.Quaternion(),
    size = Domino.DEFAULTS.size,
    color = Domino.DEFAULTS.color,
    chainId = Domino.DEFAULTS.chainId,
    chainIndex = Domino.DEFAULTS.chainIndex,
    friction = Domino.DEFAULTS.friction,
    restitution = Domino.DEFAULTS.restitution,
    linearDamping = Domino.DEFAULTS.linearDamping,
    angularDamping = Domino.DEFAULTS.angularDamping,
    toppleAngleRadians = Domino.DEFAULTS.toppleAngleRadians
  }) {
    if (!Object.values(Domino.COLORS).includes(color)) {
      throw new RangeError(`Unsupported domino color: ${color}`);
    }
    if (chainId !== null && (!Number.isInteger(chainIndex) || chainIndex < 0)) {
      throw new RangeError('A domino chain index must be a non-negative integer.');
    }

    this.pose = { position: position.clone(), rotation: rotation.clone() };
    this.size = { ...size };
    this.color = color;
    this.chainId = chainId;
    this.chainIndex = chainIndex;
    this.friction = friction;
    this.restitution = restitution;
    this.linearDamping = linearDamping;
    this.angularDamping = angularDamping;
    this.toppleAngleRadians = toppleAngleRadians;
    this.mesh = null;
    this.body = null;
    this.fallen = false;
  }
}
