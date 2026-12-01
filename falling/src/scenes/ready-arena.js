import * as THREE from 'three';
import { Domino } from '../elements/domino.js';
import { JoltWorld } from '../physics/jolt-world.js';
import { PhysicsPoseInterpolator } from '../physics/physics-pose-interpolator.js';
import { Skybox } from '../environment/skybox.js';
import { GameScene } from './game-scene.js';

export async function createReadyArena(manager, selectedRole, { developerMode = false, checkpoint = null } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
  const cameraFocus = new THREE.Vector3(0, 0.5, 0);
  camera.position.copy(cameraFocus).add(new THREE.Vector3(36, 51, 36));
  camera.lookAt(cameraFocus);
  const skybox = new Skybox(scene, camera);
  scene.add(new THREE.HemisphereLight(0xc8d7e8, 0x090d14, 0.18));
  const spotlight = new THREE.SpotLight(0xffd49a, 0);
  spotlight.target = new THREE.Object3D();
  scene.add(spotlight, spotlight.target);

  const domino = new Domino({ position: new THREE.Vector3(0, Domino.DEFAULTS.size.y / 2, 0) });
  const geometry = new THREE.BoxGeometry(domino.size.x, domino.size.y, domino.size.z);
  const material = new THREE.MeshPhysicalMaterial({
    color: '#e1e9f2', roughness: 0.04, transmission: 1, thickness: 0.9,
    envMap: skybox.environmentMap, envMapIntensity: 3
  });
  domino.mesh = new THREE.Mesh(geometry, material);
  domino.mesh.position.copy(domino.pose.position);
  domino.mesh.castShadow = true;
  scene.add(domino.mesh);

  const world = new JoltWorld();
  try {
    await world.initialize();
    domino.body = world.createBoxBody({
      size: domino.size, position: domino.pose.position, rotation: domino.pose.rotation,
      dynamic: true, friction: domino.friction
    });
    const dominoes = [domino];
    const poseInterpolator = new PhysicsPoseInterpolator(world, dominoes);
    return new GameScene({
      manager, scene, camera, cameraFocus, skybox, world, dominoes, poseInterpolator,
      accumulator: 0, spotlight, selectedRole, developerMode, checkpoint, campaign: checkpoint?.campaign,
      disposeVisuals: () => {
        skybox.dispose();
        scene.clear();
        geometry.dispose();
        material.dispose();
      }
    });
  } catch (error) {
    world.dispose();
    skybox.dispose();
    geometry.dispose();
    material.dispose();
    throw error;
  }
}
