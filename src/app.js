// Cats vs Dogs voting app.
const os = require('os');
const express = require('express');
const client = require('prom-client');
const { ANIMALS } = require('./store');

function config() {
  return {
    version: process.env.APP_VERSION || 'dev',
    title: process.env.APP_TITLE || 'Cats vs Dogs',
    theme: process.env.THEME_COLOR || '#4f46e5',
    environment: process.env.APP_ENV || 'local',
    dbUser: process.env.DB_USERNAME || '',
    dbPasswordSet: Boolean(process.env.DB_PASSWORD),
  };
}

function createApp(store) {
  const app = express();
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
  const httpRequests = new client.Counter({
    name: 'http_requests_total',
    help: 'Total HTTP requests',
    labelNames: ['method', 'route', 'status'],
    registers: [registry],
  });
  const votesTotal = new client.Counter({
    name: 'catsdogs_votes_total',
    help: 'Votes cast',
    labelNames: ['animal'],
    registers: [registry],
  });

  app.use(express.urlencoded({ extended: false }));
  app.use((req, res, next) => {
    res.on('finish', () => {
      const route = req.route ? req.route.path : 'unmatched';
      httpRequests.inc({ method: req.method, route, status: res.statusCode });
    });
    next();
  });

  app.get('/', async (req, res, next) => {
    try {
      const c = await store.counts();
      res.type('html').send(page(config(), c));
    } catch (e) {
      next(e);
    }
  });

  app.post('/vote/:animal', async (req, res, next) => {
    const { animal } = req.params;
    if (!ANIMALS.includes(animal)) return res.status(400).json({ error: 'vote for cats or dogs' });
    try {
      await store.vote(animal);
      votesTotal.inc({ animal });
      if (req.accepts(['html', 'json']) === 'html') return res.redirect('/');
      res.status(201).json({ ok: true, animal });
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/votes', async (req, res, next) => {
    try {
      res.json({ ...(await store.counts()), pod: os.hostname(), version: config().version });
    } catch (e) {
      next(e);
    }
  });

  app.post('/admin/cleanup', async (req, res, next) => {
    const minutes = Number(req.query.olderThanMinutes || 60);
    try {
      const removed = await store.cleanup(minutes * 60 * 1000);
      res.json({ removed, olderThanMinutes: minutes });
    } catch (e) {
      next(e);
    }
  });

  // Burns CPU for N seconds - used to simulate a resource problem for monitoring.
  app.get('/stress', (req, res) => {
    const seconds = Math.min(Number(req.query.seconds || 30), 300);
    const end = Date.now() + seconds * 1000;
    const burn = () => {
      const sliceEnd = Date.now() + 200;
      while (Date.now() < sliceEnd) Math.sqrt(Math.random());
      if (Date.now() < end) setImmediate(burn);
    };
    burn();
    res.json({ stressing: true, seconds, pod: os.hostname() });
  });

  app.get('/health', (req, res) => res.json({ status: 'ok', version: config().version }));
  app.get('/ready', async (req, res) => {
    try {
      await store.ping();
      res.json({ ready: true, store: store.kind });
    } catch (e) {
      res.status(503).json({ ready: false, error: e.message });
    }
  });
  app.get('/metrics', async (req, res) => {
    res.set('Content-Type', registry.contentType);
    res.end(await registry.metrics());
  });

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  });
  return app;
}

function page(cfg, c) {
  const total = c.cats + c.dogs;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 50);
  const leader = c.cats === c.dogs ? "It's a tie!" : `${c.cats > c.dogs ? 'Cats' : 'Dogs'} are winning!`;
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${cfg.title}</title>
<style>
  body{font-family:system-ui,sans-serif;background:#f5f5f7;margin:0;color:#1f2937}
  header{background:${cfg.theme};color:#fff;padding:18px 32px;display:flex;justify-content:space-between;align-items:center}
  header h1{margin:0;font-size:26px}
  .badge{background:rgba(255,255,255,.2);padding:4px 10px;border-radius:12px;font-size:14px;margin-left:6px}
  main{max-width:760px;margin:40px auto;text-align:center}
  .cards{display:flex;gap:24px;justify-content:center}
  .card{background:#fff;border-radius:14px;padding:28px 40px;box-shadow:0 2px 8px rgba(0,0,0,.08);width:220px}
  .emoji{font-size:72px}.count{font-size:34px;font-weight:700;margin:8px 0}
  button{background:${cfg.theme};color:#fff;border:0;border-radius:8px;padding:10px 26px;font-size:16px;cursor:pointer}
  .leader{margin:0 0 24px;font-size:24px}
  .meta{margin-top:30px;color:#6b7280;font-size:14px;line-height:1.7}
</style></head>
<body>
<header><h1>${cfg.title}</h1><div><span class="badge">v${cfg.version}</span><span class="badge">${cfg.environment}</span></div></header>
<main>
  <h2 class="leader">${leader}</h2>
  <div class="cards">
    <form class="card" method="post" action="/vote/cats"><div class="emoji">🐱</div><div class="count">${c.cats}</div><div>${pct(c.cats)}%</div><br><button>Vote Cats</button></form>
    <form class="card" method="post" action="/vote/dogs"><div class="emoji">🐶</div><div class="count">${c.dogs}</div><div>${pct(c.dogs)}%</div><br><button>Vote Dogs</button></form>
  </div>
  <div class="meta">Served by pod/container <b>${os.hostname()}</b> · total votes ${total}<br>
  DB user: <b>${cfg.dbUser || 'not configured'}</b> · DB password ${cfg.dbPasswordSet ? 'loaded from Secret' : 'not set'}</div>
</main></body></html>`;
}

module.exports = { createApp };
