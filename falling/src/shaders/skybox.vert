varying vec3 vWorldDirection;

void main() {
  vWorldDirection = mat3(modelMatrix) * position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
