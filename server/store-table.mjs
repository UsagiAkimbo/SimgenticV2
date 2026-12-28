// Simgentic 0.5: Azure Table Storage store. Tested against Azurite (Microsoft's
// local emulator). Tables: ids, sessions, tokens, office.
//
//   ids       PartitionKey "id"   RowKey "h:<handle>" | "e:<email hash>" | "a:<account id>"
//   sessions  PartitionKey <account id>  RowKey <sha256 of session secret>
//   tokens    PartitionKey "tok"  RowKey <sha256 of token>
//   office    PartitionKey <account id>  RowKey "<collection>|<doc id>"
//
// Sign-up writes the three ids rows in one entity group transaction, which Table
// Storage commits all or none: a handle or email can only ever be claimed once.

import { TableClient, odata } from '@azure/data-tables';

const CHUNK = 30_000;                 // characters per string property (64 KiB UTF-16 cap)
export const DOC_MAX_CHARS = 400_000; // one office document (entity cap 1 MiB)
const conflict = code => Object.assign(new Error(code), { code });
const status = e => e?.statusCode ?? e?.response?.status ?? e?.status;
const isConflict = e => status(e) === 409 || /EntityAlreadyExists/i.test(e?.code || e?.message || '');
const isGone = e => status(e) === 404 || status(e) === 412;

function pack(obj) {
  const s = JSON.stringify(obj);
  if (s.length > DOC_MAX_CHARS) throw conflict('too_large');
  // Split on code-point boundaries: never between the two halves of a surrogate pair.
  const out = { len: s.length };
  let i = 0, n = 0;
  while (i < s.length || n === 0) {
    let end = Math.min(s.length, i + CHUNK);
    if (end < s.length && /[\ud800-\udbff]/.test(s[end - 1])) end--;
    out['c' + n++] = s.slice(i, end); i = end;
  }
  out.n = n;
  return out;
}
function unpack(e) {
  let s = ''; for (let i = 0; i < (e.n || 0); i++) s += e['c' + i] || '';
  return s ? JSON.parse(s) : null;
}

export function createTableStore({ connectionString, prefix = 'sg', allowInsecure = false }) {
  const opts = { allowInsecureConnection: allowInsecure };
  const t = name => TableClient.fromConnectionString(connectionString, prefix + name, opts);
  const ids = t('ids'), sessions = t('sessions'), tokens = t('tokens'), office = t('office');

  async function* rows(client, filter, select) {
    for await (const e of client.listEntities({ queryOptions: { filter, select } })) yield e;
  }
  async function deleteMany(client, partitionKey, rowKeys) {
    for (let i = 0; i < rowKeys.length; i += 100) {
      const ops = rowKeys.slice(i, i + 100).map(rowKey => ['delete', { partitionKey, rowKey }]);
      try { await client.submitTransaction(ops); }
      catch { for (const [, k] of ops) await client.deleteEntity(k.partitionKey, k.rowKey).catch(() => {}); }
    }
  }

  return {
    kind: 'table',
    async init() {
      for (const c of [ids, sessions, tokens, office]) await c.createTable().catch(e => { if (!isConflict(e)) throw e; });
    },

    async createIdentity({ handle, emailHash, account }) {
      const pk = 'id';
      try {
        await ids.submitTransaction([
          ['create', { partitionKey: pk, rowKey: 'h:' + handle, accountId: account.id, retired: false }],
          ['create', { partitionKey: pk, rowKey: 'e:' + emailHash, accountId: account.id }],
          ['create', { partitionKey: pk, rowKey: 'a:' + account.id, ...pack(account) }],
        ]);
      } catch (e) {
        if (!isConflict(e)) throw e;
        // Which row was already there? (The batch wrote nothing.)
        if (await this.handleOwner(handle)) throw conflict('taken');
        if (await this.emailOwner(emailHash)) throw conflict('email_taken');
        throw conflict('id_taken');
      }
    },
    async handleOwner(handle) {
      try { const e = await ids.getEntity('id', 'h:' + handle); return { accountId: e.accountId, retired: !!e.retired }; }
      catch (e) { if (status(e) === 404) return null; throw e; }
    },
    async emailOwner(hash) {
      try { return (await ids.getEntity('id', 'e:' + hash)).accountId || null; }
      catch (e) { if (status(e) === 404) return null; throw e; }
    },
    async getAccount(id) {
      try { return unpack(await ids.getEntity('id', 'a:' + id)); }
      catch (e) { if (status(e) === 404) return null; throw e; }
    },
    async updateAccount(id, fields) {
      for (let tries = 0; tries < 4; tries++) {
        let ent;
        try { ent = await ids.getEntity('id', 'a:' + id); } catch (e) { if (status(e) === 404) throw conflict('not_found'); throw e; }
        const next = { ...unpack(ent), ...structuredClone(fields) };
        try {
          await ids.updateEntity({ partitionKey: 'id', rowKey: 'a:' + id, ...pack(next) }, 'Replace', { etag: ent.etag });
          return next;
        } catch (e) { if (status(e) !== 412) throw e; }
      }
      throw conflict('busy');
    },
    async deleteAccount(id, emailHash) {
      const a = await this.getAccount(id); if (!a) return;
      const ops = [['delete', { partitionKey: 'id', rowKey: 'a:' + id }],
        ['upsert', { partitionKey: 'id', rowKey: 'h:' + a.handle, accountId: id, retired: true }, 'Replace']];
      if (emailHash && (await this.emailOwner(emailHash)) === id) ops.push(['delete', { partitionKey: 'id', rowKey: 'e:' + emailHash }]);
      await ids.submitTransaction(ops);
      const sk = []; for await (const e of rows(sessions, odata`PartitionKey eq ${id}`, ['RowKey'])) sk.push(e.rowKey);
      await deleteMany(sessions, id, sk);
      const ok = []; for await (const e of rows(office, odata`PartitionKey eq ${id}`, ['RowKey'])) ok.push(e.rowKey);
      await deleteMany(office, id, ok);
      const tk = []; for await (const e of rows(tokens, odata`PartitionKey eq 'tok' and accountId eq ${id}`, ['RowKey'])) tk.push(e.rowKey);
      await deleteMany(tokens, 'tok', tk);
    },

    async putSession(accountId, hash, row) { await sessions.upsertEntity({ partitionKey: accountId, rowKey: hash, ...row }, 'Replace'); },
    async getSession(accountId, hash) {
      try { const e = await sessions.getEntity(accountId, hash); return { expires: e.expires, created: e.created, ua: e.ua }; }
      catch (e) { if (status(e) === 404) return null; throw e; }
    },
    async deleteSession(accountId, hash) { await sessions.deleteEntity(accountId, hash).catch(e => { if (!isGone(e)) throw e; }); },
    async deleteSessions(accountId, exceptHash) {
      const keys = []; for await (const e of rows(sessions, odata`PartitionKey eq ${accountId}`, ['RowKey'])) if (e.rowKey !== exceptHash) keys.push(e.rowKey);
      await deleteMany(sessions, accountId, keys);
    },

    async putToken(hash, row) { await tokens.upsertEntity({ partitionKey: 'tok', rowKey: hash, ...row }, 'Replace'); },
    async takeToken(hash, kind) {
      let e;
      try { e = await tokens.getEntity('tok', hash); } catch (err) { if (status(err) === 404) return null; throw err; }
      if (kind && e.kind !== kind) return null;
      try { await tokens.deleteEntity('tok', hash, { etag: e.etag }); } catch (err) { if (isGone(err)) return null; throw err; }
      return { kind: e.kind, accountId: e.accountId, expires: e.expires, email: e.email };
    },

    async deleteTokens(accountId, kind) {
      const keys = [];
      for await (const e of rows(tokens, odata`PartitionKey eq 'tok' and accountId eq ${accountId}`, ['RowKey', 'kind'])) if (!kind || e.kind === kind) keys.push(e.rowKey);
      await deleteMany(tokens, 'tok', keys);
    },
    async officeIndex(accountId) {
      const out = [];
      for await (const e of rows(office, odata`PartitionKey eq ${accountId}`, ['RowKey', 'len', 'n'])) out.push({ key: e.rowKey, len: +e.len || (+e.n || 1) * CHUNK });
      return out;
    },
    async officeAgents(accountId) {
      // RowKeys "agents|..." only: '}' sorts right after '|'.
      const out = [];
      for await (const e of rows(office, odata`PartitionKey eq ${accountId} and RowKey ge 'agents|' and RowKey lt 'agents}'`)) out.push({ coll: 'agents', id: e.rowKey.slice(7), doc: unpack(e) });
      return out;
    },
    async officeList(accountId) {
      const out = [];
      for await (const e of rows(office, odata`PartitionKey eq ${accountId}`)) {
        const i = e.rowKey.indexOf('|');
        out.push({ coll: e.rowKey.slice(0, i), id: e.rowKey.slice(i + 1), doc: unpack(e) });
      }
      return out;
    },
    async officePut(accountId, coll, id, doc) { await office.upsertEntity({ partitionKey: accountId, rowKey: coll + '|' + id, ...pack(doc) }, 'Replace'); },
    async officeDelete(accountId, coll, id) { await office.deleteEntity(accountId, coll + '|' + id).catch(e => { if (!isGone(e)) throw e; }); },
    async officeClear(accountId) {
      const keys = []; for await (const e of rows(office, odata`PartitionKey eq ${accountId}`, ['RowKey'])) keys.push(e.rowKey);
      await deleteMany(office, accountId, keys);
    },
  };
}
