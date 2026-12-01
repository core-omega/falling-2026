varying vec3 vPosition;
varying vec3 vNormal;
varying vec3 vViewDirection;

void main() {
  vPosition = position;
  vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vViewDirection = normalize(-viewPosition.xyz);
  gl_Position = projectionMatrix * viewPosition;
}
