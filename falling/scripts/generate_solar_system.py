#!/usr/bin/env python3
"""Generate fictional Sigma Crucis planet data for Falling."""

import argparse
import json
import math
import random
from pathlib import Path


SYSTEM_NAME = "Sigma Crucis"
BIOMES_PATH = Path(__file__).resolve().parents[1] / "src" / "data" / "biomes.json"
BIOMES = json.loads(BIOMES_PATH.read_text(encoding="utf-8"))
PLANET_TYPES = tuple(BIOMES)
ASTRONOMICAL_UNIT_KM = 149_597_870.7
SOLAR_GM_KM3_S2 = 1.32712440018e11
MIN_ORBIT_AU = 0.3
MAX_ORBIT_AU = 12.0
DEFAULT_PLANET_COUNT = 8
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "src" / "data" / "sigma-crucis.json"
INITIAL_YEAR = 0
ORBIT_PRECISION = 100  # Integer hundredths of an AU.
INNER_SPACING_END_AU = 2.0
INNER_MIN_GAP_AU = 0.20
OUTER_MIN_GAP_AU = 0.10
INNER_SIZE_MEAN = 0.70
OUTER_SIZE_MEAN = 1.10
INNER_SIZE_CAP = 0.90
OUTER_SIZE_CAP = 2.00
# Relative weights at the inner edge, 1 AU, and outer edge. Interpolation is
# logarithmic in distance so the temperate region has room between the extremes.
TEMPERATE_ORBIT_AU = 1.0


def biome_weights_for_orbit(orbit):
    """Interpolate biome weights between hot, temperate, and cold regions."""
    orbit = max(MIN_ORBIT_AU, min(MAX_ORBIT_AU, orbit))
    if orbit <= TEMPERATE_ORBIT_AU:
        fraction = math.log(orbit / MIN_ORBIT_AU) / math.log(
            TEMPERATE_ORBIT_AU / MIN_ORBIT_AU
        )
        left, right = 0, 1
    else:
        fraction = math.log(orbit / TEMPERATE_ORBIT_AU) / math.log(
            MAX_ORBIT_AU / TEMPERATE_ORBIT_AU
        )
        left, right = 1, 2
    return [
        BIOMES[planet_type]["distance_weights"][left] * (1 - fraction)
        + BIOMES[planet_type]["distance_weights"][right] * fraction
        for planet_type in PLANET_TYPES
    ]


def minimum_orbit_gap(orbit_hundredths):
    """Minimum gap in hundredths of an AU after the given inner orbit."""
    orbit = orbit_hundredths / ORBIT_PRECISION
    inner_fraction = max(0.0, min(1.0, (
        INNER_SPACING_END_AU - orbit
    ) / (INNER_SPACING_END_AU - MIN_ORBIT_AU)))
    gap = OUTER_MIN_GAP_AU + (INNER_MIN_GAP_AU - OUTER_MIN_GAP_AU) * inner_fraction
    return math.ceil(gap * ORBIT_PRECISION - 1e-9)


def generate_orbits(count, rng):
    if count == 1:
        return [1.0]

    log_min = math.log(MIN_ORBIT_AU)
    log_max = math.log(MAX_ORBIT_AU)
    log_spacing = (log_max - log_min) / (count - 1)
    jitter_limit = min(0.07, log_spacing * 0.2)
    minimum = round(MIN_ORBIT_AU * ORBIT_PRECISION)
    maximum = round(MAX_ORBIT_AU * ORBIT_PRECISION)

    # Work backward to reserve enough room for every remaining planet.
    ceilings = [maximum] * count
    for index in range(count - 2, -1, -1):
        candidate = ceilings[index + 1] - 1
        while candidate >= minimum and (
            candidate + minimum_orbit_gap(candidate) > ceilings[index + 1]
        ):
            candidate -= 1
        if candidate < minimum:
            raise ValueError("planet count cannot fit within the minimum orbital spacing")
        ceilings[index] = candidate

    orbits = [minimum]

    for index in range(1, count):
        log_orbit = log_min + log_spacing * index
        if index != count - 1:
            log_orbit += rng.uniform(-jitter_limit, jitter_limit)
        target = round(math.exp(log_orbit) * ORBIT_PRECISION)
        lower_bound = orbits[-1] + minimum_orbit_gap(orbits[-1])
        orbits.append(max(lower_bound, min(target, ceilings[index])))

    return [orbit / ORBIT_PRECISION for orbit in orbits]


def generate_planet(planet_orbit, rng):
    orbit = float(format(planet_orbit, ".2f"))
    planet_type = rng.choices(PLANET_TYPES, weights=biome_weights_for_orbit(orbit), k=1)[0]
    distance_fraction = max(0.0, min(1.0, math.log(orbit / MIN_ORBIT_AU)
        / math.log(MAX_ORBIT_AU / MIN_ORBIT_AU)))
    mean_size = INNER_SIZE_MEAN + (OUTER_SIZE_MEAN - INNER_SIZE_MEAN) * distance_fraction
    max_size = INNER_SIZE_CAP + (OUTER_SIZE_CAP - INNER_SIZE_CAP) * distance_fraction
    size = round(min(max_size, max(0.6, rng.gauss(mean_size, 0.3))), 2)
    distance_from_sun_km = orbit * ASTRONOMICAL_UNIT_KM
    period_hours = (
        2
        * math.pi
        * math.sqrt(math.pow(distance_from_sun_km, 3) / SOLAR_GM_KM3_S2)
        / 3600
    )

    return {
        "type": planet_type,
        "size": size,
        "orbit": orbit,
        "period": period_hours,
        "start": math.pi * 2 * rng.random(),
        "inhabitants": round(BIOMES[planet_type]["population_per_earth_surface"] * size ** 2),
    }


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--count",
        type=int,
        default=DEFAULT_PLANET_COUNT,
        help=f"number of planets to generate (default: {DEFAULT_PLANET_COUNT})",
    )
    parser.add_argument(
        "--seed",
        type=int,
        help="optional random seed for repeatable output",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"JSON output path (default: {DEFAULT_OUTPUT})",
    )
    args = parser.parse_args()
    if args.count < 1:
        parser.error("--count must be at least 1")
    return args


def main():
    args = parse_args()
    rng = random.Random(args.seed)
    try:
        orbits = generate_orbits(args.count, rng)
    except ValueError as error:
        raise SystemExit(str(error)) from error
    planets = [generate_planet(orbit, rng) for orbit in orbits]
    data = {"system": SYSTEM_NAME, "year": INITIAL_YEAR, "planets": planets}

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(planets)} planets for {SYSTEM_NAME}: {args.output}")


if __name__ == "__main__":
    main()
