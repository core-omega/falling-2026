varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
varying vec3 vPlanetPosition;

#if defined(FRACTURED_PLANET)
attribute vec3 aPlanetPosition;
attribute float aFractureInterior;
varying float vFractureInterior;
#endif

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
#if defined(FRACTURED_PLANET)
  vPlanetPosition = aPlanetPosition;
  vFractureInterior = aFractureInterior;
#else
  vPlanetPosition = position;
#endif
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
