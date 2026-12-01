uniform vec3 uColor;
uniform vec3 uSunPosition;
uniform float uTime;
uniform float uOpacity;

varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
varying vec3 vPlanetPosition;

#if defined(FRACTURED_PLANET)
uniform float uFractureHeat;
varying float vFractureInterior;
#endif

float hash31(vec3 point) {
  point = fract(point * 0.1031);
  point += dot(point, point.yzx + 33.33);
  return fract((point.x + point.y) * point.z);
}

float noise3(vec3 point) {
  vec3 cell = floor(point);
  vec3 local = fract(point);
  local = local * local * (3.0 - 2.0 * local);

  float a = hash31(cell);
  float b = hash31(cell + vec3(1.0, 0.0, 0.0));
  float c = hash31(cell + vec3(0.0, 1.0, 0.0));
  float d = hash31(cell + vec3(1.0, 1.0, 0.0));
  float e = hash31(cell + vec3(0.0, 0.0, 1.0));
  float f = hash31(cell + vec3(1.0, 0.0, 1.0));
  float g = hash31(cell + vec3(0.0, 1.0, 1.0));
  float h = hash31(cell + vec3(1.0, 1.0, 1.0));

  float lower = mix(mix(a, b, local.x), mix(c, d, local.x), local.y);
  float upper = mix(mix(e, f, local.x), mix(g, h, local.x), local.y);
  return mix(lower, upper, local.z);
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

vec3 biomeSurface(vec3 point) {
  float broadNoise = fbm(point * 4.0);
  float fineNoise = fbm(point * 15.0 + vec3(0.0, uTime * 0.012, 0.0));

#if defined(BIOME_FOREST)
  float canopy = smoothstep(0.32, 0.68, broadNoise + fineNoise * 0.22);
  float canopyDetail = smoothstep(0.48, 0.72, fbm(point * 31.0));
  vec3 forestFloor = vec3(0.035, 0.12, 0.055);
  vec3 forestCanopy = mix(vec3(0.06, 0.32, 0.12), vec3(0.28, 0.62, 0.18), canopyDetail);
  return mix(forestFloor, forestCanopy, canopy) * (0.72 + uColor * 0.28);
#elif defined(BIOME_TERRAN)
  float continents = smoothstep(0.43, 0.56, broadNoise);
  vec3 ocean = vec3(0.025, 0.12, 0.34);
  vec3 land = mix(vec3(0.12, 0.28, 0.12), vec3(0.42, 0.38, 0.2), fineNoise);
  float clouds = smoothstep(0.64, 0.76, fbm(point * 9.0 + vec3(uTime * 0.01, 0.0, 0.0)));
  vec3 surface = mix(ocean, land, continents);
  surface = mix(surface, vec3(0.82, 0.88, 0.83), clouds * 0.42);
  float polarIce = smoothstep(0.84, 0.98, abs(point.y));
  return mix(surface, vec3(0.72, 0.82, 0.86), polarIce);
#elif defined(BIOME_DESERT)
  float dunes = 0.5 + 0.5 * sin(point.y * 46.0 + broadNoise * 12.0 + fineNoise * 5.0);
  vec3 sand = mix(vec3(0.36, 0.15, 0.045), vec3(0.88, 0.48, 0.13), dunes);
  return sand * (0.72 + broadNoise * 0.48);
#elif defined(BIOME_FIRE)
  float magmaNoise = fbm(point * 7.0 + vec3(0.0, uTime * 0.035, uTime * 0.018));
  float lava = smoothstep(0.48, 0.57, magmaNoise);
  vec3 crust = vec3(0.11, 0.035, 0.025) + uColor * 0.16;
  vec3 molten = mix(vec3(0.95, 0.12, 0.015), vec3(1.0, 0.62, 0.06), fineNoise);
  return mix(crust, molten, lava);
#elif defined(BIOME_OCEAN)
  float currents = 0.5 + 0.5 * sin(atan(point.z, point.x) * 5.0
    + point.y * 22.0 + broadNoise * 8.0 + uTime * 0.12);
  float depth = fbm(point * 5.0);
  vec3 deepWater = vec3(0.012, 0.08, 0.28);
  vec3 shallowWater = vec3(0.025, 0.48, 0.58);
  return mix(deepWater, shallowWater, currents * 0.48 + depth * 0.38);
#elif defined(BIOME_ICE)
  float iceNoise = fbm(point * 8.0);
  float fractures = smoothstep(0.025, 0.075, abs(iceNoise - 0.51));
  vec3 ice = mix(vec3(0.46, 0.72, 0.82), vec3(0.84, 0.96, 1.0), fineNoise);
  return mix(vec3(0.12, 0.3, 0.42), ice, fractures);
#elif defined(BIOME_VOLCANIC)
  float ridges = fbm(point * 11.0 + vec3(uTime * 0.006, 0.0, 0.0));
  float fissures = smoothstep(0.62, 0.72, ridges);
  vec3 basalt = vec3(0.065, 0.055, 0.075) + uColor * 0.2;
  vec3 glow = mix(vec3(0.5, 0.025, 0.008), vec3(1.0, 0.22, 0.025), fineNoise);
  return mix(basalt, glow, fissures);
#elif defined(BIOME_GAS)
  float bands = 0.5 + 0.5 * sin(point.y * 42.0 + broadNoise * 8.0 + fineNoise * 2.0);
  vec3 bandColor = mix(uColor * 0.42, uColor * 1.28, bands);
  float storm = smoothstep(0.77, 0.88, fbm(point * 13.0 + vec3(0.0, 0.0, uTime * 0.01)));
  return mix(bandColor, vec3(0.82, 0.42, 0.2), storm * 0.72);
#else
  return uColor * (0.62 + broadNoise * 0.72);
#endif
}

void main() {
  vec3 normal = normalize(vWorldNormal);
  vec3 lightDirection = normalize(uSunPosition - vWorldPosition);
  float diffuse = max(dot(normal, lightDirection), 0.0);
  float lighting = 0.18 + diffuse * 0.92;
  vec3 color;

#if defined(FRACTURED_PLANET)
  if (vFractureInterior > 0.5) {
    float grain = noise3(vPlanetPosition * 31.0);
    vec3 stone = vec3(0.09, 0.055, 0.045) + uColor * 0.35;
    vec3 heat = mix(vec3(0.73, 0.075, 0.012), vec3(1.85, 0.74, 0.17), grain);
    color = stone * lighting + heat * uFractureHeat;
  } else
#endif
  {
    vec3 point = normalize(vPlanetPosition);
    vec3 surfaceColor = biomeSurface(point);
    color = surfaceColor * lighting;

#if defined(BIOME_FIRE) || defined(BIOME_VOLCANIC)
    color += surfaceColor * (0.08 + fbm(point * 8.0) * 0.12);
#endif
  }

  gl_FragColor = vec4(color, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
