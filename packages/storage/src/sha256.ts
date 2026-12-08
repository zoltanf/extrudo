/**
 * SHA-256, the hash attachments are named by (ADR-0061 §1), in two forms.
 *
 * `sha256Hex` is the FIPS 180-4 algorithm in TypeScript: synchronous, and there
 * on every origin (Web Crypto's `crypto.subtle` is only there in secure
 * contexts, not on `http://192.168…`). The synchronous callers use it:
 * `readArchive`'s check of each attachment, the import readers in their
 * workers (the f3d import's `stepFile` in `packages/f3d/src/body-check.ts` and
 * the body files of `map.ts`; the FreeCAD import's `shapes.ts` and
 * `meshes.ts`), and the same readers in the CLI.
 *
 * `sha256HexAsync` is for callers that are asynchronous anyway (amendment of
 * 2026-12-08): Web Crypto's digest where there is one, `sha256Hex` where there
 * isn't. `sha256.test.ts` checks that both give the same hex.
 */

/** The first 32 bits of the fractional parts of the cube roots of the first 64 primes. */
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** A hash as the document and the file names spell it: 64 lower case hex digits. */
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const rotr = (word: number, bits: number) => ((word >>> bits) | (word << (32 - bits))) >>> 0;

/**
 * The SHA-256 of `bytes`, in lower case hex. Pure and synchronous, at about
 * 75 MB/s: a 25 MB file (ADR-0066's limit for one file) holds its thread for
 * about a third of a second, a design's 100 MB for over a second. It runs where
 * Web Crypto isn't there and where a caller must stay synchronous
 * (`readArchive`).
 */
export function sha256Hex(bytes: Uint8Array): string {
  const bitLength = bytes.length * 8;
  // The message, a 0x80 byte, zeros, then the length in bits as 64 big-endian bits.
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const words = new DataView(padded.buffer);
  // Files are far below 2^32 bits (512 MB), but splitting costs nothing.
  words.setUint32(padded.length - 8, Math.floor(bitLength / 0x1_0000_0000));
  words.setUint32(padded.length - 4, bitLength >>> 0);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = words.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const p15 = w[i - 15] as number;
      const p2 = w[i - 2] as number;
      w[i] =
        (w[i - 16] as number) +
        (rotr(p15, 7) ^ rotr(p15, 18) ^ (p15 >>> 3)) +
        (w[i - 7] as number) +
        (rotr(p2, 17) ^ rotr(p2, 19) ^ (p2 >>> 10));
    }
    let a = h[0] as number;
    let b = h[1] as number;
    let c = h[2] as number;
    let d = h[3] as number;
    let e = h[4] as number;
    let f = h[5] as number;
    let g = h[6] as number;
    let hh = h[7] as number;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const t1 = (hh + s1 + ((e & f) ^ (~e & g)) + (K[i] as number) + (w[i] as number)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    const round = [a, b, c, d, e, f, g, hh];
    for (let i = 0; i < 8; i++) h[i] = ((h[i] as number) + (round[i] as number)) >>> 0;
  }
  let out = '';
  for (const word of h) out += word.toString(16).padStart(8, '0');
  return out;
}

/**
 * The same hex as `sha256Hex`, from Web Crypto's digest where `crypto.subtle`
 * exists (ADR-0061, amendment of 2026-12-08). That is about four times faster
 * on the page (Chrome still runs it on the page's thread) and, in Node (the
 * desktop's main process), runs off the thread after copying the bytes.
 * Where there is no `crypto.subtle` (a non-secure origin such as
 * `http://192.168…`) or `digest` throws or rejects, `sha256Hex` runs instead:
 * there is always an answer, never a skipped check. (A view over shared memory
 * is one thing Web Crypto refuses; no caller passes one, so that case is a
 * guard only.)
 *
 * The digest copies the bytes when it is called. The fallback after a
 * rejected digest hashes the bytes as they are after that await, so a caller
 * whose bytes could change meanwhile must pass its own copy: `writeAttachment`
 * does, and writes that same copy.
 */
export async function sha256HexAsync(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const digest = new Uint8Array(
        await subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>),
      );
      let out = '';
      for (const byte of digest) out += byte.toString(16).padStart(2, '0');
      return out;
    } catch {
      // Refused: the TypeScript hash below.
    }
  }
  return sha256Hex(bytes);
}
