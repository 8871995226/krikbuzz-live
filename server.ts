import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createGeminiAiService } from './server/ai.ts';
import { createApiApp } from './server/app.ts';
import { KrikbuzzDb } from './server/db.ts';
import { MatchSimulator } from './server/simulator.ts';
import { MatchWsHub } from './server/wsHub.ts';

async function main() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  const db = new KrikbuzzDb();
  const ai = createGeminiAiService();

  // Create HTTP server first so WebSocket upgrades attach to the exact same port
  const httpServer = http.createServer();
  const wsHub = new MatchWsHub(httpServer, db);
  const simulator = new MatchSimulator({
    db,
    wsHub,
    ai,
  });

  const app = createApiApp({ db, wsHub, simulator, ai });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.on('request', app);

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Krikbuzz Live listening on http://localhost:${port}`);
    simulator.start();
  });

  const shutdown = () => {
    simulator.stop();
    wsHub.close();
    httpServer.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start Krikbuzz Live server:', err);
  process.exit(1);
});
