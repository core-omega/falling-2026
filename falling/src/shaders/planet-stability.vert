varying vec2 vRing;

void main() {
  vRing = position.xy;
  vec4 center = projectionMatrix * modelViewMatrix[3];
  float worldRadius = length(modelMatrix[0].xyz);
  // Keep the billboard readable when the smallest planets are zoomed out.
  float radius = max(worldRadius * projectionMatrix[1][1], 0.015 * center.w);
  float aspectScale = projectionMatrix[0][0] / projectionMatrix[1][1];
  gl_Position = center + vec4(vRing * vec2(aspectScale, 1.0) * radius, 0.0, 0.0);
}
