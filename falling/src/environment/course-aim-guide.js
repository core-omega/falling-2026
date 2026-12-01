import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export class CourseAimGuide {
  constructor(scene, segmentLimit) {
    this.geometry = new LineSegmentsGeometry().setPositions(new Float32Array(segmentLimit * 6));
    this.positions = this.geometry.attributes.instanceStart.data;
    this.positions.setUsage(THREE.DynamicDrawUsage);
    this.root = new THREE.Group();
    this.lines = [0x1f1a23, 0xffd188].map((color, index) => {
      const material = new LineMaterial({ color, transparent: true, opacity: 0.95,
        depthTest: false, depthWrite: false, toneMapped: false });
      const line = new LineSegments2(this.geometry, material);
      line.frustumCulled = false;
      line.renderOrder = 20 + index;
      this.root.add(line);
      return line;
    });
    this.target = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.54, 40),
      new THREE.MeshBasicMaterial({ color: '#ffdb9e', depthTest: false, depthWrite: false,
        transparent: true, opacity: .95, side: THREE.DoubleSide, toneMapped: false }));
    this.target.rotation.x = -Math.PI / 2;
    this.target.renderOrder = 22;
    this.root.add(this.target);
    this.root.visible = false;
    scene.add(this.root);
    this.setTouch(false);
  }

  setTouch(touch) {
    const [outline, path] = this.lines.map(({ material }) => material);
    outline.linewidth = touch ? 5 : 2.25;
    path.linewidth = touch ? 2.25 : 1.1;
    outline.opacity = touch ? 0.72 : 0.32;
    path.opacity = touch ? 0.85 : 0.62;
    // Let the moving ball occlude the guide when both follow the same path.
    outline.depthTest = path.depthTest = this.target.material.depthTest = touch;
    this.target.scale.setScalar(touch ? 0.8 : 1);
    this.target.material.opacity = touch ? 0.95 : 0.58;
  }

  show(visible, point) {
    this.root.visible = visible;
    this.target.visible = visible && Boolean(point);
    if (point) this.target.position.set(point.x, 0.14, point.z);
  }

  setPath(points, count) {
    for (let index = 0; index < count - 1; index += 1) {
      points[index].toArray(this.positions.array, index * 6);
      points[index + 1].toArray(this.positions.array, index * 6 + 3);
    }
    this.geometry.instanceCount = count - 1;
    this.positions.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.geometry.dispose();
    for (const line of this.lines) line.material.dispose();
    this.target.geometry.dispose();
    this.target.material.dispose();
  }
}
