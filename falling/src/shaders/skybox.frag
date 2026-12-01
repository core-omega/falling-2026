precision highp float;

uniform float uTime;
varying vec3 vWorldDirection;

vec3 hash33(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453);
}

float valueNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 local = fract(p);
  local = local * local * (3.0 - 2.0 * local);

  float n000 = hash33(cell + vec3(0.0, 0.0, 0.0)).x;
  float n100 = hash33(cell + vec3(1.0, 0.0, 0.0)).x;
  float n010 = hash33(cell + vec3(0.0, 1.0, 0.0)).x;
  float n110 = hash33(cell + vec3(1.0, 1.0, 0.0)).x;
  float n001 = hash33(cell + vec3(0.0, 0.0, 1.0)).x;
  float n101 = hash33(cell + vec3(1.0, 0.0, 1.0)).x;
  float n011 = hash33(cell + vec3(0.0, 1.0, 1.0)).x;
  float n111 = hash33(cell + vec3(1.0, 1.0, 1.0)).x;

  float z0 = mix(
    mix(n000, n100, local.x),
    mix(n010, n110, local.x),
    local.y
  );
  float z1 = mix(
    mix(n001, n101, local.x),
    mix(n011, n111, local.x),
    local.y
  );
  return mix(z0, z1, local.z);
}

float nebulaNoise(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 3; octave++) {
    value += valueNoise(p) * amplitude;
    p = p * 2.03 + vec3(7.1, 3.7, 5.3);
    amplitude *= 0.5;
  }
  return value / 0.875;
}

vec3 stars(vec3 direction) {
  vec2 uv = vec2(
    atan(direction.z, direction.x) * (0.5 / 3.14159265) + 0.5,
    asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265 + 0.5
  );
  // Starfield cell density (higher = smaller, more numerous cells)
  vec2 grid = vec2(180.0, 90.0);
  vec2 gridPosition = uv * grid;
  vec2 baseCell = floor(gridPosition);
  vec2 local = fract(gridPosition);
  vec3 color = vec3(0.0);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 cell = baseCell + offset;
      vec2 wrappedCell = vec2(mod(cell.x + grid.x, grid.x), cell.y);
      vec3 seed = hash33(vec3(wrappedCell, 19.7));

      // Star spawn threshold (lower = more stars)
      if (seed.x > 0.91) {
        vec2 delta = offset + seed.yz - local;
        float distanceToStar = length(delta);
        // Star disc size range (in cell units)
        float radius = mix(0.008, 0.035, seed.z);
        float core = 1.0 - smoothstep(radius * 0.55, radius, distanceToStar);
        float sparkle = 0.0;
        // Cross-flare threshold & arm dimensions for brightest stars
        if (seed.x > 0.997) {
          float horizontal = (1.0 - smoothstep(0.0, 0.007, abs(delta.y)))
            * (1.0 - smoothstep(0.018, 0.11, abs(delta.x)));
          float vertical = (1.0 - smoothstep(0.0, 0.007, abs(delta.x)))
            * (1.0 - smoothstep(0.018, 0.11, abs(delta.y)));
          sparkle = (horizontal + vertical) * 0.18;
        }
        // Twinkle depth (0.9 +/- 0.1) and speed
        float twinkle = 0.9 + 0.1 * sin(uTime * (0.7 + seed.y * 1.8) + seed.z * 6.28318);
        // Star temperature tint: cool blue -> warm amber
        vec3 starColor = mix(
          vec3(0.46, 0.64, 1.0),
          vec3(1.0, 0.83, 0.65),
          seed.z
        );
        // Overall star brightness range
        color += starColor * (core + sparkle) * twinkle * mix(0.45, 0.9, seed.y);
      }
    }
  }
  return color;
}

void main() {
  vec3 direction = normalize(vWorldDirection);
  // Nebula cloud frequencies & density cutoff
  float broadCloud = nebulaNoise(direction * vec3(4.0, 6.5, 4.0));
  float fineCloud = nebulaNoise(direction * 17.0 + vec3(3.8, 8.1, 2.4));
  float cloudShape = smoothstep(0.38, 0.68, broadCloud * 0.72 + fineCloud * 0.28);
  // Galactic band orientation & width (0.22 = narrow band; larger = wider)
  vec3 bandAxis = normalize(vec3(1.0, 0.08, 0.12));
  float band = exp(-pow(dot(direction, bandAxis) / 0.22, 2.0));
  float nebula = cloudShape * band;

  // Deep-space base color & nebula tint/intensity
  vec3 skyColor = vec3(0.001, 0.002, 0.006);
  skyColor += nebula * vec3(0.035, 0.045, 0.095);
  skyColor += stars(direction);

  gl_FragColor = vec4(skyColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
