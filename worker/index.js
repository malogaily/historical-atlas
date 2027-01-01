// The one piece of code that runs on Cloudflare: it receives "Report a mistake" and emails it to the
// atlas's owner. Everything else is plain files (wrangler.jsonc sends only /api/* here first).
//
//   GET  /api/report   { on: true } when reports can be emailed, else the page offers GitHub instead
//   POST /api/report   the report as JSON; { ok: true } once the email has been handed over
//
// The owner's address is the secret REPORT_TO, kept in Cloudflare and never in this public project.
// Nothing is stored, and the reader's internet address is used only to count reports per minute.

const FROM = { email: 'reports@atlasthroughtime.com', name: 'Atlas through Time' };
// what a report may hold, and how long each part may be (the form sets the same limits)
const LIMITS = { text: 3000, source: 500, kind: 200, what: 300, year: 200, link: 1000, lang: 10 };

const answer = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const oneLine = (s) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/report') return env.ASSETS.fetch(request);
    if (request.method === 'GET') return answer(200, { on: Boolean(env.REPORT_TO && env.EMAIL) });
    if (request.method !== 'POST') return answer(405, { error: 'method' });
    if (!env.REPORT_TO || !env.EMAIL) return answer(503, { error: 'off' });
    // only from the atlas's own pages
    if (request.headers.get('Origin') !== url.origin) return answer(403, { error: 'origin' });
    if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) return answer(415, { error: 'type' });

    // per reader first, so that one person cannot use up everybody's share
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await env.PER_READER.limit({ key: ip })).success || !(await env.ALL_READERS.limit({ key: 'all' })).success) {
      return answer(429, { error: 'many' });
    }

    const r = await read(request, url);
    if (!r) return answer(400, { error: 'report' });
    try {
      await env.EMAIL.send({
        to: env.REPORT_TO,
        from: FROM,
        subject: `Mistake: ${r.what} (${r.year})`.slice(0, 200),
        text: [
          r.text, '',
          `Source: ${r.source || 'none given'}`,
          `Card: ${r.kind} — ${r.what}`,
          `Year: ${r.year}`,
          `Language: ${r.lang}`,
          `Link: ${r.link}`,
        ].join('\n'),
      });
    } catch (e) {
      console.error('report not sent:', e.code, e.message); // seen in the Worker's logs
      return answer(502, { error: 'email' });
    }
    return answer(200, { ok: true });
  },
};

/** The report in the request, checked and trimmed; null if it is not one the form could have sent. */
async function read(request, url) {
  let d;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return null;
    d = JSON.parse(raw);
  } catch { return null; }
  if (!d || typeof d !== 'object' || d.extra) return null; // extra: a field readers do not see, which robots fill in
  const r = {};
  for (const [k, max] of Object.entries(LIMITS)) {
    const v = d[k] ?? '';
    if (typeof v !== 'string' || v.length > max) return null;
    r[k] = k === 'text' ? v.trim() : oneLine(v);
  }
  if (!r.text || !r.what || !r.link.startsWith(`${url.origin}/`)) return null;
  return r;
}
