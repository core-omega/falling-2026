uniform float uStability;
uniform vec3 uColor;
varying vec2 vRing;

void main() {
  float turn = fract(atan(vRing.x, vRing.y) / 6.2831853 + 1.0);
  float filled = uStability > 0.0 && turn < uStability ? 1.0 : 0.0;
  vec3 track = mix(vec3(0.06, 0.09, 0.13), uColor, 0.18);
  gl_FragColor = vec4(mix(track, uColor, filled), mix(0.68, 0.95, filled));
  #include <colorspace_fragment>
}
