import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHA256_PATTERN, sha256Hex, sha256HexAsync } from './sha256';

/** The reference implementation's answer, for the same bytes. */
async function webCrypto(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('sha256Hex', () => {
  it('hashes the empty input and the published test vector', async () => {
    expect(sha256Hex(new Uint8Array())).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    // FIPS 180-4: "abc"
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('agrees with Web Crypto around every padding boundary', async () => {
    for (const length of [0, 1, 2, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 1000, 4096]) {
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i++) bytes[i] = (i * 37 + 11) % 256;
      expect(sha256Hex(bytes)).toBe(await webCrypto(bytes));
    }
  });

  it('reads a byte view that starts inside a buffer', async () => {
    const backing = new Uint8Array([0, 1, 2, 3, 250, 251, 252]);
    expect(sha256Hex(backing.subarray(2, 5))).toBe(await webCrypto(backing.subarray(2, 5)));
  });

  it('names hashes the way the document spells them', () => {
    expect(SHA256_PATTERN.test(sha256Hex(new Uint8Array([1, 2, 3])))).toBe(true);
    expect(SHA256_PATTERN.test(sha256Hex(new Uint8Array([1, 2, 3])).toUpperCase())).toBe(false);
    expect(SHA256_PATTERN.test('abc')).toBe(false);
  });
});

/** Deterministic bytes: a small linear congruential generator from `seed`. */
function seeded(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let x = seed >>> 0;
  for (let i = 0; i < length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    bytes[i] = x >>> 24;
  }
  return bytes;
}

/** Runs `body` with `crypto` replaced by `stand` (undefined: no Web Crypto at all). */
async function withCrypto<T>(stand: unknown, body: () => Promise<T>): Promise<T> {
  vi.stubGlobal('crypto', stand);
  try {
    return await body();
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('sha256HexAsync (ADR-0061, amendment of 2026-12-08)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('takes the native digest and agrees with the TypeScript hash on every size', async () => {
    const digest = vi.spyOn(crypto.subtle, 'digest');
    const lengths = [0, 1, 55, 56, 63, 64, 65, 119, 120, 3 * 1024 * 1024 + 7];
    for (let seed = 1; seed <= 24; seed++) lengths.push(seeded(1, seed)[0] as number);
    for (let seed = 1; seed <= 8; seed++)
      lengths.push((seeded(4, seed * 7).reduce((a, b) => a * 256 + b, 0) % 200_000) + 1);
    for (const [i, length] of lengths.entries()) {
      const bytes = seeded(length, i + 1);
      expect(await sha256HexAsync(bytes), `${length} bytes`).toBe(sha256Hex(bytes));
    }
    // Every one of them went through Web Crypto and its answer resolved (a
    // rejected digest would have fallen back to the same hex unseen).
    expect(digest).toHaveBeenCalledTimes(lengths.length);
    for (const result of digest.mock.results) {
      expect(result.type).toBe('return');
      await expect(result.value).resolves.toBeInstanceOf(ArrayBuffer);
    }
  });

  it('returns what the native digest answers', async () => {
    // A digest that answers 00 01 02 … 1f: that, spelled in hex, is what comes out.
    const answer = Uint8Array.from({ length: 32 }, (_, i) => i);
    const digest = vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(answer.buffer);
    expect(await sha256HexAsync(new Uint8Array([1, 2, 3]))).toBe(
      '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
    );
    expect(digest).toHaveBeenCalledOnce();
  });

  it('hashes only the bytes of a view that starts inside a larger buffer', async () => {
    const backing = seeded(4096, 99);
    const view = backing.subarray(1000, 1000 + 333);
    expect(view.byteOffset).not.toBe(0);
    const own = await sha256HexAsync(view);
    expect(own).toBe(sha256Hex(view.slice()));
    expect(own).not.toBe(sha256Hex(backing));
  });

  it('falls back to the TypeScript hash where there is no crypto.subtle', async () => {
    const bytes = seeded(70_000, 3);
    // A non-secure origin: `crypto` without `subtle`; some workers: no `crypto` at all.
    for (const stand of [{ getRandomValues: crypto.getRandomValues.bind(crypto) }, undefined]) {
      expect(await withCrypto(stand, () => sha256HexAsync(bytes))).toBe(sha256Hex(bytes));
    }
  });

  it('falls back when the digest rejects or throws', async () => {
    const bytes = seeded(5000, 4);
    const rejects = { subtle: { digest: () => Promise.reject(new TypeError('shared memory')) } };
    const throws = {
      subtle: {
        digest: () => {
          throw new TypeError('not allowed');
        },
      },
    };
    for (const stand of [rejects, throws]) {
      expect(await withCrypto(stand, () => sha256HexAsync(bytes))).toBe(sha256Hex(bytes));
    }
  });

  it('hashes a view over shared memory, which Web Crypto refuses, with the TypeScript hash', async () => {
    const digest = vi.spyOn(crypto.subtle, 'digest');
    const shared = new Uint8Array(new SharedArrayBuffer(300));
    shared.set(seeded(300, 5));
    expect(await sha256HexAsync(shared)).toBe(sha256Hex(shared.slice()));
    // Web Crypto was asked and refused, so the answer is the fallback's.
    expect(digest).toHaveBeenCalledOnce();
    await expect(digest.mock.results[0]?.value).rejects.toThrow(TypeError);
  });
});
