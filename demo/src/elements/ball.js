import * as THREE from 'three';

export class Ball {
  static DEFAULTS = Object.freeze({
    radius: 0.105,
    friction: 1,
    restitution: 0.02,
    linearDamping: 0.02,
    angularDamping: 0.02,
    frictionCombineRule: 'max'
  });

  constructor({
    position,
    rotation = new THREE.Quaternion(),
    radius = Ball.DEFAULTS.radius,
    friction = Ball.DEFAULTS.friction,
    restitution = Ball.DEFAULTS.restitution,
    linearDamping = Ball.DEFAULTS.linearDamping,
    angularDamping = Ball.DEFAULTS.angularDamping,
    frictionCombineRule = Ball.DEFAULTS.frictionCombineRule
  }) {
    this.pose = { position: position.clone(), rotation: rotation.clone() };
    this.radius = radius;
    this.friction = friction;
    this.restitution = restitution;
    this.linearDamping = linearDamping;
    this.angularDamping = angularDamping;
    this.frictionCombineRule = frictionCombineRule;
    this.mesh = null;
    this.body = null;
  }
}
