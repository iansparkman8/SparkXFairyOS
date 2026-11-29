/*
 * ara_qpool.js — DRAFT / UNVERIFIED. Published nowhere.
 * NOT FOR SECURITY. Never use for keys, auth, tokens, passwords or cryptography.
 * UI randomness only: mood loop, idle gesture, daily spark.
 *
 * Source pool: bit_pool.json (8 SHA-256 seeds derived from Bell-pair counts of
 * IBM ibm_fez job dbm91jt8mdtc73d7h6ng). The seeds are expanded in counter mode:
 *   block = SHA-256(seed_i || "ara-qpool" || uint32be(counter))
 * Each seed yields at most BLOCKS_PER_SEED blocks; once all are used the pool is
 * "exhausted" and draws fall back to crypto.getRandomValues (label 'browser CSPRNG').
 * Honesty: the hardware only supplied seed material (1024 shots); everything after
 * is a deterministic hash expansion, not fresh quantum randomness per pick.
 * dailySpark is deterministic per date: SHA-256(seed_0 || "daily:" || dateStr); it does
 * not consume the pool. With no pool it uses SHA-256("daily:"+dateStr) and is labelled
 * 'date hash (no pool)', because a CSPRNG cannot be deterministic per day.
 * Dependency-free; needs globalThis.crypto (browsers, Node >= 19).
 */
export const LABEL_IBM = 'IBM ibm_fez real hardware (job dbm91jt8mdtc73d7h6ng)';
export const LABEL_CSPRNG = 'browser CSPRNG';
export const LABEL_DATEHASH = 'date hash (no pool)';
export const MOODS = ['light', 'smile', 'offer', 'turn', 'calm'];
export const BLOCKS_PER_SEED = 256; // 8 seeds * 256 * 32 B = 64 KiB of draws

const enc = new TextEncoder();
const hex2u8 = h => new Uint8Array(h.match(/../g).map(b => parseInt(b, 16)));
const sha256 = async u8 => new Uint8Array(await crypto.subtle.digest('SHA-256', u8));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const be32 = n => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

function validPool(p) {
  return p && p.kind === 'ara_ibm_bit_pool' && p.job_id === 'dbm91jt8mdtc73d7h6ng' &&
    Array.isArray(p.seeds_hex) && p.seeds_hex.length > 0 && p.seeds_hex.every(s => /^[0-9a-f]{64}$/i.test(s));
}

export function createQPool(pool, { blocksPerSeed = BLOCKS_PER_SEED } = {}) {
  const seeds = validPool(pool) ? pool.seeds_hex.map(hex2u8) : [];
  const tag = enc.encode('ara-qpool');
  let seedIdx = 0, ctr = 0, buf = new Uint8Array(0), off = 0;

  async function poolBytes(n) { // returns Uint8Array(n) or null if exhausted
    const out = new Uint8Array(n); let k = 0;
    while (k < n) {
      if (off >= buf.length) {
        if (seedIdx >= seeds.length) return null;
        buf = await sha256(cat(seeds[seedIdx], tag, be32(ctr))); off = 0;
        if (++ctr >= blocksPerSeed) { ctr = 0; seedIdx++; }
      }
      out[k++] = buf[off++];
    }
    return out;
  }
  async function u32() {
    const b = await poolBytes(4);
    if (b) return { v: ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0, source: LABEL_IBM };
    return { v: crypto.getRandomValues(new Uint32Array(1))[0], source: LABEL_CSPRNG };
  }
  async function pickIndex(n) { // rejection sampling -> unbiased
    const lim = Math.floor(0x100000000 / n) * n; let r, src;
    do { ({ v: r, source: src } = await u32()); } while (r >= lim);
    return { index: r % n, source: src };
  }
  async function pick(list, kind) {
    if (!Array.isArray(list) || !list.length) throw new Error('list must be a non-empty array');
    const { index, source } = await pickIndex(list.length);
    return { kind, value: list[index], index, source, security: 'NOT FOR SECURITY' };
  }
  return {
    hasPool: seeds.length > 0,
    pickMood: (list = MOODS) => pick(list, 'mood'),
    pickIdle: list => pick(list, 'idle'),
    async dailySpark(list, dateStr) {
      if (!Array.isArray(list) || !list.length) throw new Error('list must be a non-empty array');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) throw new Error('dateStr must be YYYY-MM-DD');
      const base = seeds.length ? seeds[0] : new Uint8Array(0);
      for (let c = 0; ; c++) { // deterministic rejection over counter
        const h = await sha256(cat(base, enc.encode('daily:' + dateStr), be32(c)));
        const r = ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
        if (r < Math.floor(0x100000000 / list.length) * list.length) {
          const index = r % list.length;
          return { kind: 'daily', date: dateStr, value: list[index], index,
            source: seeds.length ? LABEL_IBM : LABEL_DATEHASH, security: 'NOT FOR SECURITY' };
        }
      }
    },
  };
}

/** Browser helper: fetch the pool JSON; on any failure return a CSPRNG-only pool. */
export async function loadQPool(url = './bit_pool.json', opts) {
  try { const r = await fetch(url); return createQPool(r.ok ? await r.json() : null, opts); }
  catch { return createQPool(null, opts); }
}
