#!/usr/bin/env python3
"""Generate randomized, role-themed WAV sound effects for Falling.

Run from any directory with:
    python falling/scripts/generate_role_sounds.py --variations 4 --seed 2026

Files are written to audio/generated/{create,destroy}. The script uses only
Python's standard library and prints the seed so a generated set can be repeated.
"""

import argparse
import math
import random
import struct
import wave
from pathlib import Path


SAMPLE_RATE = 22050
OUTPUT_ROOT = Path(__file__).resolve().parents[1] / "audio" / "generated"

# name: (pitch in Hz, seconds, pitch sweep, noise amount)
CREATE_SOUNDS = {
    "menu-select": (740, 0.23, 1.18, 0.015),
    "track-trigger": (430, 0.56, 1.55, 0.025),
    "planet-claim": (520, 0.65, 1.34, 0.025),
    "cannon-deploy": (390, 0.54, 1.20, 0.045),
    "defense-shot": (610, 0.38, 0.76, 0.06),
    "avatar-hit": (300, 0.42, 0.62, 0.11),
    "victory": (490, 0.92, 1.78, 0.02),
}

DESTROY_SOUNDS = {
    "menu-select": (250, 0.24, 0.72, 0.12),
    "invasion-start": (180, 0.62, 0.58, 0.23),
    "shot-launch": (330, 0.40, 0.48, 0.32),
    "planet-capture": (150, 0.72, 0.68, 0.22),
    "planet-destroy": (95, 0.92, 0.42, 0.42),
    "avatar-hit": (210, 0.48, 0.45, 0.30),
    "victory": (120, 0.90, 0.54, 0.20),
}


def add_oscillator(samples, start, duration, frequency, end_frequency, amplitude,
                   shape, rng, sample_rate=SAMPLE_RATE):
    first = max(0, int(start * sample_rate))
    count = min(len(samples) - first, int(duration * sample_rate))
    if count <= 0:
        return

    phase = rng.random() * math.tau
    for offset in range(count):
        progress = offset / max(1, count - 1)
        frequency_now = frequency * (end_frequency / frequency) ** progress
        phase += math.tau * frequency_now / sample_rate
        attack = min(1.0, progress / 0.035)
        envelope = attack * math.exp(-progress * (2.4 if shape == "sine" else 3.5))

        if shape == "sine":
            value = math.sin(phase)
        elif shape == "triangle":
            value = 2 / math.pi * math.asin(math.sin(phase))
        elif shape == "square":
            value = 1.0 if math.sin(phase) >= 0 else -1.0
        else:
            value = 2 * (phase / math.tau - math.floor(phase / math.tau + 0.5))

        samples[first + offset] += value * amplitude * envelope


def add_noise(samples, amount, rng, sample_rate=SAMPLE_RATE):
    previous = 0.0
    for index in range(len(samples)):
        progress = index / max(1, len(samples) - 1)
        envelope = math.exp(-progress * 5.0) * min(1.0, progress / 0.012)
        white = rng.uniform(-1.0, 1.0)
        previous += (white - previous) * 0.18
        high = white - previous
        samples[index] += amount * envelope * (0.72 * high + 0.28 * previous)


def synthesize(role, name, settings, rng):
    root, duration, sweep, noise_amount = settings
    duration *= rng.uniform(0.91, 1.10)
    root *= rng.uniform(0.96, 1.04)
    samples = [0.0] * int((duration + 0.035) * SAMPLE_RATE)
    create = role == "create"

    if create:
        # A bright, stable chord gives Create a glassy, deliberate character.
        add_oscillator(samples, 0.0, duration, root, root * sweep, 0.32,
                       "sine", rng)
        add_oscillator(samples, 0.018, duration * 0.76, root * rng.choice((1.25, 1.5)),
                       root * sweep * 1.5, 0.18, "sine", rng)
        add_oscillator(samples, 0.035, duration * 0.58, root * 2.01,
                       root * sweep * 2.01, 0.095, "sine", rng)
        if name in ("track-trigger", "planet-claim", "victory"):
            add_oscillator(samples, 0.09, duration * 0.83, root * 1.5,
                           root * sweep * 1.5, 0.13, "triangle", rng)
    else:
        # Falling, rough-edged tones and filtered noise give Destroy a heavier bite.
        shape = "saw" if name in ("planet-destroy", "avatar-hit") else "square"
        add_oscillator(samples, 0.0, duration, root, root * sweep, 0.27,
                       shape, rng)
        add_oscillator(samples, 0.0, duration * 0.82, root * 0.5,
                       root * sweep * 0.42, 0.24, "sine", rng)
        add_oscillator(samples, 0.012, duration * 0.62, root * 1.47,
                       root * sweep * 1.12, 0.12, "saw", rng)

    add_noise(samples, noise_amount * rng.uniform(0.82, 1.18), rng)

    peak = max((abs(value) for value in samples), default=0.0)
    gain = min(1.0, 0.88 / peak) if peak else 1.0
    pcm = bytearray()
    for value in samples:
        value = max(-1.0, min(1.0, value * gain))
        pcm.extend(struct.pack("<h", int(value * 32767)))

    destination = OUTPUT_ROOT / role / f"{name}.wav"
    destination.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(destination), "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(SAMPLE_RATE)
        audio.writeframes(pcm)
    return destination


def main():
    global OUTPUT_ROOT
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variations", type=int, default=3,
                        help="number of randomized takes per sound (default: 3)")
    parser.add_argument("--seed", type=int, default=None,
                        help="optional seed for a repeatable set")
    parser.add_argument("--output", type=Path, default=OUTPUT_ROOT,
                        help="output directory (default: falling/audio/generated)")
    args = parser.parse_args()
    if args.variations < 1 or args.variations > 100:
        parser.error("--variations must be between 1 and 100")

    OUTPUT_ROOT = args.output
    seed = args.seed if args.seed is not None else random.SystemRandom().randrange(2**32)
    rng = random.Random(seed)
    count = 0
    for role, sounds in (("create", CREATE_SOUNDS), ("destroy", DESTROY_SOUNDS)):
        for name, settings in sounds.items():
            for variation in range(1, args.variations + 1):
                path = synthesize(role, f"{name}-{variation:02d}", settings, rng)
                count += 1
                print(path)
    print(f"Generated {count} sounds · seed {seed}")


if __name__ == "__main__":
    main()
