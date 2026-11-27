import fs from "node:fs";
import path from "node:path";
import express from "express";
import type { Request, Response } from "express";
import { createApiRouter } from "./backend.ts";

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(process.cwd(), "dist");
const IS_PRODUCTION =
  process.env.NODE_ENV === "production" && fs.existsSync(DIST_DIR);

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use("/api", createApiRouter());

  if (IS_PRODUCTION) {
    app.use(express.static(DIST_DIR));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Punto Paleta escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Error al iniciar el servidor:", err);
  process.exit(1);
});
