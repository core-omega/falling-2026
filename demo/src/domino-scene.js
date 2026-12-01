import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Domino } from './elements/domino.js';

export class DominoScene {
  constructor(root) {
    this.root = root;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#111a24');

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 250);
    this.camera.position.set(0, 9.5, 25);
    this.camera.lookAt(0, 0.45, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    root.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xdbe7f0, 0x46505a, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffe7c2, 3.1);
    keyLight.position.set(-7, 13, 8);
    this.scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x99b9d1, 1.3);
    fillLight.position.set(7, 8, -9);
    this.scene.add(fillLight);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.45, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 120;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = Math.PI;
    this.controls.rotateSpeed = 0.9;
    this.controls.panSpeed = 0.9;

    this.floorMaterial = new THREE.MeshStandardMaterial({
      color: '#52606a',
      roughness: 0.92,
      metalness: 0.02
    });
    this.dominoMaterials = {
      [Domino.COLORS.YELLOW]: new THREE.MeshStandardMaterial({
        color: '#e8ba72',
        roughness: 0.42,
        metalness: 0.04
      }),
      [Domino.COLORS.RED]: new THREE.MeshStandardMaterial({
        color: '#dd665f',
        roughness: 0.42,
        metalness: 0.04
      }),
      [Domino.COLORS.CLEAR]: new THREE.MeshPhysicalMaterial({
        color: '#c9f0f3',
        roughness: 0.08,
        metalness: 0.02,
        transparent: true,
        opacity: 0.28,
        depthWrite: false
      })
    };
    this.switchSignMaterial = new THREE.MeshStandardMaterial({
      color: '#86b9b8',
      roughness: 0.48,
      metalness: 0.03
    });
    this.switchPostMaterial = new THREE.MeshStandardMaterial({
      color: '#527777',
      roughness: 0.62,
      metalness: 0.02
    });
    this.rampMaterial = new THREE.MeshStandardMaterial({
      color: '#77858d',
      roughness: 0.82,
      metalness: 0.01
    });

    this.floor = new THREE.Mesh(
      new THREE.BoxGeometry(23, 0.36, 4.8),
      this.floorMaterial
    );
    this.floor.position.y = -0.18;
    this.scene.add(this.floor);

    this.grid = new THREE.GridHelper(23, 46, 0x72808b, 0x65727c);
    this.grid.position.y = 0.006;
    this.grid.scale.z = 0.2;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.18;
    this.scene.add(this.grid);

    this.layoutObjects = [];
    this.surfaceMeshes = [];
    this.geometries = new Map();
  }

  getBoxGeometry(size) {
    const key = `box:${size.x}:${size.y}:${size.z}`;
    if (!this.geometries.has(key)) {
      this.geometries.set(key, new THREE.BoxGeometry(size.x, size.y, size.z));
    }
    return this.geometries.get(key);
  }

  getSphereGeometry(radius) {
    const key = `sphere:${radius}`;
    if (!this.geometries.has(key)) {
      this.geometries.set(key, new THREE.SphereGeometry(radius, 16, 12));
    }
    return this.geometries.get(key);
  }

  getPivotPostGeometry(size) {
    const key = `cylinder:${size.x}:${size.y}:${size.z}`;
    if (!this.geometries.has(key)) {
      this.geometries.set(
        key,
        new THREE.CylinderGeometry(size.x / 2, size.x / 2, size.y, 8)
      );
    }
    return this.geometries.get(key);
  }

  createDomino(domino) {
    const mesh = new THREE.Mesh(
      this.getBoxGeometry(domino.size),
      this.dominoMaterials[domino.color]
    );
    mesh.position.copy(domino.pose.position);
    mesh.quaternion.copy(domino.pose.rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.layoutObjects.push(mesh);
    domino.mesh = mesh;
    return mesh;
  }

  createPivotVisual(pivot) {
    pivot.mesh = new THREE.Mesh(this.getBoxGeometry(pivot.size), this.switchSignMaterial);
    pivot.mesh.position.copy(pivot.pose.position);
    pivot.mesh.quaternion.copy(pivot.pose.rotation);
    pivot.mesh.castShadow = true;
    pivot.mesh.receiveShadow = true;
    this.scene.add(pivot.mesh);
    this.layoutObjects.push(pivot.mesh);

    if (pivot.postPose) {
      pivot.postMesh = new THREE.Mesh(
        this.getPivotPostGeometry(pivot.postSize),
        this.switchPostMaterial
      );
      pivot.postMesh.position.copy(pivot.postPose.position);
      pivot.postMesh.scale.z = pivot.postSize.z / pivot.postSize.x;
      pivot.postMesh.castShadow = true;
      pivot.postMesh.receiveShadow = true;
      this.scene.add(pivot.postMesh);
      this.layoutObjects.push(pivot.postMesh);
    }
  }

  createBall(ball) {
    ball.mesh = new THREE.Mesh(
      this.getSphereGeometry(ball.radius),
      this.dominoMaterials[Domino.COLORS.YELLOW]
    );
    ball.mesh.position.copy(ball.pose.position);
    ball.mesh.quaternion.copy(ball.pose.rotation);
    ball.mesh.castShadow = true;
    ball.mesh.receiveShadow = true;
    this.scene.add(ball.mesh);
    this.layoutObjects.push(ball.mesh);
  }

  createSurface(surface) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(surface.size.x, surface.size.y, surface.size.z),
      surface.isRamp ? this.rampMaterial : this.floorMaterial
    );
    mesh.position.copy(surface.position);
    mesh.quaternion.copy(surface.rotation);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.layoutObjects.push(mesh);
    this.surfaceMeshes.push(mesh);
  }

  clearLayout() {
    for (const mesh of this.layoutObjects) this.scene.remove(mesh);
    for (const mesh of this.surfaceMeshes) mesh.geometry.dispose();
    this.layoutObjects = [];
    this.surfaceMeshes = [];
  }

  setLayoutPresentation(ground, camera) {
    this.floor.position.x = ground.centerX;
    this.floor.position.y = -ground.thickness / 2;
    this.floor.geometry.dispose();
    this.floor.geometry = new THREE.BoxGeometry(
      ground.width,
      ground.thickness,
      ground.depth
    );
    this.grid.position.x = this.floor.position.x;
    this.grid.scale.set(ground.width / 23, 1, ground.depth / 23);
    this.camera.position.set(camera.position.x, camera.position.y, camera.position.z);
    this.controls.target.set(camera.target.x, camera.target.y, camera.target.z);
    this.controls.update();
  }

  syncMesh(mesh, body, physics) {
    const transform = physics.getTransform(body);
    mesh.position.set(
      transform.position.x,
      transform.position.y,
      transform.position.z
    );
    mesh.quaternion.set(
      transform.rotation.x,
      transform.rotation.y,
      transform.rotation.z,
      transform.rotation.w
    );
  }

  resize() {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.clearLayout();
    this.controls.dispose();
    this.renderer.dispose();
    this.floor.geometry.dispose();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.geometries.clear();
    this.floorMaterial.dispose();
    for (const material of Object.values(this.dominoMaterials)) material.dispose();
    this.switchSignMaterial.dispose();
    this.switchPostMaterial.dispose();
    this.rampMaterial.dispose();
  }
}
