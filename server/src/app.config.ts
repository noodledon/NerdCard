import colyseus from 'colyseus';
import http from 'http';
import { NerdiClashRoom } from './rooms/NerdiClashRoom.js';
import { JsonBridgeServer } from './json-bridge.js';
import { bridgePort as defaultBridgePort, matchDbPath } from './config.js';
import { MatchStore } from './persistence/match-store.js';

const { Server } = colyseus as unknown as {
  Server: new (opts?: Record<string, unknown>) => {
    define: (name: string, roomClass: typeof NerdiClashRoom, defaultOptions?: Record<string, unknown>) => unknown;
    listen: (port: number) => void;
  };
};

export interface AppConfigOptions {
  /** Port for the JSON bridge WebSocket server. Defaults to BRIDGE_PORT env or 2568. */
  bridgePort?: number;
  /** When false, the bridge is created but does not bind a port (used by tests). */
  startBridge?: boolean;
}

export function appConfig(
  httpServer: http.Server,
  options: AppConfigOptions = {},
): { listen: (port: number) => void; jsonBridge: JsonBridgeServer } {
  const { bridgePort = defaultBridgePort, startBridge = true } = options;

  const server = new Server({});

  // Wave-20/21 persistent match store — one instance shared by both
  // transports so a match records identically whether it was played over
  // Colyseus (:2567) or the JSON bridge (:2568). NERDICARD_DB=off disables
  // persistence entirely (stats requests answer with empty aggregates).
  const matchStore = matchDbPath === 'off' ? undefined : new MatchStore(matchDbPath);
  // define's third arg is defaultOptions — colyseus merges it into the
  // options object onCreate receives (MatchMaker.handleCreateRoom).
  server.define('nerdiclash', NerdiClashRoom, { matchStore });

  const jsonBridge = new JsonBridgeServer(matchStore);
  if (startBridge) {
    jsonBridge.start(bridgePort);
  }

  return { listen: (port: number) => server.listen(port), jsonBridge };
}
