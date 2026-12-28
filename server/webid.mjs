// Simgentic 0.5: WebID profile documents (W3C WebID 1.0 draft, hash-IRI style).
// Person:  <origin>/id/<handle>#me          (document <origin>/id/<handle>)
// Agent:   <origin>/id/<handle>/agents/<id>#me
// Agents are linked with W3C PROV-O: prov:SoftwareAgent, prov:actedOnBehalfOf.
// The email address never appears here.

import { profileUrl, clean } from './accounts.mjs';

const PREFIXES = `@prefix foaf: <http://xmlns.com/foaf/0.1/> .
@prefix schema: <http://schema.org/> .
@prefix dct: <http://purl.org/dc/terms/> .
@prefix prov: <http://www.w3.org/ns/prov#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
`;
// Turtle string literal (long strings not needed: escape everything special).
const lit = s => '"' + String(s ?? '').replace(/[\\"\n\r\t]/g, c => ({ '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c])) + '"';
const iri = u => '<' + String(u).replace(/[<>"{}|^`\\\s]/g, c => encodeURIComponent(c)) + '>';

export const AGENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export function teamOf(officeRows) {
  return officeRows.filter(r => r.coll === 'agents' && r.doc && !r.doc.movedOut && AGENT_ID_RE.test(r.id))
    .map(r => ({ id: r.id, name: clean(r.doc.name || r.id).slice(0, 60) || r.id, role: clean(r.doc.role).slice(0, 40), job: clean(r.doc.job).slice(0, 200) }))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 50);
}
export const agentDocUrl = (handle, agentId, cfg) => `${profileUrl(handle, cfg)}/agents/${encodeURIComponent(agentId)}`;

export function personTurtle(a, team, cfg) {
  const doc = profileUrl(a.handle, cfg), me = doc + '#me';
  let t = PREFIXES + `
${iri(doc)} a foaf:PersonalProfileDocument ;
  foaf:maker ${iri(me)} ;
  foaf:primaryTopic ${iri(me)} .

${iri(me)} a foaf:Person, foaf:Agent, schema:Person ;
  foaf:name ${lit(a.displayName)} ;
  foaf:nick ${lit(a.handle)} ;
  schema:identifier ${lit(a.handle)} ;
  dct:created ${lit(a.createdAt)}^^xsd:dateTime`;
  if (a.bio) t += ` ;\n  schema:description ${lit(a.bio)}`;
  t += ' .\n';
  for (const ag of team || []) t += '\n' + agentTriples(a, ag, cfg);
  return t;
}
function agentTriples(a, ag, cfg) {
  const me = agentDocUrl(a.handle, ag.id, cfg) + '#me';
  let t = `${iri(me)} a foaf:Agent, prov:SoftwareAgent ;
  foaf:name ${lit(ag.name)} ;
  prov:actedOnBehalfOf ${iri(profileUrl(a.handle, cfg) + '#me')}`;
  if (ag.role) t += ` ;\n  schema:roleName ${lit(ag.role)}`;
  if (ag.job) t += ` ;\n  schema:description ${lit(ag.job)}`;
  return t + ' .\n';
}
export function agentTurtle(a, ag, cfg) {
  const doc = agentDocUrl(a.handle, ag.id, cfg);
  return PREFIXES + `
${iri(doc)} a foaf:PersonalProfileDocument ;
  foaf:primaryTopic ${iri(doc + '#me')} .

` + agentTriples(a, ag, cfg);
}

const CONTEXT = { foaf: 'http://xmlns.com/foaf/0.1/', schema: 'http://schema.org/', dct: 'http://purl.org/dc/terms/', prov: 'http://www.w3.org/ns/prov#', xsd: 'http://www.w3.org/2001/XMLSchema#' };
function agentNode(a, ag, cfg) {
  const n = { '@id': agentDocUrl(a.handle, ag.id, cfg) + '#me', '@type': ['foaf:Agent', 'prov:SoftwareAgent'], 'foaf:name': ag.name, 'prov:actedOnBehalfOf': { '@id': profileUrl(a.handle, cfg) + '#me' } };
  if (ag.role) n['schema:roleName'] = ag.role;
  if (ag.job) n['schema:description'] = ag.job;
  return n;
}
export function personJsonLd(a, team, cfg) {
  const doc = profileUrl(a.handle, cfg), me = doc + '#me';
  const person = { '@id': me, '@type': ['foaf:Person', 'foaf:Agent', 'schema:Person'], 'foaf:name': a.displayName, 'foaf:nick': a.handle, 'schema:identifier': a.handle, 'dct:created': { '@value': a.createdAt, '@type': 'xsd:dateTime' } };
  if (a.bio) person['schema:description'] = a.bio;
  return { '@context': CONTEXT, '@graph': [{ '@id': doc, '@type': 'foaf:PersonalProfileDocument', 'foaf:maker': { '@id': me }, 'foaf:primaryTopic': { '@id': me } }, person, ...(team || []).map(ag => agentNode(a, ag, cfg))] };
}
export function agentJsonLd(a, ag, cfg) {
  const doc = agentDocUrl(a.handle, ag.id, cfg);
  return { '@context': CONTEXT, '@graph': [{ '@id': doc, '@type': 'foaf:PersonalProfileDocument', 'foaf:primaryTopic': { '@id': doc + '#me' } }, agentNode(a, ag, cfg)] };
}

/** Pick a format from the Accept header: 'turtle' | 'jsonld' | 'html'. Default Turtle. */
export function pickFormat(accept = '') {
  const items = String(accept).split(',').map(s => {
    const [type, ...params] = s.trim().toLowerCase().split(';');
    const q = params.map(p => p.trim()).find(p => p.startsWith('q='));
    return { type: type.trim(), q: q ? Math.max(0, Math.min(1, parseFloat(q.slice(2)) || 0)) : 1 };
  }).filter(x => x.type && x.q > 0);
  const score = t => Math.max(0, ...items.filter(i => i.type === t).map(i => i.q));
  const html = Math.max(score('text/html'), score('application/xhtml+xml'));
  const ttl = score('text/turtle'), jld = Math.max(score('application/ld+json'), score('application/json'));
  if (!items.length) return 'turtle';
  const best = Math.max(html, ttl, jld);
  if (best === 0) return items.some(i => i.type === '*/*' || i.type === 'text/*') ? 'turtle' : 'turtle';
  if (ttl === best) return 'turtle';
  if (jld === best) return 'jsonld';
  return 'html';
}
