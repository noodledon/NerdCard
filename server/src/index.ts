import colyseus from 'colyseus';
import http from 'http';
import { appConfig } from './app.config.js';

const { Server } = colyseus as unknown as { Server: new (opts?: Record<string, unknown>) => { listen: (port: number) => void } };

const envPort = Number.parseInt(process.env.COLYSEUS_PORT ?? '', 10);
const PORT = Number.isNaN(envPort) ? 2567 : envPort;
const server = http.createServer();
const { listen } = appConfig(server);

listen(PORT);

console.log(`NerdiClash server listening on :${PORT}`);
