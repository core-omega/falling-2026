import * as THREE from 'three';

// The luminous belt marks the collision radius below the terrain silhouette.
export function styleBumper(mesh, radius, profile) {
  const { obstacle, accent, pattern } = profile;
  mesh.material.visible = false;
  if (pattern === 0) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.32, radius * 0.46, radius * 1.2, 9),
      new THREE.MeshStandardMaterial({ color: '#304333', roughness: 0.87 }));
    stalk.position.y = radius * 0.09;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshStandardMaterial({ color: '#8cb55f', roughness: 0.46 }));
    cap.scale.y = 0.56;
    cap.position.y = radius * 0.49;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.94, 0.055, 6, 40),
      new THREE.MeshBasicMaterial({ color: accent }));
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.06;
    mesh.add(stalk, cap, collar);
    return [stalk, cap, collar];
  }
  const crystal = pattern === 5 || pattern === 6;
  const machine = pattern === 1 || pattern === 7;
  const geometry = crystal ? new THREE.OctahedronGeometry(radius, 0)
    : machine ? new THREE.CylinderGeometry(radius * 0.64, radius, radius, 6)
      : new THREE.DodecahedronGeometry(radius, 0);
  const stem = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: obstacle, roughness: crystal ? 0.26 : 0.68,
    metalness: machine ? 0.56 : 0.16, flatShading: true
  }));
  stem.scale.set(0.98, crystal ? 1.55 : pattern === 0 ? 1.32 : 0.94, 0.98);
  stem.position.y = radius * 0.35;
  stem.rotation.y = mesh.position.x * 0.31;
  const belt = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.97, 0.045, 6, 40),
    new THREE.MeshBasicMaterial({ color: accent }));
  belt.rotation.x = Math.PI / 2;
  belt.position.y = -0.06;
  mesh.add(stem, belt);
  return [stem, belt];
}

export function styleBaffle(mesh, { width, depth, turnRate }, profile) {
  if (turnRate) {
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.53, 0.38, 12),
      new THREE.MeshStandardMaterial({ color: '#233445', emissive: profile.accent, emissiveIntensity: 0.18 }));
    pivot.position.y = 0.53;
    const guides = [-1, 1].map((side) => {
      const guide = new THREE.Mesh(new THREE.BoxGeometry(width * 0.29, 0.06, depth * 1.25),
        new THREE.MeshBasicMaterial({ color: profile.accent }));
      guide.position.set(side * width * 0.31, 0.48, 0);
      return guide;
    });
    mesh.add(pivot, ...guides);
    return [pivot, ...guides];
  }
  if (depth > 1.5) {
    const ridge = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: '#382b41', flatShading: true, roughness: 0.9 }));
    ridge.scale.set(width * 0.48, 0.45, depth * 0.45);
    ridge.position.y = 0.57;
    mesh.add(ridge);
    return [ridge];
  }
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.045, depth * 0.55),
    new THREE.MeshBasicMaterial({ color: profile.accent }));
  stripe.position.y = 0.457;
  if (profile.pattern === 5) {
    mesh.material.roughness = 0.2;
    mesh.material.metalness = 0.52;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(width * 0.93, 0.21, depth * 0.5),
      new THREE.MeshStandardMaterial({ color: '#d4f5ff', metalness: 0.35, roughness: 0.19 }));
    ridge.rotation.x = Math.PI / 4;
    ridge.position.y = 0.54;
    mesh.add(stripe, ridge);
    return [stripe, ridge];
  }
  const tips = [-1, 1].map((side) => {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(depth * 0.68, 0.5, 4),
      new THREE.MeshStandardMaterial({ color: profile.accent, roughness: 0.35, metalness: 0.35 }));
    tip.rotation.z = side * -Math.PI / 2;
    tip.position.set(side * width * 0.4, 0.15, 0);
    return tip;
  });
  mesh.add(stripe, ...tips);
  return [stripe, ...tips];
}

export function paintZone(zone) {
  const sand = zone.type === 'sand';
  const color = sand ? '#e4a960' : '#54e4ec';
  const position = (mesh, height) => {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(zone.x, height, zone.z);
    return mesh;
  };
  const fill = position(new THREE.Mesh(new THREE.CircleGeometry(1, 64).scale(zone.halfWidth, zone.halfLength, 1),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: sand ? 0.47 : 0.26, depthWrite: false })), 0.019);
  const edge = position(new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64).scale(zone.halfWidth, zone.halfLength, 1),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, depthWrite: false })), 0.022);
  if (sand) return [fill, edge];

  const direction = new THREE.Vector2(zone.flow[0], -zone.flow[1]).normalize();
  const perpendicular = new THREE.Vector2(-direction.y, direction.x);
  const marks = [];
  for (const offset of [-0.75, 0, 0.75]) {
    const origin = perpendicular.clone().multiplyScalar(offset);
    const tip = origin.clone().addScaledVector(direction, 0.67);
    const back = origin.clone().addScaledVector(direction, -0.4);
    for (const side of [-1, 1]) {
      const tail = back.clone().addScaledVector(perpendicular, side * 0.42);
      marks.push(tail.x, tail.y, 0, tip.x, tip.y, 0);
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(marks, 3));
  const arrows = position(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color })), 0.024);
  return [fill, edge, arrows];
}
