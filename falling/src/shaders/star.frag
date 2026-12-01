uniform float uTime;
uniform vec3 uColor;

varying vec3 vPosition;
varying vec3 vNormal;
varying vec3 vViewDirection;

float hash3(vec3 point) {
  point = fract(point * 0.3183099 + vec3(0.1));
  point *= 17.0;
  return fract(point.x * point.y * point.z * (point.x + point.y + point.z));
}

float noise3(vec3 point) {
  vec3 cell = floor(point);
  vec3 local = fract(point);
  local = local * local * (3.0 - 2.0 * local);

  float c000 = hash3(cell);
  float c100 = hash3(cell + vec3(1.0, 0.0, 0.0));
  float c010 = hash3(cell + vec3(0.0, 1.0, 0.0));
  float c110 = hash3(cell + vec3(1.0, 1.0, 0.0));
  float c001 = hash3(cell + vec3(0.0, 0.0, 1.0));
  float c101 = hash3(cell + vec3(1.0, 0.0, 1.0));
  float c011 = hash3(cell + vec3(0.0, 1.0, 1.0));
  float c111 = hash3(cell + vec3(1.0, 1.0, 1.0));

  float z0 = mix(
    mix(mix(c000, c100, local.x), mix(c010, c110, local.x), local.y),
    mix(mix(c001, c101, local.x), mix(c011, c111, local.x), local.y),
    local.z
  );
  return z0;
}

float fbm(vec3 point) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    value += noise3(point) * amplitude;
    point *= 2.03;
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec3 point = normalize(vPosition);
  vec3 flow = vec3(uTime * 0.12, -uTime * 0.19, uTime * 0.08);
  float convection = fbm(point * 4.0 + flow);
  float granulation = fbm(point * 14.0 - flow * 1.7);
  float filaments = abs(noise3(point * 25.0 + flow * 2.2) - 0.5);
  float activity = clamp(convection * 0.58 + granulation * 0.42, 0.0, 1.0);

  vec3 deepColor = uColor * 0.3;
  vec3 baseColor = uColor * (0.68 + granulation * 0.62);
  vec3 hotColor = mix(uColor, vec3(1.0, 0.91, 0.78), 0.62);
  vec3 surfaceColor = mix(deepColor, baseColor, smoothstep(0.2, 0.78, activity));
  surfaceColor = mix(surfaceColor, hotColor, smoothstep(0.63, 0.9, activity) * 0.7);
  surfaceColor += uColor * (1.0 - smoothstep(0.0, 0.2, filaments)) * 0.18;

  float facing = max(dot(normalize(vNormal), normalize(vViewDirection)), 0.0);
  float limb = 0.48 + 0.52 * pow(facing, 0.65);
  float rimGlow = pow(1.0 - facing, 2.0) * 0.28;
  vec3 color = surfaceColor * limb * 1.45 + uColor * rimGlow;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
