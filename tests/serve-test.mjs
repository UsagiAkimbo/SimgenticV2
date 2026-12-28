// Starts a test server (memory store) in its own process and prints its address.
// Used by tests/client.mjs so the server never sees the jsdom "browser".
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.mjs';
import { createMemoryStore } from '../server/store-memory.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = createMemoryStore(); await store.init();
// Test only: the first account to sign up may use the server relay (stands in for RELAY_ACCOUNTS).
const relayAccounts = new Set();
const create = store.createIdentity.bind(store);
store.createIdentity = async x => { await create(x); if (!relayAccounts.size) relayAccounts.add(x.account.id); };
const server = http.createServer();
server.listen(0, '127.0.0.1', () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const cfg = { origin: base, root, env: process.env, trustProxy: 'none', relayAccounts, mailMode: 'log', mailPerHour: 1000, emailPepper: 'p', sessionDays: 30, officeMaxDocs: 5000, officeMaxChars: 20_000_000, scrypt: { cost: 12, r: 8, p: 1, keylen: 64 } };
  server.on('request', createApp({ cfg, store, log: { info() {}, warn() {}, error: console.error } }).handle);
  process.stdout.write(base + '\n');
});
