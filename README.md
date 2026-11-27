# Punto Paleta · Inventario y Punto de Venta

Sistema web de control de inventario y punto de venta para paletas y nieves Skala Ice, listo para ejecutarse localmente y desplegarse en Vercel.

## Estructura del proyecto

- `App.tsx`, `main.tsx`, `index.css`, `index.html` — Aplicación React + Vite + Tailwind CSS en la raíz
- `backend.ts` — Lógica del backend de inventario y autenticación
- `server.ts` — Servidor Express + Vite para desarrollo local y producción Node
- `index.ts` — Punto de entrada serverless en la raíz para las rutas `/api/*` en Vercel
- `vercel.json` — Configuración de build y rutas para Vercel

## Ejecutar en local

**Requisitos:** Node.js 22+

1. Instalar dependencias:
   ```bash
   npm install
   ```
2. Ejecutar el servidor de desarrollo (puerto 3000):
   ```bash
   npm run dev
   ```
3. Compilar para producción:
   ```bash
   npm run build
   ```

## Despliegue en Vercel

1. Sube esta carpeta raíz completa a un repositorio en GitHub (o usa `vercel` CLI desde la raíz).
2. Importa el proyecto en Vercel (detectará Vite automáticamente con `vercel.json`).
3. Opcionalmente configura la variable de entorno `PUNTO_PALETA_SECRET` en Vercel para mantener las sesiones firmadas entre reinicios serverless.
4. Haz clic en **Deploy**.
