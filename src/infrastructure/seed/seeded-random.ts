/**
 * Small deterministic pseudo-random generator (mulberry32) so the seed data is
 * reproducible: the same seed and clock always build the same gym.
 * Not suitable for anything security related.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let mixed = this.state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max], both inclusive. */
  integerBetween(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(options: readonly T[]): T {
    return options[Math.floor(this.next() * options.length)];
  }

  pickWeighted<T extends { weight: number }>(options: readonly T[]): T {
    const totalWeight = options.reduce((sum, option) => sum + option.weight, 0);
    let threshold = this.next() * totalWeight;
    for (const option of options) {
      threshold -= option.weight;
      if (threshold < 0) return option;
    }
    return options[options.length - 1];
  }

  /** Random UUID v4 built from this generator (deterministic). */
  uuid(): string {
    const bytes = Array.from({ length: 16 }, () => this.integerBetween(0, 255));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20, 32),
    ].join('-');
  }
}
