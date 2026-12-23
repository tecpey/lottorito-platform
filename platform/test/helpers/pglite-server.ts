/**
 * PGlite over a real PostgreSQL wire-protocol socket server.
 *
 * Lets us exercise the REAL pg driver + REAL wire protocol (SESSION
 * AUTHORIZATION, SET ROLE, SET LOCAL, transaction semantics) against an
 * in-process PGlite database — the bridge between PGlite tests (no real
 * server) and a real PostgreSQL instance (owner-gated).
 */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

export interface PgliteServer {
  port: number;
  db: PGlite;
  close: () => Promise<void>;
}

export async function startPgliteServer(db: PGlite): Promise<PgliteServer> {
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 8 });
  await server.start();
  const port = (server as unknown as { port: number }).port;
  return {
    port,
    db,
    close: async () => { await server.stop(); },
  };
}
