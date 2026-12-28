#!/usr/bin/env node
// Simgentic 0.5 public server.
//   PUBLIC_ORIGIN=http://localhost:8080 STORE=memory node server/server.mjs
// Settings: docs/azure-setup.md. Nothing here creates anything on Azure.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, configFromEnv } from './app.mjs';
import { createMemoryStore } from './store-memory.mjs';
import { createTableStore } from './store-table.mjs';

const env = process.env;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = configFromEnv(env, root);

let store;
if (env.STORE === 'memory') store = createMemoryStore();
else {
  const cs = env.TABLES_CONNECTION_STRING;
  if (!cs) throw new Error('Set TABLES_CONNECTION_STRING (or STORE=memory for a quick local run that forgets everything).');
  store = createTableStore({ connectionString: cs, prefix: env.TABLES_PREFIX || 'sg', allowInsecure: /UseDevelopmentStorage|127\.0\.0\.1|localhost/.test(cs) });
}
if (cfg.mailMode === 'acs' && (!cfg.acsConnectionString || !cfg.mailFrom)) throw new Error('MAIL_MODE=acs needs ACS_CONNECTION_STRING and MAIL_FROM.');
// The pepper is part of every email lookup: set it once, before the first sign-up, and never change it.
if (store.kind !== 'memory' && cfg.emailPepper.length < 32) throw new Error('Set EMAIL_PEPPER to a random value of 32 or more characters before the first sign-up, and never change it.');
if (!cfg.emailPepper) console.warn('EMAIL_PEPPER is not set (fine for a memory store that forgets everything).');

await store.init();
const { server } = createApp({ cfg, store });
const port = +env.PORT || 8080;
server().listen(port, env.HOST || '0.0.0.0', () => {
  console.log(`Simgentic ${cfg.origin} listening on ${port} (store: ${store.kind}, mail: ${cfg.mailMode}, relay accounts: ${cfg.relayAccounts.size})`);
});
