export class SampleRingBuffer {
  private readonly values: Float32Array;
  private readonly timestamps: Float64Array;
  private writeIndex = 0;
  private count = 0;
  private fallback = 0;

  constructor(private readonly capacity: number) {
    if (capacity <= 0) {
      throw new Error("Ring buffer capacity must be positive");
    }
    this.values = new Float32Array(capacity);
    this.timestamps = new Float64Array(capacity);
    this.values.fill(Number.NaN);
    this.timestamps.fill(0);
  }

  push(timestamp: number, value: number | null | undefined) {
    this.timestamps[this.writeIndex] = timestamp;
    if (value == null || Number.isNaN(value)) {
      this.values[this.writeIndex] = Number.NaN;
    } else {
      this.values[this.writeIndex] = value;
      this.fallback = value;
    }
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  ingestSeries(series: ArrayLike<number>, startTimestamp: number, sampleRate: number) {
    const stepMs = sampleRate > 0 ? 1000 / sampleRate : 0;
    const available = Math.min(series.length, this.capacity);
    this.writeIndex = 0;
    this.count = 0;
    if (available === 0) {
      return;
    }
    const offset = series.length - available;
    for (let index = 0; index < available; index += 1) {
      const value = series[offset + index];
      const timestamp = startTimestamp + index * stepMs;
      this.push(timestamp, Number.isFinite(value) ? value : null);
    }
  }

  fill(target: Float32Array, fallback = this.fallback) {
    if (target.length !== this.capacity) {
      throw new Error("Target length must match ring capacity");
    }
    const safeFallback = Number.isFinite(fallback) ? fallback : 0;
    target.fill(safeFallback);
    if (this.count === 0) {
      return;
    }
    const startIndex = (this.writeIndex - this.count + this.capacity) % this.capacity;
    for (let index = 0; index < this.count; index += 1) {
      const sourceIndex = (startIndex + index) % this.capacity;
      const value = this.values[sourceIndex];
      const targetIndex = target.length - this.count + index;
      target[targetIndex] = Number.isFinite(value) ? value : safeFallback;
    }
  }

  latestTimestamp(): number | null {
    if (this.count === 0) {
      return null;
    }
    const index = (this.writeIndex - 1 + this.capacity) % this.capacity;
    return this.timestamps[index];
  }

  oldestTimestamp(): number | null {
    if (this.count === 0) {
      return null;
    }
    const index = (this.writeIndex - this.count + this.capacity) % this.capacity;
    return this.timestamps[index];
  }

  setFallback(value: number) {
    if (Number.isFinite(value)) {
      this.fallback = value;
    }
  }

  size(): number {
    return this.count;
  }

  clear() {
    this.writeIndex = 0;
    this.count = 0;
    this.values.fill(Number.NaN);
    this.timestamps.fill(0);
  }
}
