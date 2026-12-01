import * as THREE from 'three';

export class PhysicsPoseInterpolator {
  constructor(world, bodies) {
    this.samples = bodies.map((body) => {
      const transform = world.getTransform(body.body);
      const position = new THREE.Vector3(
        transform.position.x,
        transform.position.y,
        transform.position.z
      );
      const rotation = new THREE.Quaternion(
        transform.rotation.x,
        transform.rotation.y,
        transform.rotation.z,
        transform.rotation.w
      );
      return {
        body,
        previousPosition: position.clone(),
        currentPosition: position,
        previousRotation: rotation.clone(),
        currentRotation: rotation
      };
    });
  }

  beginStep() {
    for (const sample of this.samples) {
      sample.previousPosition.copy(sample.currentPosition);
      sample.previousRotation.copy(sample.currentRotation);
    }
  }

  captureStep(world) {
    for (const sample of this.samples) {
      const transform = world.getTransform(sample.body.body);
      sample.currentPosition.set(
        transform.position.x,
        transform.position.y,
        transform.position.z
      );
      sample.currentRotation.set(
        transform.rotation.x,
        transform.rotation.y,
        transform.rotation.z,
        transform.rotation.w
      );
    }
  }

  apply(alpha) {
    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    for (const sample of this.samples) {
      sample.body.mesh.position.lerpVectors(
        sample.previousPosition,
        sample.currentPosition,
        t
      );
      sample.body.mesh.quaternion.slerpQuaternions(
        sample.previousRotation,
        sample.currentRotation,
        t
      );
    }
  }
}
