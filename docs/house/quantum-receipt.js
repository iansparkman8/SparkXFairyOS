/* Quiet IBM quantum receipt card for Ara House. DRAFT/UNVERIFIED. No tokens. Not for security. */
import { loadQPool, LABEL_IBM, LABEL_CSPRNG, LABEL_DATEHASH } from './ara_qpool.js';

const HONESTY = 'seeded by real IBM quantum hardware; picks are hashed from those seeds; not for security.';
const BACKEND = 'ibm_fez';
const JOB = 'dbm91jt8mdtc73d7h6ng';

const CSS = `
.ah-qreceipt{position:fixed;right:10px;bottom:10px;z-index:6;max-width:min(280px,calc(100vw - 20px));
  padding:8px 10px;border-radius:10px;font:11px/1.35 system-ui,sans-serif;color:#d8d2f0;
  background:rgba(10,8,28,.78);border:1px solid rgba(160,140,220,.28);backdrop-filter:blur(6px);
  pointer-events:none;opacity:.88}
.ah-qreceipt strong{display:block;font-size:11px;font-weight:600;color:#efeaff;margin-bottom:3px}
.ah-qreceipt .ah-qline{opacity:.9;margin:2px 0}
.ah-qreceipt .ah-qhonest{margin-top:5px;color:#ffd27a;font-weight:500}
.ah-qreceipt .ah-qmeta{opacity:.7;font-size:10px;margin-top:4px}
.ah-qreceipt[hidden]{display:none}
@media (max-width:420px){.ah-qreceipt{font-size:10px;right:6px;bottom:6px;max-width:calc(100vw - 12px)}}
`;

export async function mountQuantumReceipt(opts = {}) {
  if (!document.getElementById('ah-qreceipt-css')) {
    const st = document.createElement('style'); st.id = 'ah-qreceipt-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const hide = opts.hide === true || new URLSearchParams(location.search).get('qreceipt') === '0';
  const el = document.createElement('aside');
  el.className = 'ah-qreceipt';
  el.setAttribute('aria-label', 'Quantum seed receipt');
  if (hide) el.hidden = true;

  const poolUrl = opts.poolUrl || new URL('./bit_pool.json', import.meta.url).href;
  const q = await loadQPool(poolUrl);
  const today = (opts.date || new Date().toLocaleString('en-CA', { timeZone: 'America/New_York' }).slice(0, 10));
  let spark = null;
  try { spark = await q.dailySpark(['light', 'smile', 'offer', 'turn', 'calm'], today); } catch (_) {}

  el.innerHTML = [
    '<strong>Quantum seed receipt</strong>',
    `<div class="ah-qline">Backend: <code>${BACKEND}</code> (real hardware)</div>`,
    `<div class="ah-qline">Job: <code>${JOB}</code></div>`,
    `<div class="ah-qhonest">${HONESTY}</div>`,
    `<div class="ah-qmeta">Pool ${q.hasPool ? 'loaded' : 'missing → CSPRNG'}` +
      (spark ? ` · daily spark: ${spark.value} [${spark.source === LABEL_IBM ? 'ibm_fez hash' : spark.source === LABEL_DATEHASH ? 'date hash' : spark.source}]` : '') +
      ` · CHSH/Mermin UNVERIFIED · not smarter chat</div>`,
  ].join('');
  document.body.appendChild(el);

  return {
    el, qpool: q, honesty: HONESTY, backend: BACKEND, job: JOB, spark, hasPool: q.hasPool,
    labels: { LABEL_IBM, LABEL_CSPRNG, LABEL_DATEHASH },
  };
}

export { HONESTY, BACKEND, JOB };
