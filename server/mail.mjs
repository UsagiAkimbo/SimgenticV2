// Simgentic 0.5: sending account emails (verify, reset).
// MAIL_MODE=log (default): the link is written to the server log, nothing is sent.
// MAIL_MODE=acs: Azure Communication Services Email (ACS_CONNECTION_STRING,
// MAIL_FROM such as DoNotReply@<your domain>). An Azure managed domain sends only
// 10 emails an hour for the whole subscription, so a public launch needs your
// own domain (docs/accounts-research.md).

export function createMailer(cfg, log = console) {
  if (cfg.mailMode === 'acs') {
    let clientP = null;
    return {
      on: true,
      async send({ to, subject, text, html }) {
        clientP ??= import('@azure/communication-email').then(m => new m.EmailClient(cfg.acsConnectionString));
        const client = await clientP;
        const poller = await client.beginSend({ senderAddress: cfg.mailFrom, recipients: { to: [{ address: to }] }, content: { subject, plainText: text, html } });
        const r = await poller.pollUntilDone();
        if (r?.status && r.status !== 'Succeeded') throw new Error('Email not sent: ' + r.status);
      },
    };
  }
  const sent = [];
  return {
    on: false,
    sent, // tests read the links from here
    async send(m) {
      sent.push(m); if (sent.length > 50) sent.shift();
      // The link carries a one-time token. Only print it where nobody else reads the log.
      if (cfg.mailLog) log.info?.(`[mail:log] to=${m.to.replace(/(?<=.).(?=[^@]*@)/g, '*')} subject="${m.subject}" link=${m.link}`);
    },
  };
}

export function verifyMail(cfg, to, link, name) {
  const text = `Hello,\n\nConfirm this email address for your Simgentic account by opening this link within 24 hours:\n\n${link}\n\nIf you didn't sign up for Simgentic, you can ignore this email.\n`;
  return { to, link, subject: 'Confirm your Simgentic email', text, html: htmlOf(text, link) };
}
export function resetMail(cfg, to, link, name) {
  const text = `Hello,\n\nSomeone asked to reset the password on your Simgentic account. If it was you, choose a new password with this link within 1 hour:\n\n${link}\n\nIf it wasn't you, ignore this email and your password stays the same.\n`;
  return { to, link, subject: 'Reset your Simgentic password', text, html: htmlOf(text, link) };
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function htmlOf(text, link) {
  return `<div style="font:15px/1.5 system-ui,sans-serif;color:#10324a">${esc(text).replace(esc(link), `<a href="${esc(link)}">${esc(link)}</a>`).replace(/\n/g, '<br>')}</div>`;
}
