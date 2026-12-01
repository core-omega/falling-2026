import * as THREE from 'three';

export class Pivot {
  static DEFAULTS = Object.freeze({
    size: Object.freeze({ x: 0.12, y: 0.2, z: 1.3 }),
    postSize: Object.freeze({ x: 0.08, y: 0.74, z: 0.08 }),
    axis: Object.freeze({ x: 0, y: 1, z: 0 }),
    massRatio: 0.1,
    friction: 0.1,
    restitution: 0.02,
    linearDamping: 0.02,
    angularDamping: 0.02,
    maxFrictionTorque: 0
  });

  constructor({
    anchor,
    pose = { position: anchor, rotation: new THREE.Quaternion() },
    postPose,
    size = Pivot.DEFAULTS.size,
    postSize = Pivot.DEFAULTS.postSize,
    axis = Pivot.DEFAULTS.axis,
    massRatio = Pivot.DEFAULTS.massRatio,
    friction = Pivot.DEFAULTS.friction,
    restitution = Pivot.DEFAULTS.restitution,
    linearDamping = Pivot.DEFAULTS.linearDamping,
    angularDamping = Pivot.DEFAULTS.angularDamping,
    maxFrictionTorque = Pivot.DEFAULTS.maxFrictionTorque
  }) {
    this.anchor = anchor.clone();
    this.pose = { position: pose.position.clone(), rotation: pose.rotation.clone() };
    this.postPose = postPose
      ? { position: postPose.position.clone() }
      : null;
    this.size = { ...size };
    this.postSize = { ...postSize };
    const worldAxis = new THREE.Vector3(axis.x, axis.y, axis.z);
    if (!Number.isFinite(worldAxis.lengthSq()) || worldAxis.lengthSq() === 0) {
      throw new RangeError('Pivot axis must be a finite, non-zero vector.');
    }
    worldAxis.normalize();
    this.worldAxis = { x: worldAxis.x, y: worldAxis.y, z: worldAxis.z };
    this.massRatio = massRatio;
    this.friction = friction;
    this.restitution = restitution;
    this.linearDamping = linearDamping;
    this.angularDamping = angularDamping;
    this.maxFrictionTorque = maxFrictionTorque;
    this.mesh = null;
    this.postMesh = null;
    this.body = null;
  }
}
