// Simgentic 0.5: rate limits, counted in this process's memory (right for one
// App Service instance; scaling out needs a shared counter).

export function createLimiter(now = () => Date.now()) {
  const hits = new Map(); // key -> array of timestamps (ms)
  let sweepAt = now() + 60_000;
  function sweep(t) {
    if (t < sweepAt) return;
    sweepAt = t + 60_000;
    for (const [k, v] of hits) { const keep = v.filter(x => x > t - 86_400_000); if (keep.length) hits.set(k, keep); else hits.delete(k); }
  }
  return {
    /** Count a hit. Returns { ok, retryAfter } (seconds). */
    hit(key, limit, windowMs) {
      const t = now(); sweep(t);
      const arr = (hits.get(key) || []).filter(x => x > t - windowMs);
      if (arr.length >= limit) { hits.set(key, arr); return { ok: false, retryAfter: Math.max(1, Math.ceil((arr[0] + windowMs - t) / 1000)) }; }
      arr.push(t); hits.set(key, arr); return { ok: true, retryAfter: 0 };
    },
    /** Look without counting. */
    peek(key, limit, windowMs) {
      const t = now(); const arr = (hits.get(key) || []).filter(x => x > t - windowMs);
      return arr.length >= limit ? { ok: false, retryAfter: Math.max(1, Math.ceil((arr[0] + windowMs - t) / 1000)) } : { ok: true, retryAfter: 0 };
    },
    clear(key) { hits.delete(key); },
  };
}

export const LIMITS = {
  signupIp: [5, 3_600_000],
  signinIp: [10, 60_000],
  signinFail: [5, 900_000],       // wrong passwords per account
  handleIp: [60, 60_000],         // availability checks
  mailAccount: [3, 3_600_000],    // verify and reset links
  mailIp: [10, 3_600_000],
  forgotIp: [5, 3_600_000],
  officeAccount: [600, 60_000],
  apiIp: [300, 60_000],           // everything else under /api
  relayAccount: [200, 86_400_000],
  profileIp: [120, 60_000],
};
