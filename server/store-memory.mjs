// Simgentic 0.5: in-memory store. Same interface as store-table.mjs; used by the
// tests and for a quick local run. Everything is lost when the process stops.

const conflict = code => Object.assign(new Error(code), { code });
const clone = v => (v === undefined ? undefined : structuredClone(v));

export function createMemoryStore() {
  const ids = new Map();        // 'h:<handle>' | 'e:<hash>' | 'a:<id>' -> row
  const sessions = new Map();   // accountId -> Map(hash -> row)
  const tokens = new Map();     // hash -> row
  const office = new Map();     // accountId -> Map('coll|id' -> doc)

  return {
    kind: 'memory',
    async init() {},
    async createIdentity({ handle, emailHash, account }) {
      if (ids.has('h:' + handle)) throw conflict('taken');
      if (ids.has('e:' + emailHash)) throw conflict('email_taken');
      if (ids.has('a:' + account.id)) throw conflict('id_taken');
      ids.set('h:' + handle, { accountId: account.id });
      ids.set('e:' + emailHash, { accountId: account.id });
      ids.set('a:' + account.id, clone(account));
    },
    async handleOwner(handle) { return clone(ids.get('h:' + handle)) || null; },
    async emailOwner(hash) { return ids.get('e:' + hash)?.accountId || null; },
    async getAccount(id) { return clone(ids.get('a:' + id)) || null; },
    async updateAccount(id, fields) {
      const cur = ids.get('a:' + id); if (!cur) throw conflict('not_found');
      const next = { ...cur, ...clone(fields) }; ids.set('a:' + id, next); return clone(next);
    },
    async deleteAccount(id, emailHash) {
      const a = ids.get('a:' + id); if (!a) return;
      ids.delete('a:' + id);
      if (emailHash && ids.get('e:' + emailHash)?.accountId === id) ids.delete('e:' + emailHash);
      ids.set('h:' + a.handle, { accountId: id, retired: true });
      sessions.delete(id); office.delete(id);
      for (const [k, v] of tokens) if (v.accountId === id) tokens.delete(k);
    },
    async putSession(accountId, hash, row) {
      if (!sessions.has(accountId)) sessions.set(accountId, new Map());
      sessions.get(accountId).set(hash, clone(row));
    },
    async getSession(accountId, hash) { return clone(sessions.get(accountId)?.get(hash)) || null; },
    async deleteSession(accountId, hash) { sessions.get(accountId)?.delete(hash); },
    async deleteSessions(accountId, exceptHash) {
      const m = sessions.get(accountId); if (!m) return;
      for (const k of [...m.keys()]) if (k !== exceptHash) m.delete(k);
    },
    async putToken(hash, row) { tokens.set(hash, clone(row)); },
    async takeToken(hash, kind) { const v = tokens.get(hash); if (!v || (kind && v.kind !== kind)) return null; tokens.delete(hash); return clone(v); },
    async deleteTokens(accountId, kind) { for (const [k, v] of tokens) if (v.accountId === accountId && (!kind || v.kind === kind)) tokens.delete(k); },
    async officeList(accountId) {
      return [...(office.get(accountId) || new Map())].map(([k, doc]) => { const i = k.indexOf('|'); return { coll: k.slice(0, i), id: k.slice(i + 1), doc: clone(doc) }; });
    },
    async officeIndex(accountId) { return [...(office.get(accountId) || new Map())].map(([key, doc]) => ({ key, len: JSON.stringify(doc).length })); },
    async officeAgents(accountId) { return (await this.officeList(accountId)).filter(r => r.coll === 'agents'); },
    async officePut(accountId, coll, id, doc) {
      if (!office.has(accountId)) office.set(accountId, new Map());
      office.get(accountId).set(coll + '|' + id, clone(doc));
    },
    async officeDelete(accountId, coll, id) { office.get(accountId)?.delete(coll + '|' + id); },
    async officeClear(accountId) { office.delete(accountId); },
  };
}
