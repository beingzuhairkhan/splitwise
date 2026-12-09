import math
import os
import struct
import wave

OUT = os.path.join(os.path.dirname(__file__), "..", "apps", "mobile", "assets", "sounds")
RATE = 44100


def write_wave(filename, notes, duration):
    count = int(RATE * duration)
    frames = bytearray()
    for index in range(count):
        t = index / RATE
        envelope = min(1.0, t * 80) * max(0.0, 1.0 - t / duration) ** 1.5
        sample = 0.0
        for start, frequency, gain, length in notes:
            elapsed = t - start
            if 0 <= elapsed <= length:
                note_envelope = min(1.0, elapsed * 70) * max(0.0, 1.0 - elapsed / length) ** 1.4
                sample += math.sin(2 * math.pi * frequency * elapsed) * gain * note_envelope
        value = max(-1.0, min(1.0, sample * envelope))
        frames.extend(struct.pack("<h", int(value * 32767)))

    destination = os.path.join(OUT, filename)
    with wave.open(destination, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes(frames)


os.makedirs(OUT, exist_ok=True)
write_wave("button-tap.wav", [(0, 760, 0.35, 0.075)], 0.09)
write_wave(
    "bill-settled.wav",
    [(0, 660, 0.22, 0.22), (0.13, 880, 0.2, 0.26), (0.28, 1100, 0.17, 0.3)],
    0.62,
)
print("Generated original button-tap.wav and bill-settled.wav")
