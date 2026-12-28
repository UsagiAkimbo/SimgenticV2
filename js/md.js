// Simgentic 0.1 — a small, safe Markdown renderer. It builds DOM nodes and only
// ever sets textContent, so text from Claude or a manager can never become markup.

import { scrubSecrets } from './platforms.js';

export function renderMarkdown(src, into) {
  into.textContent = '';
  // 0.4: a key that slipped into text is never shown.
  const lines = scrubSecrets(String(src || '')).replace(/\r/g, '').split('\n');
  let i = 0, list = null, para = [];
  const flushPara = () => { if (para.length) { const p = el('p'); inline(para.join(' '), p); into.append(p); para = []; } };
  const endList = () => { list = null; };
  while (i < lines.length) {
    const ln = lines[i];
    const fence = ln.match(/^```(\w*)/);
    if (fence) {
      flushPara(); endList();
      const code = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
      i++;
      const pre = el('pre'), c = el('code'); c.textContent = code.join('\n'); pre.append(c); into.append(pre);
      continue;
    }
    const h = ln.match(/^(#{1,4})\s+(.*)/);
    if (h) { flushPara(); endList(); const e = el('h' + Math.min(4, h[1].length)); inline(h[2], e); into.append(e); i++; continue; }
    const li = ln.match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
    if (li) {
      flushPara();
      const ordered = /\d/.test(li[1]);
      if (!list || list.ordered !== ordered) { list = el(ordered ? 'ol' : 'ul'); list.ordered = ordered; into.append(list); }
      const item = el('li'); inline(li[2].replace(/^\[( |x)\]\s*/i, m => (m.includes('x') || m.includes('X') ? '☑ ' : '☐ ')), item); list.append(item); i++; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(ln)) {
      flushPara(); endList();
      const t = el('table'); let first = true;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const cells = lines[i].trim().slice(1, -1).split('|').map(s => s.trim());
        if (!cells.every(c => /^:?-{2,}:?$/.test(c))) { const tr = el('tr'); for (const c of cells) { const td = el(first ? 'th' : 'td'); inline(c, td); tr.append(td); } t.append(tr); first = false; }
        i++;
      }
      const wrap = el('div'); wrap.style.overflowX = 'auto'; wrap.append(t); into.append(wrap); continue;
    }
    if (/^\s*$/.test(ln)) { flushPara(); endList(); i++; continue; }
    if (/^>\s?/.test(ln)) { flushPara(); endList(); const q = el('blockquote'); inline(ln.replace(/^>\s?/, ''), q); into.append(q); i++; continue; }
    para.push(ln.trim()); i++;
  }
  flushPara();
  return into;
}

function el(t) { return document.createElement(t); }

// **bold**, *em*, `code`, [text](https://...)
function inline(text, into) {
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)|\*([^*]+)\*|(https:\/\/[^\s)]+))/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) into.append(document.createTextNode(text.slice(last, m.index)));
    if (m[2]) { const b = el('strong'); b.textContent = m[2]; into.append(b); }
    else if (m[3]) { const c = el('code'); c.textContent = m[3]; into.append(c); }
    else if (m[4]) { into.append(link(m[4], m[5])); }
    else if (m[6]) { const e = el('em'); e.textContent = m[6]; into.append(e); }
    else if (m[7]) { into.append(link(m[7], m[7])); }
    last = re.lastIndex;
  }
  if (last < text.length) into.append(document.createTextNode(text.slice(last)));
}
function link(label, href) {
  const a = el('a'); a.textContent = label; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
}
