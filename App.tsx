import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  LogOut,
  PackagePlus,
  RefreshCw,
  ShoppingBag,
  X,
} from "lucide-react";

interface ProductoInventario {
  numero: number;
  nombre: string;
  precio: number;
  existencias: number;
  bajo_stock: boolean;
}

interface VentaResumen {
  producto_numero: number;
  producto: string;
  precio_unitario: number;
  cantidad: number;
  total: number;
  existencias_restantes: number;
  bajo_stock: boolean;
}

interface RecepcionResumen {
  producto_numero: number;
  producto: string;
  unidades_recibidas: number;
  existencias_actuales: number;
  bajo_stock: boolean;
}

interface ToastMessage {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

type SectionKey = "inventario" | "ventas" | "mercancia" | "bajas";
type AuthMode = "login" | "register";

function formatCurrency(value: number): string {
  return `$${value.toFixed(2)}`;
}

function hasForbiddenChars(text: string): boolean {
  return text.includes(",") || text.includes("\n") || text.includes("\r");
}

function parsePositiveInt(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return parsed > 0 ? parsed : null;
}

export default function App() {
  const [usuario, setUsuario] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [loginUsuario, setLoginUsuario] = useState("");
  const [loginContrasena, setLoginContrasena] = useState("");
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [regUsuario, setRegUsuario] = useState("");
  const [regContrasena, setRegContrasena] = useState("");
  const [showRegPass, setShowRegPass] = useState(false);
  const [regError, setRegError] = useState("");
  const [regLoading, setRegLoading] = useState(false);

  const [activeSection, setActiveSection] = useState<SectionKey>("inventario");
  const [productos, setProductos] = useState<ProductoInventario[]>([]);
  const [stockMinimo, setStockMinimo] = useState<number>(5);
  const [loadingInventory, setLoadingInventory] = useState(false);

  const [saleProductNum, setSaleProductNum] = useState<string>("1");
  const [saleQtyInput, setSaleQtyInput] = useState<string>("1");
  const [saleError, setSaleError] = useState("");
  const [saleLoading, setSaleLoading] = useState(false);
  const [saleConfirmation, setSaleConfirmation] = useState<VentaResumen | null>(null);

  const [receiveProductNum, setReceiveProductNum] = useState<string>("1");
  const [receiveQtyInput, setReceiveQtyInput] = useState<string>("5");
  const [receiveError, setReceiveError] = useState("");
  const [receiveLoading, setReceiveLoading] = useState(false);
  const [receiveConfirmation, setReceiveConfirmation] = useState<RecepcionResumen | null>(null);

  const [lowStockItems, setLowStockItems] = useState<ProductoInventario[]>([]);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((message: string, type: ToastMessage["type"] = "info") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const clearSession = useCallback(() => {
    setUsuario(null);
    setToken(null);
    setProductos([]);
    setLowStockItems([]);
    setLogoutModalOpen(false);
  }, []);

  const apiRequest = useCallback(
    async <T,>(url: string, options: RequestInit = {}, authToken?: string | null): Promise<T> => {
      const activeToken = authToken !== undefined ? authToken : token;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(options.headers as Record<string, string> | undefined),
      };
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }

      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({
        ok: false,
        error: "No se pudo interpretar la respuesta del servidor.",
      }));

      if (res.status === 401 && activeToken) {
        clearSession();
        addToast(data.error || "Tu sesión expiró. Inicia sesión nuevamente.", "error");
        throw new Error(data.error || "Sesión expirada");
      }

      if (!res.ok || data.ok === false) {
        throw new Error(data.error || "Ocurrió un error en la operación.");
      }

      return data as T;
    },
    [token, clearSession, addToast]
  );

  const fetchInventory = useCallback(
    async (customToken?: string) => {
      setLoadingInventory(true);
      try {
        const data = await apiRequest<{
          ok: boolean;
          stock_minimo: number;
          productos: ProductoInventario[];
        }>("/api/inventario", { method: "GET" }, customToken);

        setStockMinimo(data.stock_minimo);
        setProductos(data.productos);
        setLowStockItems(data.productos.filter((p) => p.existencias <= data.stock_minimo));
        if (data.productos.length > 0) {
          setSaleProductNum((prev) =>
            data.productos.some((p) => String(p.numero) === prev)
              ? prev
              : String(data.productos[0].numero)
          );
          setReceiveProductNum((prev) =>
            data.productos.some((p) => String(p.numero) === prev)
              ? prev
              : String(data.productos[0].numero)
          );
        }
      } catch (err) {
        addToast(err instanceof Error ? err.message : "Error al cargar inventario.", "error");
      } finally {
        setLoadingInventory(false);
      }
    },
    [apiRequest, addToast]
  );

  const fetchLowStock = useCallback(async () => {
    try {
      const data = await apiRequest<{
        ok: boolean;
        stock_minimo: number;
        productos: ProductoInventario[];
      }>("/api/existencias-bajas", { method: "GET" });
      setStockMinimo(data.stock_minimo);
      setLowStockItems(data.productos);
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Error al consultar existencias bajas.", "error");
    }
  }, [apiRequest, addToast]);

  useEffect(() => {
    if (usuario && token) {
      fetchInventory();
    }
  }, [usuario, token, fetchInventory]);

  const kpis = useMemo(() => {
    const totalProductos = productos.length;
    const totalUnidades = productos.reduce((acc, p) => acc + p.existencias, 0);
    const totalValor = productos.reduce((acc, p) => acc + p.precio * p.existencias, 0);
    const bajos = productos.filter((p) => p.existencias <= stockMinimo).length;
    return { totalProductos, totalUnidades, totalValor, bajos };
  }, [productos, stockMinimo]);

  const selectedSaleProduct = useMemo(
    () => productos.find((p) => String(p.numero) === saleProductNum) || null,
    [productos, saleProductNum]
  );

  const selectedReceiveProduct = useMemo(
    () => productos.find((p) => String(p.numero) === receiveProductNum) || null,
    [productos, receiveProductNum]
  );

  const saleQtyParsed = parsePositiveInt(saleQtyInput);
  const receiveQtyParsed = parsePositiveInt(receiveQtyInput);

  const saleInsufficient =
    selectedSaleProduct !== null &&
    saleQtyParsed !== null &&
    saleQtyParsed > selectedSaleProduct.existencias;

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");

    const cleanUser = loginUsuario.trim();
    if (!cleanUser || !loginContrasena) {
      setLoginError("Ingresa tu usuario y contraseña.");
      return;
    }
    if (hasForbiddenChars(cleanUser) || hasForbiddenChars(loginContrasena)) {
      setLoginError("No se permiten comas (,) ni saltos de línea.");
      return;
    }

    setLoginLoading(true);
    try {
      const data = await apiRequest<{
        ok: boolean;
        mensaje: string;
        usuario: string;
        token: string;
      }>(
        "/api/login",
        {
          method: "POST",
          body: JSON.stringify({ usuario: cleanUser, contrasena: loginContrasena }),
        },
        null
      );

      setUsuario(data.usuario);
      setToken(data.token);
      setLoginUsuario("");
      setLoginContrasena("");
      setActiveSection("inventario");
      addToast(data.mensaje, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al iniciar sesión.";
      setLoginError(msg);
      addToast(msg, "error");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setRegError("");

    const cleanUser = regUsuario.trim();
    if (!cleanUser || !regContrasena.trim()) {
      setRegError("El usuario y la contraseña no pueden estar vacíos.");
      return;
    }
    if (hasForbiddenChars(cleanUser) || hasForbiddenChars(regContrasena)) {
      setRegError("No se permiten comas (,) ni saltos de línea.");
      return;
    }

    setRegLoading(true);
    try {
      const data = await apiRequest<{ ok: boolean; mensaje: string; usuario: string }>(
        "/api/register",
        {
          method: "POST",
          body: JSON.stringify({ usuario: cleanUser, contrasena: regContrasena }),
        },
        null
      );

      addToast(data.mensaje, "success");
      setRegUsuario("");
      setRegContrasena("");
      setAuthMode("login");
      setLoginUsuario(data.usuario);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al registrar usuario.";
      setRegError(msg);
      addToast(msg, "error");
    } finally {
      setRegLoading(false);
    }
  }

  async function handleSaleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaleError("");
    setSaleConfirmation(null);

    const productoNumero = parsePositiveInt(saleProductNum);
    const cantidad = parsePositiveInt(saleQtyInput);

    if (!productoNumero || !selectedSaleProduct) {
      setSaleError("Selecciona un producto válido.");
      return;
    }
    if (!cantidad) {
      setSaleError("La cantidad debe ser un número entero mayor que cero.");
      return;
    }
    if (cantidad > selectedSaleProduct.existencias) {
      setSaleError("No hay suficientes existencias para realizar la venta.");
      return;
    }

    setSaleLoading(true);
    try {
      const data = await apiRequest<{
        ok: boolean;
        mensaje: string;
        venta: VentaResumen;
        productos: ProductoInventario[];
      }>("/api/ventas", {
        method: "POST",
        body: JSON.stringify({ producto_numero: productoNumero, cantidad }),
      });

      setProductos(data.productos);
      setLowStockItems(data.productos.filter((p) => p.existencias <= stockMinimo));
      setSaleConfirmation(data.venta);
      addToast(
        `Venta registrada: ${data.venta.producto} (${formatCurrency(data.venta.total)})`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al registrar venta.";
      setSaleError(msg);
      addToast(msg, "error");
    } finally {
      setSaleLoading(false);
    }
  }

  async function handleReceiveSubmit(e: React.FormEvent) {
    e.preventDefault();
    setReceiveError("");
    setReceiveConfirmation(null);

    const productoNumero = parsePositiveInt(receiveProductNum);
    const cantidad = parsePositiveInt(receiveQtyInput);

    if (!productoNumero) {
      setReceiveError("Selecciona un producto válido.");
      return;
    }
    if (!cantidad) {
      setReceiveError("La cantidad debe ser un número entero mayor que cero.");
      return;
    }

    setReceiveLoading(true);
    try {
      const data = await apiRequest<{
        ok: boolean;
        mensaje: string;
        recepcion: RecepcionResumen;
        productos: ProductoInventario[];
      }>("/api/mercancia", {
        method: "POST",
        body: JSON.stringify({ producto_numero: productoNumero, cantidad }),
      });

      setProductos(data.productos);
      setLowStockItems(data.productos.filter((p) => p.existencias <= stockMinimo));
      setReceiveConfirmation(data.recepcion);
      addToast(
        `Mercancía recibida: ${data.recepcion.producto} (${data.recepcion.existencias_actuales} uds.)`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al recibir mercancía.";
      setReceiveError(msg);
      addToast(msg, "error");
    } finally {
      setReceiveLoading(false);
    }
  }

  const sectionTitles: Record<SectionKey, string> = {
    inventario: "Consultar inventario",
    ventas: "Registrar venta",
    mercancia: "Recibir mercancía",
    bajas: "Consultar existencias bajas",
  };

  return (
    <>
      {/* Notificaciones Toast */}
      <div
        className="fixed top-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-40px)] pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start justify-between gap-3 px-4 py-3.5 rounded-xl border text-sm font-medium shadow-md"
            style={{
              backgroundColor:
                toast.type === "success"
                  ? "var(--verde-pastel)"
                  : toast.type === "error"
                  ? "var(--alerta-fondo)"
                  : "var(--azul-claro-suave)",
              color:
                toast.type === "success"
                  ? "var(--verde-pastel-texto)"
                  : toast.type === "error"
                  ? "var(--alerta-texto)"
                  : "var(--azul-petroleo)",
              borderColor:
                toast.type === "success"
                  ? "#9DD693"
                  : toast.type === "error"
                  ? "var(--alerta-borde)"
                  : "var(--azul-claro)",
            }}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              aria-label="Cerrar notificación"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="opacity-75 hover:opacity-100 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {!usuario || !token ? (
        <main className="min-h-screen grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] bg-[var(--blanco-hueso)]">
          {/* Panel de marca */}
          <section
            aria-label="Presentación de Punto Paleta"
            className="flex items-center justify-center p-8 lg:p-12 border-b lg:border-b-0 lg:border-r"
            style={{
              backgroundColor: "var(--azul-claro-suave)",
              borderColor: "var(--borde-suave)",
            }}
          >
            <div className="max-w-md w-full">
              <div className="flex items-center gap-3.5 mb-8">
                <svg className="w-12 h-12 shrink-0" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                  <rect x="6" y="4" width="36" height="32" rx="16" fill="#294C60" />
                  <path
                    d="M12 16C12 11.5817 15.5817 8 20 8H28C32.4183 8 36 11.5817 36 16V18H12V16Z"
                    fill="#A9D6E5"
                    fillOpacity="0.35"
                  />
                  <circle cx="19" cy="18" r="2.2" fill="#F4C7D9" />
                  <circle cx="28" cy="15" r="1.8" fill="#FAF9F6" />
                  <circle cx="25" cy="24" r="2.4" fill="#A9D6E5" />
                  <rect x="21" y="34" width="6" height="11" rx="3" fill="#F4C7D9" />
                </svg>
                <div>
                  <span className="block text-xl font-bold tracking-tight text-[var(--azul-petroleo)]">
                    Punto Paleta
                  </span>
                  <span className="block text-sm text-[var(--texto-secundario)]">
                    Suministros Skala Ice
                  </span>
                </div>
              </div>

              <h1 className="text-3xl lg:text-4xl font-bold tracking-tight leading-tight text-[var(--azul-petroleo)] mb-4 [text-wrap:balance]">
                Control diario de paletas y nieves en un solo lugar.
              </h1>
              <p className="text-base text-[var(--texto-secundario)] leading-relaxed mb-8">
                Consulta tus existencias al instante, cobra ventas sin errores de inventario,
                registra entregas de mercancía y detecta sabores por reabastecer.
              </p>

              <div
                className="rounded-2xl border overflow-hidden bg-[var(--blanco-puro)]"
                style={{ borderColor: "var(--borde-suave)" }}
              >
                <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <span className="text-sm font-semibold text-[var(--azul-petroleo)]">
                    Choco Chips · Choco Coco · Choco Café
                  </span>
                  <span className="text-sm font-semibold font-mono-tabular text-[var(--azul-petroleo)]">
                    $19.00
                  </span>
                </div>
                <div
                  className="flex items-center justify-between gap-4 px-5 py-3.5 border-t"
                  style={{
                    borderColor: "var(--borde-suave)",
                    backgroundColor: "var(--rosa-pastel-suave)",
                  }}
                >
                  <span className="text-sm font-semibold text-[var(--azul-petroleo)]">
                    Roco Choco · Choco Oreo
                  </span>
                  <span className="text-sm font-semibold font-mono-tabular text-[var(--azul-petroleo)]">
                    $21.00
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Tarjeta de inicio de sesión / registro */}
          <section className="flex items-center justify-center p-6 lg:p-10">
            <div
              className="w-full max-w-[430px] rounded-2xl border p-7 bg-[var(--blanco-puro)]"
              style={{ borderColor: "var(--borde-suave)" }}
            >
              <div
                className="grid grid-cols-2 gap-1.5 p-1 rounded-xl border mb-6 bg-[var(--blanco-hueso)]"
                style={{ borderColor: "var(--borde-suave)" }}
                role="tablist"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === "login"}
                  onClick={() => {
                    setAuthMode("login");
                    setLoginError("");
                    setRegError("");
                  }}
                  className="min-h-10 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors"
                  style={{
                    backgroundColor: authMode === "login" ? "var(--azul-claro)" : "transparent",
                    color: authMode === "login" ? "var(--azul-petroleo)" : "var(--texto-secundario)",
                  }}
                >
                  Iniciar sesión
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === "register"}
                  onClick={() => {
                    setAuthMode("register");
                    setLoginError("");
                    setRegError("");
                  }}
                  className="min-h-10 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors"
                  style={{
                    backgroundColor: authMode === "register" ? "var(--azul-claro)" : "transparent",
                    color:
                      authMode === "register" ? "var(--azul-petroleo)" : "var(--texto-secundario)",
                  }}
                >
                  Registrar administrador
                </button>
              </div>

              {authMode === "login" ? (
                <form onSubmit={handleLoginSubmit} noValidate>
                  <div className="mb-5">
                    <h2 className="text-xl font-bold tracking-tight mb-1">Bienvenido de nuevo</h2>
                    <p className="text-sm text-[var(--texto-secundario)]">
                      Ingresa tus credenciales de administrador para abrir el inventario.
                    </p>
                  </div>

                  <div className="mb-4">
                    <label
                      htmlFor="login-usuario"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Usuario
                    </label>
                    <input
                      id="login-usuario"
                      type="text"
                      autoComplete="username"
                      value={loginUsuario}
                      onChange={(e) => setLoginUsuario(e.target.value)}
                      placeholder="Ej. admin_skala"
                      className="w-full min-h-11 px-3.5 rounded-lg border bg-[var(--blanco-hueso)] text-sm focus:bg-white focus:outline-2 focus:outline-[var(--azul-petroleo)]"
                      style={{ borderColor: "var(--borde-suave)" }}
                    />
                  </div>

                  <div className="mb-4">
                    <label
                      htmlFor="login-contrasena"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Contraseña
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="login-contrasena"
                        type={showLoginPass ? "text" : "password"}
                        autoComplete="current-password"
                        value={loginContrasena}
                        onChange={(e) => setLoginContrasena(e.target.value)}
                        placeholder="Ingresa tu contraseña"
                        className="w-full min-h-11 pl-3.5 pr-20 rounded-lg border bg-[var(--blanco-hueso)] text-sm focus:bg-white focus:outline-2 focus:outline-[var(--azul-petroleo)]"
                        style={{ borderColor: "var(--borde-suave)" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPass((prev) => !prev)}
                        className="absolute right-2 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: "var(--azul-claro-suave)",
                          color: "var(--azul-petroleo)",
                        }}
                      >
                        {showLoginPass ? "Ocultar" : "Mostrar"}
                      </button>
                    </div>
                  </div>

                  {loginError && (
                    <p
                      role="alert"
                      className="mb-4 px-3 py-2.5 rounded-lg border text-sm font-medium"
                      style={{
                        backgroundColor: "var(--alerta-fondo)",
                        borderColor: "var(--alerta-borde)",
                        color: "var(--alerta-texto)",
                      }}
                    >
                      {loginError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="w-full min-h-11 px-4 py-2.5 rounded-lg font-semibold text-sm text-[var(--blanco-hueso)] cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: "var(--azul-petroleo)" }}
                  >
                    {loginLoading ? "Verificando..." : "Entrar al sistema"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegisterSubmit} noValidate>
                  <div className="mb-5">
                    <h2 className="text-xl font-bold tracking-tight mb-1">Crear administrador</h2>
                    <p className="text-sm text-[var(--texto-secundario)]">
                      Registra una cuenta nueva en el sistema.
                    </p>
                  </div>

                  <div className="mb-4">
                    <label
                      htmlFor="reg-usuario"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Nombre de usuario
                    </label>
                    <input
                      id="reg-usuario"
                      type="text"
                      autoComplete="username"
                      value={regUsuario}
                      onChange={(e) => setRegUsuario(e.target.value)}
                      placeholder="Sin comas ni espacios al final"
                      className="w-full min-h-11 px-3.5 rounded-lg border bg-[var(--blanco-hueso)] text-sm focus:bg-white focus:outline-2 focus:outline-[var(--azul-petroleo)]"
                      style={{ borderColor: "var(--borde-suave)" }}
                    />
                  </div>

                  <div className="mb-3">
                    <label
                      htmlFor="reg-contrasena"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Contraseña
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="reg-contrasena"
                        type={showRegPass ? "text" : "password"}
                        autoComplete="new-password"
                        value={regContrasena}
                        onChange={(e) => setRegContrasena(e.target.value)}
                        placeholder="Crea una contraseña"
                        className="w-full min-h-11 pl-3.5 pr-20 rounded-lg border bg-[var(--blanco-hueso)] text-sm focus:bg-white focus:outline-2 focus:outline-[var(--azul-petroleo)]"
                        style={{ borderColor: "var(--borde-suave)" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPass((prev) => !prev)}
                        className="absolute right-2 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: "var(--azul-claro-suave)",
                          color: "var(--azul-petroleo)",
                        }}
                      >
                        {showRegPass ? "Ocultar" : "Mostrar"}
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--texto-secundario)] mb-4">
                    No utilices comas (,) ni saltos de línea en los campos de texto.
                  </p>

                  {regError && (
                    <p
                      role="alert"
                      className="mb-4 px-3 py-2.5 rounded-lg border text-sm font-medium"
                      style={{
                        backgroundColor: "var(--alerta-fondo)",
                        borderColor: "var(--alerta-borde)",
                        color: "var(--alerta-texto)",
                      }}
                    >
                      {regError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={regLoading}
                    className="w-full min-h-11 px-4 py-2.5 rounded-lg font-semibold text-sm text-[var(--blanco-hueso)] cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: "var(--azul-petroleo)" }}
                  >
                    {regLoading ? "Guardando registro..." : "Completar registro"}
                  </button>
                </form>
              )}
            </div>
          </section>
        </main>
      ) : (
        <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[260px_1fr] bg-[var(--blanco-hueso)]">
          {/* Barra lateral */}
          <aside
            className="bg-[var(--blanco-puro)] border-b lg:border-b-0 lg:border-r p-4 lg:p-5 flex flex-col"
            style={{ borderColor: "var(--borde-suave)" }}
          >
            <div
              className="flex items-center gap-3 pb-4 lg:pb-6 mb-4 lg:mb-5 border-b"
              style={{ borderColor: "var(--borde-suave)" }}
            >
              <svg className="w-8 h-8 shrink-0" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                <rect x="6" y="4" width="36" height="32" rx="16" fill="#294C60" />
                <circle cx="19" cy="18" r="2.2" fill="#F4C7D9" />
                <circle cx="28" cy="15" r="1.8" fill="#FAF9F6" />
                <circle cx="25" cy="24" r="2.4" fill="#A9D6E5" />
                <rect x="21" y="34" width="6" height="11" rx="3" fill="#F4C7D9" />
              </svg>
              <span className="text-lg font-bold tracking-tight whitespace-nowrap">
                Punto Paleta
              </span>
            </div>

            <nav className="flex lg:flex-col gap-1.5 overflow-x-auto flex-1">
              <button
                type="button"
                onClick={() => setActiveSection("inventario")}
                className="min-h-11 px-3 py-2.5 rounded-lg text-sm font-semibold flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    activeSection === "inventario" ? "var(--azul-claro)" : "transparent",
                  color:
                    activeSection === "inventario"
                      ? "var(--azul-petroleo)"
                      : "var(--texto-secundario)",
                }}
              >
                <ClipboardList className="w-4 h-4 shrink-0" />
                <span>Consultar inventario</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection("ventas")}
                className="min-h-11 px-3 py-2.5 rounded-lg text-sm font-semibold flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    activeSection === "ventas" ? "var(--azul-claro)" : "transparent",
                  color:
                    activeSection === "ventas"
                      ? "var(--azul-petroleo)"
                      : "var(--texto-secundario)",
                }}
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span>Registrar venta</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection("mercancia")}
                className="min-h-11 px-3 py-2.5 rounded-lg text-sm font-semibold flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    activeSection === "mercancia" ? "var(--azul-claro)" : "transparent",
                  color:
                    activeSection === "mercancia"
                      ? "var(--azul-petroleo)"
                      : "var(--texto-secundario)",
                }}
              >
                <PackagePlus className="w-4 h-4 shrink-0" />
                <span>Recibir mercancía</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveSection("bajas");
                  fetchLowStock();
                }}
                className="min-h-11 px-3 py-2.5 rounded-lg text-sm font-semibold flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    activeSection === "bajas" ? "var(--azul-claro)" : "transparent",
                  color:
                    activeSection === "bajas" ? "var(--azul-petroleo)" : "var(--texto-secundario)",
                }}
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Existencias bajas</span>
                {kpis.bajos > 0 && (
                  <span
                    className="ml-auto text-xs font-semibold font-mono-tabular"
                    style={{ color: "var(--alerta-texto)" }}
                  >
                    {kpis.bajos}
                  </span>
                )}
              </button>
            </nav>

            <div
              className="hidden lg:block pt-4 border-t"
              style={{ borderColor: "var(--borde-suave)" }}
            >
              <div
                className="px-3 py-2.5 rounded-lg"
                style={{ backgroundColor: "var(--rosa-pastel-suave)" }}
              >
                <span className="block text-xs text-[var(--texto-secundario)]">Proveedor</span>
                <span className="block text-sm font-semibold">
                  Skala Ice · Mínimo {stockMinimo} uds.
                </span>
              </div>
            </div>
          </aside>

          {/* Contenido principal */}
          <div className="flex flex-col min-w-0">
            <header
              className="bg-[var(--blanco-puro)] border-b px-6 lg:px-8 py-4 flex items-center justify-between gap-6"
              style={{ borderColor: "var(--borde-suave)" }}
            >
              <h1 className="text-xl font-bold tracking-tight truncate">
                {sectionTitles[activeSection]}
              </h1>

              <div className="flex items-center gap-4 shrink-0">
                <span className="hidden sm:inline text-sm text-[var(--texto-secundario)] whitespace-nowrap">
                  Administrador: <strong className="text-[var(--azul-petroleo)]">{usuario}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setLogoutModalOpen(true)}
                  className="min-h-10 px-3.5 py-2 rounded-lg border text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer hover:bg-[var(--rosa-pastel-suave)] transition-colors"
                  style={{ borderColor: "var(--borde-suave)" }}
                >
                  <LogOut className="w-4 h-4" />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            </header>

            <main className="p-6 lg:p-8 max-w-[1160px] w-full">
              {activeSection === "inventario" && (
                <section>
                  <div
                    className="grid grid-cols-2 lg:grid-cols-4 bg-[var(--blanco-puro)] border rounded-2xl mb-6 overflow-hidden"
                    style={{ borderColor: "var(--borde-suave)" }}
                  >
                    <div className="p-5">
                      <span className="block text-xs text-[var(--texto-secundario)] mb-1">
                        Productos en catálogo
                      </span>
                      <strong className="text-2xl font-bold font-mono-tabular">
                        {kpis.totalProductos}
                      </strong>
                    </div>
                    <div
                      className="p-5 border-l"
                      style={{ borderColor: "var(--borde-suave)" }}
                    >
                      <span className="block text-xs text-[var(--texto-secundario)] mb-1">
                        Unidades disponibles
                      </span>
                      <strong className="text-2xl font-bold font-mono-tabular">
                        {kpis.totalUnidades}
                      </strong>
                    </div>
                    <div
                      className="p-5 border-t lg:border-t-0 lg:border-l"
                      style={{ borderColor: "var(--borde-suave)" }}
                    >
                      <span className="block text-xs text-[var(--texto-secundario)] mb-1">
                        Valor en inventario
                      </span>
                      <strong className="text-2xl font-bold font-mono-tabular">
                        {formatCurrency(kpis.totalValor)}
                      </strong>
                    </div>
                    <div
                      className="p-5 border-t border-l lg:border-t-0"
                      style={{ borderColor: "var(--borde-suave)" }}
                    >
                      <span className="block text-xs text-[var(--texto-secundario)] mb-1">
                        Por reabastecer
                      </span>
                      <strong className="text-2xl font-bold font-mono-tabular">
                        {kpis.bajos}
                      </strong>
                    </div>
                  </div>

                  <div
                    className="bg-[var(--blanco-puro)] border rounded-2xl p-6"
                    style={{ borderColor: "var(--borde-suave)" }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
                      <div>
                        <h2 className="text-lg font-bold mb-1">Existencias actuales</h2>
                        <p className="text-sm text-[var(--texto-secundario)]">
                          Inventario persistido en tiempo real. Se muestra advertencia cuando quedan{" "}
                          {stockMinimo} unidades o menos.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => fetchInventory()}
                        disabled={loadingInventory}
                        className="min-h-10 px-4 py-2 rounded-lg border text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: "var(--azul-claro)",
                          borderColor: "var(--azul-claro-borde)",
                          color: "var(--azul-petroleo)",
                        }}
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${loadingInventory ? "animate-spin" : ""}`}
                        />
                        <span>Actualizar lista</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="bg-[var(--blanco-hueso)]">
                            <th
                              className="text-left text-xs font-semibold text-[var(--texto-secundario)] px-3 py-3 border-b"
                              style={{ borderColor: "var(--borde-suave)" }}
                            >
                              N.°
                            </th>
                            <th
                              className="text-left text-xs font-semibold text-[var(--texto-secundario)] px-3 py-3 border-b"
                              style={{ borderColor: "var(--borde-suave)" }}
                            >
                              Producto
                            </th>
                            <th
                              className="text-right text-xs font-semibold text-[var(--texto-secundario)] px-3 py-3 border-b"
                              style={{ borderColor: "var(--borde-suave)" }}
                            >
                              Precio
                            </th>
                            <th
                              className="text-right text-xs font-semibold text-[var(--texto-secundario)] px-3 py-3 border-b"
                              style={{ borderColor: "var(--borde-suave)" }}
                            >
                              Existencias
                            </th>
                            <th
                              className="text-left text-xs font-semibold text-[var(--texto-secundario)] px-3 py-3 border-b"
                              style={{ borderColor: "var(--borde-suave)" }}
                            >
                              Disponibilidad
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {productos.map((p) => (
                            <tr
                              key={p.numero}
                              className="transition-colors"
                              style={{
                                backgroundColor: p.bajo_stock
                                  ? "var(--alerta-fondo)"
                                  : "transparent",
                              }}
                            >
                              <td
                                className="px-3 py-3.5 text-sm font-mono-tabular border-b"
                                style={{ borderColor: "var(--borde-suave)" }}
                              >
                                {p.numero}
                              </td>
                              <td
                                className="px-3 py-3.5 text-sm font-semibold border-b"
                                style={{ borderColor: "var(--borde-suave)" }}
                              >
                                {p.nombre}
                              </td>
                              <td
                                className="px-3 py-3.5 text-sm text-right font-mono-tabular border-b"
                                style={{ borderColor: "var(--borde-suave)" }}
                              >
                                {formatCurrency(p.precio)}
                              </td>
                              <td
                                className="px-3 py-3.5 text-sm text-right font-mono-tabular border-b"
                                style={{ borderColor: "var(--borde-suave)" }}
                              >
                                {p.existencias} uds.
                              </td>
                              <td
                                className="px-3 py-3.5 text-sm font-semibold border-b"
                                style={{
                                  borderColor: "var(--borde-suave)",
                                  color: p.bajo_stock
                                    ? "var(--alerta-texto)"
                                    : "var(--verde-pastel-texto)",
                                }}
                              >
                                {p.bajo_stock
                                  ? "Existencias bajas · Requiere reabastecimiento"
                                  : "Disponible"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === "ventas" && (
                <section className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-6 items-start">
                  <form
                    onSubmit={handleSaleSubmit}
                    noValidate
                    className="bg-[var(--blanco-puro)] border rounded-2xl p-6"
                    style={{ borderColor: "var(--borde-suave)" }}
                  >
                    <div className="mb-5">
                      <h2 className="text-lg font-bold mb-1">Nueva venta</h2>
                      <p className="text-sm text-[var(--texto-secundario)]">
                        Selecciona la paleta y la cantidad vendida para descontar del inventario.
                      </p>
                    </div>

                    <div className="mb-4">
                      <label htmlFor="sale-product" className="block text-sm font-semibold mb-1.5">
                        Producto disponible
                      </label>
                      <select
                        id="sale-product"
                        value={saleProductNum}
                        onChange={(e) => {
                          setSaleProductNum(e.target.value);
                          setSaleError("");
                        }}
                        className="w-full min-h-11 px-3.5 rounded-lg border bg-[var(--blanco-hueso)] text-sm"
                        style={{ borderColor: "var(--borde-suave)" }}
                      >
                        {productos.map((p) => (
                          <option key={p.numero} value={String(p.numero)}>
                            {p.numero}. {p.nombre} — {formatCurrency(p.precio)} ({p.existencias}{" "}
                            uds.)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="mb-4">
                      <label htmlFor="sale-qty" className="block text-sm font-semibold mb-1.5">
                        Cantidad de unidades a vender
                      </label>
                      <input
                        id="sale-qty"
                        type="number"
                        min={1}
                        step={1}
                        value={saleQtyInput}
                        onChange={(e) => {
                          setSaleQtyInput(e.target.value);
                          setSaleError("");
                        }}
                        className="w-full min-h-11 px-3.5 rounded-lg border bg-[var(--blanco-hueso)] text-sm font-mono-tabular"
                        style={{ borderColor: "var(--borde-suave)" }}
                      />
                      {selectedSaleProduct && (
                        <span className="block mt-1.5 text-xs text-[var(--texto-secundario)]">
                          Disponibles actualmente: {selectedSaleProduct.existencias} unidades.
                        </span>
                      )}
                    </div>

                    {(saleError || saleInsufficient) && (
                      <p
                        role="alert"
                        className="mb-4 px-3 py-2.5 rounded-lg border text-sm font-medium"
                        style={{
                          backgroundColor: "var(--alerta-fondo)",
                          borderColor: "var(--alerta-borde)",
                          color: "var(--alerta-texto)",
                        }}
                      >
                        {saleError || "No hay suficientes existencias para realizar la venta."}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={saleLoading}
                      className="w-full min-h-11 px-4 py-2.5 rounded-lg font-semibold text-sm text-[var(--blanco-hueso)] cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: "var(--azul-petroleo)" }}
                    >
                      {saleLoading ? "Registrando venta..." : "Confirmar venta"}
                    </button>
                  </form>

                  <div className="flex flex-col gap-5">
                    <div
                      className="bg-[var(--blanco-puro)] border rounded-2xl p-6"
                      style={{ borderColor: "var(--borde-suave)" }}
                    >
                      <h2 className="text-base font-bold mb-4">Resumen previo de cobro</h2>
                      <dl className="flex flex-col gap-3 text-sm">
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">Producto seleccionado</dt>
                          <dd className="font-semibold">
                            {selectedSaleProduct ? selectedSaleProduct.nombre : "—"}
                          </dd>
                        </div>
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">Precio unitario</dt>
                          <dd className="font-semibold font-mono-tabular">
                            {selectedSaleProduct
                              ? formatCurrency(selectedSaleProduct.precio)
                              : "$0.00"}
                          </dd>
                        </div>
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">Existencias actuales</dt>
                          <dd className="font-semibold font-mono-tabular">
                            {selectedSaleProduct ? `${selectedSaleProduct.existencias} uds.` : "0 uds."}
                          </dd>
                        </div>
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">
                            Existencias después de venta
                          </dt>
                          <dd className="font-semibold font-mono-tabular">
                            {!selectedSaleProduct
                              ? "0 uds."
                              : !saleQtyParsed
                              ? `${selectedSaleProduct.existencias} uds.`
                              : saleInsufficient
                              ? "Insuficiente"
                              : `${selectedSaleProduct.existencias - saleQtyParsed} uds.`}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4 pt-1 text-base font-bold">
                          <dt>Total a cobrar</dt>
                          <dd className="font-mono-tabular">
                            {selectedSaleProduct && saleQtyParsed
                              ? formatCurrency(selectedSaleProduct.precio * saleQtyParsed)
                              : "$0.00"}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {saleConfirmation && (
                      <div
                        className="rounded-2xl border p-6"
                        style={{
                          backgroundColor: "var(--verde-pastel)",
                          borderColor: "#9DD693",
                          color: "var(--verde-pastel-texto)",
                        }}
                      >
                        <h3 className="text-base font-bold mb-3 flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5" />
                          <span>Venta registrada</span>
                        </h3>
                        <dl className="flex flex-col gap-2.5 text-sm">
                          <div className="flex justify-between">
                            <dt>Producto</dt>
                            <dd className="font-semibold">{saleConfirmation.producto}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt>Cantidad</dt>
                            <dd className="font-semibold font-mono-tabular">
                              {saleConfirmation.cantidad} uds.
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt>Total cobrado</dt>
                            <dd className="font-semibold font-mono-tabular">
                              {formatCurrency(saleConfirmation.total)}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt>Existencias restantes</dt>
                            <dd className="font-semibold font-mono-tabular">
                              {saleConfirmation.existencias_restantes} uds.
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {activeSection === "mercancia" && (
                <section className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-6 items-start">
                  <form
                    onSubmit={handleReceiveSubmit}
                    noValidate
                    className="bg-[var(--blanco-puro)] border rounded-2xl p-6"
                    style={{ borderColor: "var(--borde-suave)" }}
                  >
                    <div className="mb-5">
                      <h2 className="text-lg font-bold mb-1">Recepción de mercancía</h2>
                      <p className="text-sm text-[var(--texto-secundario)]">
                        Registra las unidades entregadas por Skala Ice para actualizar tus
                        existencias.
                      </p>
                    </div>

                    <div className="mb-4">
                      <label
                        htmlFor="receive-product"
                        className="block text-sm font-semibold mb-1.5"
                      >
                        Producto recibido
                      </label>
                      <select
                        id="receive-product"
                        value={receiveProductNum}
                        onChange={(e) => {
                          setReceiveProductNum(e.target.value);
                          setReceiveError("");
                        }}
                        className="w-full min-h-11 px-3.5 rounded-lg border bg-[var(--blanco-hueso)] text-sm"
                        style={{ borderColor: "var(--borde-suave)" }}
                      >
                        {productos.map((p) => (
                          <option key={p.numero} value={String(p.numero)}>
                            {p.numero}. {p.nombre} ({p.existencias} uds.)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="mb-4">
                      <label htmlFor="receive-qty" className="block text-sm font-semibold mb-1.5">
                        Unidades recibidas
                      </label>
                      <input
                        id="receive-qty"
                        type="number"
                        min={1}
                        step={1}
                        value={receiveQtyInput}
                        onChange={(e) => {
                          setReceiveQtyInput(e.target.value);
                          setReceiveError("");
                        }}
                        className="w-full min-h-11 px-3.5 rounded-lg border bg-[var(--blanco-hueso)] text-sm font-mono-tabular"
                        style={{ borderColor: "var(--borde-suave)" }}
                      />
                      {selectedReceiveProduct && (
                        <span className="block mt-1.5 text-xs text-[var(--texto-secundario)]">
                          Existencias actuales: {selectedReceiveProduct.existencias} unidades.
                        </span>
                      )}
                    </div>

                    {receiveError && (
                      <p
                        role="alert"
                        className="mb-4 px-3 py-2.5 rounded-lg border text-sm font-medium"
                        style={{
                          backgroundColor: "var(--alerta-fondo)",
                          borderColor: "var(--alerta-borde)",
                          color: "var(--alerta-texto)",
                        }}
                      >
                        {receiveError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={receiveLoading}
                      className="w-full min-h-11 px-4 py-2.5 rounded-lg font-semibold text-sm text-[var(--blanco-hueso)] cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: "var(--azul-petroleo)" }}
                    >
                      {receiveLoading ? "Registrando recepción..." : "Confirmar recepción"}
                    </button>
                  </form>

                  <div className="flex flex-col gap-5">
                    <div
                      className="bg-[var(--blanco-puro)] border rounded-2xl p-6"
                      style={{ borderColor: "var(--borde-suave)" }}
                    >
                      <h2 className="text-base font-bold mb-4">Proyección de inventario</h2>
                      <dl className="flex flex-col gap-3 text-sm">
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">Producto</dt>
                          <dd className="font-semibold">
                            {selectedReceiveProduct ? selectedReceiveProduct.nombre : "—"}
                          </dd>
                        </div>
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">Existencias actuales</dt>
                          <dd className="font-semibold font-mono-tabular">
                            {selectedReceiveProduct
                              ? `${selectedReceiveProduct.existencias} uds.`
                              : "0 uds."}
                          </dd>
                        </div>
                        <div
                          className="flex justify-between gap-4 pb-2.5 border-b"
                          style={{ borderColor: "var(--borde-suave)" }}
                        >
                          <dt className="text-[var(--texto-secundario)]">Unidades a sumar</dt>
                          <dd className="font-semibold font-mono-tabular">
                            +{receiveQtyParsed || 0} uds.
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4 pt-1 text-base font-bold">
                          <dt>Existencias proyectadas</dt>
                          <dd className="font-mono-tabular">
                            {selectedReceiveProduct
                              ? `${selectedReceiveProduct.existencias + (receiveQtyParsed || 0)} uds.`
                              : "0 uds."}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {receiveConfirmation && (
                      <div
                        className="rounded-2xl border p-6"
                        style={{
                          backgroundColor: "var(--verde-pastel)",
                          borderColor: "#9DD693",
                          color: "var(--verde-pastel-texto)",
                        }}
                      >
                        <h3 className="text-base font-bold mb-3 flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5" />
                          <span>Mercancía registrada</span>
                        </h3>
                        <dl className="flex flex-col gap-2.5 text-sm">
                          <div className="flex justify-between">
                            <dt>Producto</dt>
                            <dd className="font-semibold">{receiveConfirmation.producto}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt>Unidades recibidas</dt>
                            <dd className="font-semibold font-mono-tabular">
                              +{receiveConfirmation.unidades_recibidas} uds.
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt>Existencias actuales</dt>
                            <dd className="font-semibold font-mono-tabular">
                              {receiveConfirmation.existencias_actuales} uds.
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {activeSection === "bajas" && (
                <section
                  className="bg-[var(--blanco-puro)] border rounded-2xl p-6"
                  style={{ borderColor: "var(--borde-suave)" }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
                    <div>
                      <h2 className="text-lg font-bold mb-1">Productos con existencias bajas</h2>
                      <p className="text-sm text-[var(--texto-secundario)]">
                        Sabores con {stockMinimo} unidades o menos que requieren reabastecimiento
                        con Skala Ice.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => fetchLowStock()}
                      className="min-h-10 px-4 py-2 rounded-lg border text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      style={{
                        backgroundColor: "var(--azul-claro)",
                        borderColor: "var(--azul-claro-borde)",
                        color: "var(--azul-petroleo)",
                      }}
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Verificar nuevamente</span>
                    </button>
                  </div>

                  {lowStockItems.length === 0 ? (
                    <div
                      className="rounded-xl border p-6"
                      style={{
                        backgroundColor: "var(--verde-pastel)",
                        borderColor: "#9DD693",
                        color: "var(--verde-pastel-texto)",
                      }}
                    >
                      <h3 className="text-base font-bold mb-1">
                        Todos los productos tienen existencias suficientes
                      </h3>
                      <p className="text-sm">
                        No se necesita reabastecimiento por el momento. Todas las paletas superan el
                        mínimo de {stockMinimo} unidades.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {lowStockItems.map((item) => (
                        <article
                          key={item.numero}
                          className="rounded-xl border p-5 flex flex-col gap-3"
                          style={{
                            backgroundColor: "var(--alerta-fondo)",
                            borderColor: "var(--alerta-borde)",
                          }}
                        >
                          <h3 className="text-base font-bold">
                            {item.numero}. {item.nombre}
                          </h3>
                          <div
                            className="flex items-center justify-between text-sm font-semibold"
                            style={{ color: "var(--alerta-texto)" }}
                          >
                            <span className="font-mono-tabular">
                              Existencias: {item.existencias} uds.
                            </span>
                            <span>¡Necesita reabastecimiento!</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setReceiveProductNum(String(item.numero));
                              setReceiveConfirmation(null);
                              setActiveSection("mercancia");
                            }}
                            className="min-h-10 px-4 py-2 rounded-lg border text-sm font-semibold cursor-pointer"
                            style={{
                              backgroundColor: "var(--azul-claro)",
                              borderColor: "var(--azul-claro-borde)",
                              color: "var(--azul-petroleo)",
                            }}
                          >
                            Recibir mercancía
                          </button>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </main>
          </div>
        </div>
      )}

      {/* Modal de confirmación para cerrar sesión */}
      {logoutModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-5"
          style={{ backgroundColor: "rgba(41, 76, 96, 0.42)" }}
        >
          <div
            className="w-full max-w-md bg-[var(--blanco-puro)] border rounded-2xl p-6"
            style={{ borderColor: "var(--borde-suave)" }}
          >
            <h2 id="logout-modal-title" className="text-lg font-bold mb-2">
              Salir del sistema
            </h2>
            <p className="text-sm text-[var(--texto-secundario)] mb-5">
              ¿Estás segur@ que deseas cerrar sesión y salir del sistema de inventario de Punto
              Paleta?
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLogoutModalOpen(false)}
                className="min-h-10 px-4 py-2 rounded-lg border text-sm font-semibold cursor-pointer"
                style={{ borderColor: "var(--borde-suave)" }}
              >
                Volver al inventario
              </button>
              <button
                type="button"
                onClick={() => {
                  clearSession();
                  addToast("Sesión cerrada correctamente. ¡Hasta pronto!", "info");
                }}
                className="min-h-10 px-4 py-2 rounded-lg text-sm font-semibold text-[var(--blanco-hueso)] cursor-pointer"
                style={{ backgroundColor: "var(--azul-petroleo)" }}
              >
                Sí, cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
