import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import type { NextFunction, Request, Response, Router } from "express";

export interface InventoryItemRecord {
  nombre: string;
  precio: number;
  existencias: number;
}

export interface InventoryApiItem {
  numero: number;
  nombre: string;
  precio: number;
  existencias: number;
  bajo_stock: boolean;
}

interface UserRecord {
  usuario: string;
  passwordHash: string;
}

interface AuthenticatedRequest extends Request {
  usuario?: string;
}

const STOCK_MINIMO = 5;
const TOKEN_TTL_SECONDS = 60 * 60 * 12; // 12 horas
const TOKEN_SECRET =
  process.env.PUNTO_PALETA_SECRET || crypto.randomBytes(32).toString("hex");

const INITIAL_INVENTORY: InventoryItemRecord[] = [
  { nombre: "CHOCO CHIPS", precio: 19.0, existencias: 20 },
  { nombre: "CHOCO COCO", precio: 19.0, existencias: 15 },
  { nombre: "CHOCO CAFÉ", precio: 19.0, existencias: 25 },
  { nombre: "ROCO CHOCO", precio: 21.0, existencias: 20 },
  { nombre: "CHOCO OREO", precio: 21.0, existencias: 10 },
];

const DATA_DIR = process.env.VERCEL
  ? "/tmp/punto-paleta-data"
  : path.join(process.cwd(), "data");
const INVENTARIO_FILE = path.join(DATA_DIR, "inventario.json");
const USUARIOS_FILE = path.join(DATA_DIR, "usuarios.json");

let writeQueue: Promise<void> = Promise.resolve();

function withLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function ensureStorageReady(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(INVENTARIO_FILE)) {
    fs.writeFileSync(
      INVENTARIO_FILE,
      JSON.stringify(INITIAL_INVENTORY, null, 2),
      "utf-8"
    );
  }
  if (!fs.existsSync(USUARIOS_FILE)) {
    fs.writeFileSync(USUARIOS_FILE, JSON.stringify([], null, 2), "utf-8");
  }
}

function readInventory(): InventoryItemRecord[] {
  ensureStorageReady();
  const raw = fs.readFileSync(INVENTARIO_FILE, "utf-8");
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("El archivo de inventario contiene datos inválidos.");
  }
  return parsed.map((item) => {
    const record = item as Partial<InventoryItemRecord>;
    if (
      typeof record.nombre !== "string" ||
      typeof record.precio !== "number" ||
      typeof record.existencias !== "number"
    ) {
      throw new Error("El archivo de inventario contiene datos inválidos.");
    }
    return {
      nombre: record.nombre,
      precio: record.precio,
      existencias: record.existencias,
    };
  });
}

function writeInventory(items: InventoryItemRecord[]): void {
  ensureStorageReady();
  fs.writeFileSync(INVENTARIO_FILE, JSON.stringify(items, null, 2), "utf-8");
}

function readUsers(): UserRecord[] {
  ensureStorageReady();
  const raw = fs.readFileSync(USUARIOS_FILE, "utf-8");
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (entry): entry is UserRecord =>
      typeof (entry as UserRecord)?.usuario === "string" &&
      typeof (entry as UserRecord)?.passwordHash === "string"
  );
}

function writeUsers(users: UserRecord[]): void {
  ensureStorageReady();
  fs.writeFileSync(USUARIOS_FILE, JSON.stringify(users, null, 2), "utf-8");
}

function containsInvalidChars(text: string): boolean {
  return text.includes(",") || text.includes("\n") || text.includes("\r");
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === "boolean" || value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      return parsed > 0 ? parsed : null;
    }
  }
  return null;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) {
    return false;
  }
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function generateToken(usuario: string): string {
  const expiracion = String(Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS);
  const payload = `${usuario}|${expiracion}`;
  const firma = crypto
    .createHmac("sha256", TOKEN_SECRET)
    .update(payload, "utf-8")
    .digest("hex");
  return `${payload}|${firma}`;
}

function verifyToken(token: string): string | null {
  if (!token || typeof token !== "string") {
    return null;
  }
  const partes = token.split("|");
  if (partes.length !== 3) {
    return null;
  }
  const [usuario, expiracionStr, firmaRecibida] = partes;
  if (!usuario || containsInvalidChars(usuario)) {
    return null;
  }
  if (!/^\d+$/.test(expiracionStr)) {
    return null;
  }
  const expiracion = Number.parseInt(expiracionStr, 10);
  if (Math.floor(Date.now() / 1000) > expiracion) {
    return null;
  }
  const payload = `${usuario}|${expiracionStr}`;
  const firmaEsperada = crypto
    .createHmac("sha256", TOKEN_SECRET)
    .update(payload, "utf-8")
    .digest("hex");
  const recibidaBuf = Buffer.from(firmaRecibida, "utf-8");
  const esperadaBuf = Buffer.from(firmaEsperada, "utf-8");
  if (recibidaBuf.length !== esperadaBuf.length) {
    return null;
  }
  return crypto.timingSafeEqual(recibidaBuf, esperadaBuf) ? usuario : null;
}

function buildInventoryList(items: InventoryItemRecord[]): InventoryApiItem[] {
  return items.map((item, idx) => ({
    numero: idx + 1,
    nombre: item.nombre,
    precio: Number(item.precio.toFixed(2)),
    existencias: item.existencias,
    bajo_stock: item.existencias <= STOCK_MINIMO,
  }));
}

function requireSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      ok: false,
      error: "Sesión no autorizada. Inicia sesión nuevamente.",
    });
    return;
  }
  const token = authHeader.slice(7).trim();
  const usuario = verifyToken(token);
  if (!usuario) {
    res.status(401).json({
      ok: false,
      error: "Tu sesión expiró o no es válida. Inicia sesión nuevamente.",
    });
    return;
  }
  req.usuario = usuario;
  next();
}

export function createApiRouter(): Router {
  const router = express.Router();

  router.post("/register", async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawUsuario = body.usuario;
    const rawContrasena = body.contrasena;

    if (typeof rawUsuario !== "string" || typeof rawContrasena !== "string") {
      res
        .status(400)
        .json({ ok: false, error: "Debes enviar usuario y contraseña válidos." });
      return;
    }

    const usuario = rawUsuario.trim();
    if (!usuario || !rawContrasena.trim()) {
      res.status(400).json({
        ok: false,
        error: "El usuario y la contraseña no pueden estar vacíos.",
      });
      return;
    }

    if (containsInvalidChars(usuario) || containsInvalidChars(rawContrasena)) {
      res.status(400).json({
        ok: false,
        error:
          "No se permiten comas (,) ni saltos de línea en usuario o contraseña.",
      });
      return;
    }

    try {
      const created = await withLock(() => {
        const users = readUsers();
        if (users.some((u) => u.usuario === usuario)) {
          return false;
        }
        users.push({
          usuario,
          passwordHash: hashPassword(rawContrasena),
        });
        writeUsers(users);
        return true;
      });

      if (!created) {
        res.status(409).json({
          ok: false,
          error: "Ese nombre de usuario ya está registrado.",
        });
        return;
      }

      res.status(201).json({
        ok: true,
        mensaje: "Registro completado correctamente.",
        usuario,
      });
    } catch {
      res.status(500).json({
        ok: false,
        error: "Error: No se pudo guardar el registro de usuario.",
      });
    }
  });

  router.post("/login", async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawUsuario = body.usuario;
    const rawContrasena = body.contrasena;

    if (typeof rawUsuario !== "string" || typeof rawContrasena !== "string") {
      res
        .status(400)
        .json({ ok: false, error: "Debes ingresar usuario y contraseña." });
      return;
    }

    const usuario = rawUsuario.trim();
    if (!usuario || !rawContrasena) {
      res
        .status(400)
        .json({ ok: false, error: "Completa tu usuario y contraseña." });
      return;
    }

    if (containsInvalidChars(usuario) || containsInvalidChars(rawContrasena)) {
      res.status(400).json({
        ok: false,
        error:
          "No se permiten comas (,) ni saltos de línea en las credenciales.",
      });
      return;
    }

    try {
      const valid = await withLock(() => {
        const users = readUsers();
        const found = users.find((u) => u.usuario === usuario);
        if (!found) {
          return false;
        }
        return verifyPassword(rawContrasena, found.passwordHash);
      });

      if (!valid) {
        res
          .status(401)
          .json({ ok: false, error: "Usuario o contraseña incorrectos." });
        return;
      }

      const token = generateToken(usuario);
      res.json({
        ok: true,
        mensaje: `Bienvenido, ${usuario}!`,
        usuario,
        token,
      });
    } catch {
      res.status(500).json({
        ok: false,
        error: "Error: No se pudo acceder al registro de usuarios.",
      });
    }
  });

  router.get(
    "/inventario",
    requireSession,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const items = await withLock(() => readInventory());
        res.json({
          ok: true,
          stock_minimo: STOCK_MINIMO,
          productos: buildInventoryList(items),
        });
      } catch {
        res.status(500).json({
          ok: false,
          error: "Error: No se pudo acceder al archivo de inventario.",
        });
      }
    }
  );

  router.post(
    "/ventas",
    requireSession,
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const seleccion = parsePositiveInt(body.producto_numero);
      const cantidad = parsePositiveInt(body.cantidad);

      if (seleccion === null) {
        res
          .status(400)
          .json({ ok: false, error: "Número de producto inválido." });
        return;
      }

      if (cantidad === null) {
        res.status(400).json({
          ok: false,
          error: "La cantidad debe ser un número entero mayor que cero.",
        });
        return;
      }

      try {
        const result = await withLock(() => {
          const items = readInventory();
          if (seleccion < 1 || seleccion > items.length) {
            return { errorStatus: 400, error: "Número de producto inválido." };
          }
          const indice = seleccion - 1;
          const item = items[indice];
          if (cantidad > item.existencias) {
            return {
              errorStatus: 400,
              error: "No hay suficientes existencias para realizar la venta.",
            };
          }
          const updatedItems = items.map((entry, idx) =>
            idx === indice
              ? { ...entry, existencias: entry.existencias - cantidad }
              : entry
          );
          writeInventory(updatedItems);
          const updatedItem = updatedItems[indice];
          const total = Number((cantidad * item.precio).toFixed(2));
          return {
            errorStatus: null,
            venta: {
              producto_numero: seleccion,
              producto: item.nombre,
              precio_unitario: Number(item.precio.toFixed(2)),
              cantidad,
              total,
              existencias_restantes: updatedItem.existencias,
              bajo_stock: updatedItem.existencias <= STOCK_MINIMO,
            },
            productos: buildInventoryList(updatedItems),
          };
        });

        if (result.errorStatus !== null) {
          res.status(result.errorStatus).json({ ok: false, error: result.error });
          return;
        }

        res.json({
          ok: true,
          mensaje: "Venta registrada correctamente.",
          venta: result.venta,
          productos: result.productos,
        });
      } catch {
        res.status(500).json({
          ok: false,
          error: "Error: No se pudo guardar el inventario.",
        });
      }
    }
  );

  router.post(
    "/mercancia",
    requireSession,
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const seleccion = parsePositiveInt(body.producto_numero);
      const cantidad = parsePositiveInt(body.cantidad);

      if (seleccion === null) {
        res
          .status(400)
          .json({ ok: false, error: "Número de producto inválido." });
        return;
      }

      if (cantidad === null) {
        res.status(400).json({
          ok: false,
          error: "La cantidad debe ser un número entero mayor que cero.",
        });
        return;
      }

      try {
        const result = await withLock(() => {
          const items = readInventory();
          if (seleccion < 1 || seleccion > items.length) {
            return { errorStatus: 400, error: "Número de producto inválido." };
          }
          const indice = seleccion - 1;
          const updatedItems = items.map((entry, idx) =>
            idx === indice
              ? { ...entry, existencias: entry.existencias + cantidad }
              : entry
          );
          writeInventory(updatedItems);
          const updatedItem = updatedItems[indice];
          return {
            errorStatus: null,
            recepcion: {
              producto_numero: seleccion,
              producto: updatedItem.nombre,
              unidades_recibidas: cantidad,
              existencias_actuales: updatedItem.existencias,
              bajo_stock: updatedItem.existencias <= STOCK_MINIMO,
            },
            productos: buildInventoryList(updatedItems),
          };
        });

        if (result.errorStatus !== null) {
          res.status(result.errorStatus).json({ ok: false, error: result.error });
          return;
        }

        res.json({
          ok: true,
          mensaje: "Mercancía registrada correctamente.",
          recepcion: result.recepcion,
          productos: result.productos,
        });
      } catch {
        res.status(500).json({
          ok: false,
          error: "Error: No se pudo guardar el inventario.",
        });
      }
    }
  );

  router.get(
    "/existencias-bajas",
    requireSession,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const items = await withLock(() => readInventory());
        const bajos = buildInventoryList(items).filter(
          (item) => item.existencias <= STOCK_MINIMO
        );
        res.json({
          ok: true,
          stock_minimo: STOCK_MINIMO,
          productos: bajos,
          mensaje:
            bajos.length === 0
              ? "Todos los productos tienen existencias suficientes."
              : `Se encontraron ${bajos.length} producto(s) con existencias bajas.`,
        });
      } catch {
        res.status(500).json({
          ok: false,
          error: "Error: No se pudo acceder al archivo de inventario.",
        });
      }
    }
  );

  router.use((_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: "Ruta de API no encontrada." });
  });

  return router;
}
