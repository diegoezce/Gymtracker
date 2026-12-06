import { useState, useEffect, useRef } from "react";
import { version } from "../../package.json";
import { C, MONO, SANS } from "../theme";
import { exportarRutina, importarRutina, resumenDias } from "@gymtracker/core/domain/compartir";
import {
  actualizarCompartido,
  diasDondeAparece,
  ejerciciosVinculables,
  quitarPierdeHistorial,
  crearDia,
  diaPierdeHistorial,
  moverEjercicioOrden,
  fusionarDias,
  convertirATiempo,
  eliminarEjercicioDeTodos,
} from "@gymtracker/core/domain/rutina";
import { achicar, faltaSubir, tieneImagen } from "@gymtracker/core/domain/imagen";
import { borrarFoto, guardarFoto, leerFoto, nuevoId } from "../storage/fotosLocal";
import { borrarRemota, subirFoto } from "../sync/fotos";
import { FotoEjercicio } from "./FotoEjercicio";
import { Marco } from "./Marco";
import { Cabecera } from "./Cabecera";
import { Boton } from "./Boton";
import { SelectorEjercicio } from "./SelectorEjercicio";
import {
  TOKEN_KEY,
  SYNC_KEY,
  AUTOSYNC_KEY,
  leerToken,
  leerAutoSync,
  obtenerToken,
  pushSesiones,
  construirSesiones,
  fetchRutina,
  pushRutina,
  probarConexion,
  HC_HOST,
} from "../sync/hcAdapter";

/* ── componentes primitivos ── */

function Label({ children }) {
  return (
    <div style={{ fontFamily: SANS, fontSize: 11, color: C.gris, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 5 }}>
      {children}
    </div>
  );
}

function NumInput({ value, onChange, step = 1, min = 0 }) {
  return (
    <input
      type="number"
      step={step}
      min={min}
      value={value ?? ""}
      onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))}
      style={{
        width: "100%",
        background: C.sup2,
        color: C.hueso,
        border: `1px solid ${C.linea}`,
        borderRadius: 4,
        padding: "10px 10px",
        fontFamily: MONO,
        fontSize: 16,
        boxSizing: "border-box",
        textAlign: "center",
        WebkitAppearance: "none",
      }}
    />
  );
}

function TextInput({ value, onChange, placeholder }) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      style={{
        width: "100%",
        background: "transparent",
        color: C.hueso,
        border: "none",
        borderBottom: `1px solid ${C.linea}`,
        padding: "6px 0",
        fontFamily: SANS,
        fontSize: 17,
        fontWeight: 600,
        boxSizing: "border-box",
        outline: "none",
      }}
    />
  );
}

function Toggle({ activo, onChange }) {
  return (
    <button
      onClick={() => onChange(!activo)}
      style={{
        width: 46,
        height: 26,
        borderRadius: 13,
        background: activo ? C.sodio : C.linea,
        border: "none",
        position: "relative",
        cursor: "pointer",
        flexShrink: 0,
        transition: "background 0.2s",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: activo ? 23 : 3,
          width: 20,
          height: 20,
          borderRadius: "50%",
          background: activo ? "#14120F" : C.gris,
          transition: "left 0.18s",
        }}
      />
    </button>
  );
}

/* ── campos técnica (compartido por todas las tarjetas) ── */

function CamposTecnica({ ej, onEditar }) {
  return (
    <>
      <div>
        <Label>Notas de técnica</Label>
        <textarea
          value={ej.tecnica ?? ""}
          onChange={(ev) => onEditar("tecnica", ev.target.value)}
          placeholder="Describe la ejecución, puntos clave, errores comunes…"
          rows={3}
          style={{
            width: "100%",
            background: C.sup2,
            color: C.hueso,
            border: `1px solid ${C.linea}`,
            borderRadius: 4,
            padding: "10px 12px",
            fontFamily: SANS,
            fontSize: 14,
            lineHeight: 1.5,
            boxSizing: "border-box",
            resize: "vertical",
            outline: "none",
          }}
        />
      </div>
      <FotoTecnica ej={ej} onEditar={onEditar} />
      <div>
        <Label>URL de imagen (opcional)</Label>
        <input
          type="url"
          value={ej.imagenUrl ?? ""}
          onChange={(ev) => onEditar("imagenUrl", ev.target.value)}
          placeholder="https://..."
          autoCapitalize="none"
          style={{
            width: "100%",
            background: C.sup2,
            color: C.hueso,
            border: `1px solid ${C.linea}`,
            borderRadius: 4,
            padding: "10px 12px",
            fontFamily: SANS,
            fontSize: 14,
            boxSizing: "border-box",
            outline: "none",
          }}
        />
      </div>
    </>
  );
}

/**
 * Foto de técnica sacada con la cámara del teléfono.
 *
 * El orden importa: primero se achica y se guarda en el teléfono, y recién
 * después se intenta subir. Así la foto ya sirve aunque no haya red, no
 * haya token, o el servidor todavía no tenga el endpoint — lo único que
 * falta en esos casos es el respaldo, y se puede reintentar.
 */
function FotoTecnica({ ej, onEditar }) {
  const [estado, setEstado] = useState("idle"); // idle | procesando | subiendo | error
  const [mensaje, setMensaje] = useState("");
  const archivoRef = useRef(null);
  const ocupado = estado === "procesando" || estado === "subiendo";

  async function subir(id, blob) {
    const token = leerToken();
    if (!token) {
      setEstado("idle");
      setMensaje("Guardada en el teléfono. Conectá Health Monitor para respaldarla.");
      return;
    }
    setEstado("subiendo");
    try {
      onEditar({ imagenId: id, imagenKey: await subirFoto(token, blob) });
      setEstado("idle");
      setMensaje("Guardada y respaldada.");
    } catch (e) {
      setEstado("idle");
      setMensaje(`Guardada en el teléfono. No se pudo respaldar: ${e.message}`);
    }
  }

  async function elegir(ev) {
    const file = ev.target.files?.[0];
    ev.target.value = ""; // sin esto, volver a elegir la misma foto no dispara nada
    if (!file) return;
    setEstado("procesando");
    setMensaje("");
    try {
      const blob = await achicar(file);
      // Reusar el id si ya había foto: la entrada vieja de IndexedDB se
      // reemplaza en vez de quedar huérfana ocupando lugar.
      const id = ej.imagenId ?? nuevoId();
      await guardarFoto(id, blob);
      onEditar({ imagenId: id, imagenKey: null }); // la remota, si había, ya no corresponde
      await subir(id, blob);
    } catch (e) {
      setEstado("error");
      setMensaje(`No se pudo procesar la foto: ${e.message}`);
    }
  }

  async function reintentar() {
    const blob = await leerFoto(ej.imagenId);
    if (!blob) {
      setMensaje("La foto ya no está en este teléfono.");
      return;
    }
    await subir(ej.imagenId, blob);
  }

  async function quitar() {
    const { imagenId, imagenKey } = ej;
    onEditar({ imagenId: null, imagenKey: null });
    setMensaje("");
    setEstado("idle");
    if (imagenId) borrarFoto(imagenId);
    const token = leerToken();
    // Si falla, queda un objeto huérfano de ~100 KB en R2. Prefiero eso a
    // trabar la UI por algo que el usuario no puede resolver.
    if (imagenKey && token) borrarRemota(token, imagenKey).catch(() => {});
  }

  return (
    <div>
      <Label>Foto de técnica</Label>
      {tieneImagen(ej) && (
        <FotoEjercicio
          ej={ej}
          style={{ width: "100%", maxHeight: 180, objectFit: "cover", borderRadius: 4, marginBottom: 8 }}
        />
      )}
      <input
        ref={archivoRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={elegir}
        style={{ display: "none" }}
      />
      <div style={{ display: "flex", gap: 8 }}>
        <button
          onClick={() => archivoRef.current?.click()}
          disabled={ocupado}
          style={{
            flex: 1,
            background: C.sup2,
            color: C.hueso,
            border: `1px solid ${C.linea}`,
            borderRadius: 4,
            padding: "10px 12px",
            fontFamily: SANS,
            fontSize: 14,
            cursor: ocupado ? "default" : "pointer",
            opacity: ocupado ? 0.5 : 1,
          }}
        >
          {estado === "procesando"
            ? "Procesando…"
            : estado === "subiendo"
              ? "Subiendo…"
              : ej.imagenId
                ? "Cambiar foto"
                : "Sacar foto"}
        </button>
        {ej.imagenId && (
          <button
            onClick={quitar}
            disabled={ocupado}
            style={{
              background: "none",
              color: C.gris,
              border: `1px solid ${C.linea}`,
              borderRadius: 4,
              padding: "10px 12px",
              fontFamily: SANS,
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            Quitar
          </button>
        )}
      </div>
      {faltaSubir(ej) && !ocupado && (
        <button
          onClick={reintentar}
          style={{
            marginTop: 6,
            background: "none",
            border: "none",
            color: C.sodio,
            fontFamily: SANS,
            fontSize: 12,
            padding: 0,
            cursor: "pointer",
          }}
        >
          Sólo está en el teléfono · reintentar respaldo
        </button>
      )}
      {mensaje && (
        <div style={{ marginTop: 6, fontFamily: SANS, fontSize: 12, color: estado === "error" ? C.oxido : C.gris }}>
          {mensaje}
        </div>
      )}
    </div>
  );
}

/* ── tarjeta de ejercicio ── */

const QUITAR_BTN = {
  background: "none",
  border: `1px solid #3a2a2a`,
  borderRadius: 4,
  color: "#c0392b",
  fontFamily: "ui-monospace, monospace",
  fontSize: 18,
  width: 36,
  height: 36,
  cursor: "pointer",
  flexShrink: 0,
  lineHeight: 1,
};

// Botón de borrar día: área táctil más grande que QUITAR_BTN — vive solo
// en el header del día, junto al chevron, sin otros controles cerca.
const QUITAR_DIA_BTN = {
  ...QUITAR_BTN,
  fontSize: 20,
  width: 44,
  height: 44,
};

const CONFIRM_BTN = {
  background: "none",
  border: `1px solid ${C.linea}`,
  borderRadius: 4,
  color: C.gris,
  fontFamily: SANS,
  fontSize: 13,
  padding: "7px 14px",
  cursor: "pointer",
};

const ORDEN_BTN = {
  background: "none",
  border: "none",
  color: C.gris,
  fontFamily: "ui-monospace, monospace",
  fontSize: 11,
  width: 26,
  height: 17,
  cursor: "pointer",
  lineHeight: 1,
  padding: 0,
};

function OrdenBotones({ idx, total, onMover }) {
  if (total < 2) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
      <button
        onClick={() => onMover(-1)}
        disabled={idx === 0}
        style={{ ...ORDEN_BTN, opacity: idx === 0 ? 0.25 : 1, cursor: idx === 0 ? "default" : "pointer" }}
      >
        ▲
      </button>
      <button
        onClick={() => onMover(1)}
        disabled={idx === total - 1}
        style={{ ...ORDEN_BTN, opacity: idx === total - 1 ? 0.25 : 1, cursor: idx === total - 1 ? "default" : "pointer" }}
      >
        ▼
      </button>
    </div>
  );
}

function CabeceraCard({ ej, diaId, dias, idx, total, onEditar, onQuitar, onMoverOrden }) {
  const [confirmando, setConfirmando] = useState(false);
  const e = (campo, valor) => onEditar(diaId, ej.id, campo, valor);
  const diaActual = dias.find((d) => d.id === diaId)?.nombre;
  const otrosDias = diasDondeAparece(dias, ej.id).filter((n) => n !== diaActual);

  // Sólo preguntamos si al sacarlo se pierde el historial: si está en otro
  // día, esa copia lo conserva y no hay nada que perder.
  const intentarQuitar = () => {
    if (quitarPierdeHistorial(dias, ej.id)) setConfirmando(true);
    else onQuitar(diaId, ej.id);
  };

  return (
    <>
      <div style={{ padding: "14px 14px 10px", display: "flex", gap: 10, alignItems: "center" }}>
        <div style={{ flex: 1 }}>
          <TextInput value={ej.nombre} onChange={(v) => e("nombre", v)} placeholder="Nombre del ejercicio" />
          {otrosDias.length > 0 && (
            <div style={{ fontFamily: SANS, fontSize: 11, color: C.sodio, marginTop: 4 }}>
              también en {otrosDias.join(", ")} · mismo peso/progreso
            </div>
          )}
        </div>
        {ej.tipo === "cardio" && (
          <span style={{ fontFamily: SANS, fontSize: 11, color: C.sodio, background: "#1a2a1a", borderRadius: 3, padding: "2px 6px", flexShrink: 0 }}>
            CARDIO
          </span>
        )}
        {ej.tipo === "tiempo" && (
          <span style={{ fontFamily: SANS, fontSize: 11, color: C.sodio, background: "#1a2a1a", borderRadius: 3, padding: "2px 6px", flexShrink: 0 }}>
            TIEMPO
          </span>
        )}
        <OrdenBotones idx={idx} total={total} onMover={(dir) => onMoverOrden(diaId, ej.id, dir)} />
        <button onClick={intentarQuitar} style={QUITAR_BTN}>×</button>
      </div>

      {confirmando && (
        <div style={{ padding: "12px 14px", background: "#2a1a1a", borderTop: `1px solid #3a2a2a` }}>
          <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.45 }}>
            Tiene {ej.historial.length}{" "}
            {ej.historial.length === 1 ? "sesión registrada" : "sesiones registradas"}. Si lo
            quitás se pierde ese historial.
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={() => setConfirmando(false)} style={CONFIRM_BTN}>
              Cancelar
            </button>
            <button
              onClick={() => { setConfirmando(false); onQuitar(diaId, ej.id); }}
              style={{ ...CONFIRM_BTN, color: "#c0392b", borderColor: "#3a2a2a" }}
            >
              Quitar igual
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function TarjetaCardio({ ej, diaId, dias, idx, total, onEditar, onQuitar, onMover, onMoverOrden }) {
  const [abierto, setAbierto] = useState(false);
  const e = (campo, valor) => onEditar(diaId, ej.id, campo, valor);

  return (
    <div style={{ background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, marginBottom: 8, overflow: "hidden" }}>
      <CabeceraCard ej={ej} diaId={diaId} dias={dias} idx={idx} total={total} onEditar={onEditar} onQuitar={onQuitar} onMoverOrden={onMoverOrden} />

      <div style={{ padding: "0 14px 12px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <div>
          <Label>Duración objetivo (min)</Label>
          <NumInput value={ej.duracionMin} onChange={(v) => e("duracionMin", v)} step={5} min={1} />
        </div>
        <div>
          <Label>Distancia objetivo (km)</Label>
          <NumInput value={ej.distanciaKm ?? 0} onChange={(v) => e("distanciaKm", v === 0 ? null : v)} step={0.5} />
        </div>
      </div>

      <button
        onClick={() => setAbierto((a) => !a)}
        style={{ width: "100%", background: "none", border: "none", borderTop: `1px solid ${C.linea}`, color: C.gris, fontFamily: SANS, fontSize: 12, padding: "8px 14px", cursor: "pointer", textAlign: "left", display: "flex", justifyContent: "space-between" }}
      >
        <span>Técnica{dias.length > 1 ? " · mover" : ""}</span>
        <span>{abierto ? "▲" : "▼"}</span>
      </button>
      {abierto && (
        <div style={{ padding: "10px 14px 14px", borderTop: `1px solid ${C.linea}`, display: "flex", flexDirection: "column", gap: 10 }}>
          <CamposTecnica ej={ej} onEditar={e} />
          {dias.length > 1 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {dias.filter((d) => d.id !== diaId).map((d) => (
                <button key={d.id} onClick={() => onMover(diaId, ej.id, d.id)}
                  style={{ background: "none", border: `1px solid ${C.linea}`, borderRadius: 4, color: C.gris, fontFamily: SANS, fontSize: 13, padding: "6px 12px", cursor: "pointer" }}>
                  → {d.nombre}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TarjetaTiempo({ ej, diaId, dias, idx, total, onEditar, onQuitar, onMover, onMoverOrden }) {
  const [abierto, setAbierto] = useState(false);
  const e = (campo, valor) => onEditar(diaId, ej.id, campo, valor);

  return (
    <div style={{ background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, marginBottom: 8, overflow: "hidden" }}>
      <CabeceraCard ej={ej} diaId={diaId} dias={dias} idx={idx} total={total} onEditar={onEditar} onQuitar={onQuitar} onMoverOrden={onMoverOrden} />

      {/* fila principal: series · objetivo · descanso */}
      <div style={{ padding: "0 14px 12px", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
        <div>
          <Label>Series</Label>
          <NumInput value={ej.series} onChange={(v) => e("series", v)} min={1} />
        </div>
        <div>
          <Label>Objetivo (s)</Label>
          <NumInput value={ej.duracionObjetivo} onChange={(v) => e("duracionObjetivo", v)} step={5} min={5} />
        </div>
        <div>
          <Label>Descanso</Label>
          <NumInput value={ej.descanso} onChange={(v) => e("descanso", v)} step={15} />
        </div>
      </div>

      {/* avanzado (colapsable) */}
      <button
        onClick={() => setAbierto((a) => !a)}
        style={{ width: "100%", background: "none", border: "none", borderTop: `1px solid ${C.linea}`, color: C.gris, fontFamily: SANS, fontSize: 12, padding: "8px 14px", cursor: "pointer", textAlign: "left", display: "flex", justifyContent: "space-between" }}
      >
        <span>Incremento{dias.length > 1 ? " · mover" : ""}</span>
        <span>{abierto ? "▲" : "▼"}</span>
      </button>

      {abierto && (
        <div style={{ padding: "12px 14px 14px", borderTop: `1px solid ${C.linea}`, display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <Label>Incremento (s)</Label>
            <NumInput value={ej.incremento} onChange={(v) => e("incremento", v)} step={5} min={5} />
          </div>

          <CamposTecnica ej={ej} onEditar={e} />

          {dias.length > 1 && (
            <div>
              <Label>Mover a otro día</Label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {dias
                  .filter((d) => d.id !== diaId)
                  .map((d) => (
                    <button
                      key={d.id}
                      onClick={() => onMover(diaId, ej.id, d.id)}
                      style={{ background: "none", border: `1px solid ${C.linea}`, borderRadius: 4, color: C.gris, fontFamily: SANS, fontSize: 13, padding: "6px 12px", cursor: "pointer" }}
                    >
                      → {d.nombre}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TarjetaFuerza({ ej, diaId, dias, idx, total, onEditar, onQuitar, onMover, onMoverOrden, onConvertirTiempo }) {
  const [abierto, setAbierto] = useState(false);
  const e = (campo, valor) => onEditar(diaId, ej.id, campo, valor);

  return (
    <div style={{ background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, marginBottom: 8, overflow: "hidden" }}>
      <CabeceraCard ej={ej} diaId={diaId} dias={dias} idx={idx} total={total} onEditar={onEditar} onQuitar={onQuitar} onMoverOrden={onMoverOrden} />

      {/* fila principal: series · reps · descanso */}
      <div style={{ padding: "0 14px 12px", display: "grid", gridTemplateColumns: "1fr 2fr 1fr", gap: 8 }}>
        <div>
          <Label>Series</Label>
          <NumInput value={ej.series} onChange={(v) => e("series", v)} min={1} />
        </div>
        <div>
          <Label>Reps (min – max)</Label>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <NumInput value={ej.repsMin} onChange={(v) => { e("repsMin", v); e("repsObjetivo", v); }} min={1} />
            <span style={{ color: C.gris, fontFamily: MONO, flexShrink: 0 }}>–</span>
            <NumInput value={ej.repsMax} onChange={(v) => e("repsMax", v)} min={1} />
          </div>
        </div>
        <div>
          <Label>Descanso</Label>
          <NumInput value={ej.descanso} onChange={(v) => e("descanso", v)} step={15} />
        </div>
      </div>

      {/* avanzado (colapsable) */}
      <button
        onClick={() => setAbierto((a) => !a)}
        style={{ width: "100%", background: "none", border: "none", borderTop: `1px solid ${C.linea}`, color: C.gris, fontFamily: SANS, fontSize: 12, padding: "8px 14px", cursor: "pointer", textAlign: "left", display: "flex", justifyContent: "space-between" }}
      >
        <span>Peso inicial · incremento{dias.length > 1 ? " · mover" : ""}</span>
        <span>{abierto ? "▲" : "▼"}</span>
      </button>

      {abierto && (
        <div style={{ padding: "12px 14px 14px", borderTop: `1px solid ${C.linea}`, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div>
              <Label>Peso inicial (kg)</Label>
              <NumInput value={ej.peso} onChange={(v) => e("peso", v)} step={2.5} />
            </div>
            <div>
              <Label>Incremento (kg)</Label>
              <NumInput value={ej.incremento} onChange={(v) => e("incremento", v)} step={0.5} min={0.5} />
            </div>
          </div>

          <CamposTecnica ej={ej} onEditar={e} />          <CamposTecnica ej={ej} onEditar={e} />

          {/* Planchas e isométricos se cargan a veces como ejercicios de
              fuerza, y entonces los segundos se muestran como repeticiones.
              La conversión es exacta: ese número ya era segundos. */}
          <ConvertirATiempo ej={ej} onConfirmar={() => onConvertirTiempo(ej.id)} />


          {dias.length > 1 && (
            <div>
              <Label>Mover a otro día</Label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {dias
                  .filter((d) => d.id !== diaId)
                  .map((d) => (
                    <button
                      key={d.id}
                      onClick={() => onMover(diaId, ej.id, d.id)}
                      style={{ background: "none", border: `1px solid ${C.linea}`, borderRadius: 4, color: C.gris, fontFamily: SANS, fontSize: 13, padding: "6px 12px", cursor: "pointer" }}
                    >
                      → {d.nombre}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ConvertirATiempo({ ej, onConfirmar }) {
  const [confirmando, setConfirmando] = useState(false);
  const sesiones = ej.historial?.length ?? 0;

  if (!confirmando) {
    return (
      <button
        onClick={() => setConfirmando(true)}
        style={{ background: "none", border: "none", color: C.gris, fontFamily: SANS, fontSize: 12, padding: 0, textAlign: "left", cursor: "pointer", textDecoration: "underline" }}
      >
        Es un ejercicio por tiempo, no por repeticiones
      </button>
    );
  }

  return (
    <div style={{ background: C.sup, border: `1px solid ${C.sodio}`, borderRadius: 6, padding: "12px 14px" }}>
      <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.5 }}>
        Pasa <b>{ej.nombre}</b> a ejercicio por tiempo: vas a registrar segundos en vez de
        repeticiones, y la progresión sube la duración en lugar del peso.
        {sesiones > 0 && ` Las ${sesiones} sesiones guardadas se convierten (${ej.repsMax ?? ej.repsMin} reps pasan a ser ${ej.repsMax ?? ej.repsMin} segundos).`}
        {" "}Se descartan el peso y el rango de reps, que dejan de aplicar.
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <Boton tono="fuerte" alto={44} onClick={onConfirmar}>Convertir</Boton>
        <Boton tono="fantasma" alto={44} onClick={() => setConfirmando(false)}>Cancelar</Boton>
      </div>
    </div>
  );
}

function TarjetaEjercicio(props) {
  if (props.ej.tipo === "cardio") return <TarjetaCardio {...props} />;
  if (props.ej.tipo === "tiempo") return <TarjetaTiempo {...props} />;
  return <TarjetaFuerza {...props} />;
}

/* ── panel administrar ejercicios ── */

// Lista deduplicada por id de todo ejercicio del plan (sin importar en
// cuántos días esté vinculado), con administración centralizada: cada
// copia por día se edita con las mismas tarjetas que ya usa la lista de
// días de abajo, y se agrega una acción para borrarlo de todos los días
// a la vez (hoy sólo existe "quitar de este día" por día).
function PanelEjercicios({ dias, editar, quitarEjercicio, moverEjercicio, moverOrden, convertirTiempo, onEliminar, onCrear }) {
  const [expandido, setExpandido] = useState(null);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(null);

  const vistos = new Set();
  const ejercicios = dias
    .flatMap((d) => d.ejercicios)
    .filter((e) => {
      if (vistos.has(e.id)) return false;
      vistos.add(e.id);
      return true;
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre));

  return (
    <div style={{ marginTop: 36, paddingTop: 24, borderTop: `1px solid ${C.linea}` }}>
      <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.hueso, marginBottom: 16 }}>
        Ejercicios
      </div>

      {ejercicios.length === 0 ? (
        <p style={{ fontFamily: SANS, color: C.gris, fontSize: 14, lineHeight: 1.5 }}>
          Todavía no hay ejercicios.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
          {ejercicios.map((ej) => {
            const enDias = dias.filter((d) => d.ejercicios.some((e) => e.id === ej.id));
            const abierto = expandido === ej.id;
            return (
              <div key={ej.id} style={{ background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, overflow: "hidden" }}>
                <button
                  onClick={() => setExpandido(abierto ? null : ej.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    background: "none",
                    border: "none",
                    padding: "14px 16px",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    WebkitTapHighlightColor: "transparent",
                  }}
                >
                  <div>
                    <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, color: C.hueso }}>{ej.nombre}</div>
                    <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris, marginTop: 4 }}>
                      {enDias.map((d) => d.nombre).join(" · ")}
                    </div>
                  </div>
                  <span style={{ color: C.gris, fontFamily: "ui-monospace, monospace", fontSize: 14, flexShrink: 0 }}>
                    {abierto ? "▲" : "▼"}
                  </span>
                </button>

                {abierto && (
                  <div style={{ padding: "0 12px 14px" }}>
                    {enDias.map((d) => {
                      const ejEnDia = d.ejercicios.find((e) => e.id === ej.id);
                      return (
                        <div key={d.id}>
                          {enDias.length > 1 && (
                            <div style={{ fontFamily: SANS, fontSize: 11, color: C.gris, textTransform: "uppercase", letterSpacing: "0.08em", margin: "10px 0 6px" }}>
                              {d.nombre}
                            </div>
                          )}
                          <TarjetaEjercicio
                            ej={ejEnDia}
                            diaId={d.id}
                            dias={dias}
                            idx={0}
                            total={1}
                            onEditar={editar}
                            onConvertirTiempo={convertirTiempo}
                            onQuitar={quitarEjercicio}
                            onMover={moverEjercicio}
                            onMoverOrden={moverOrden}
                          />
                        </div>
                      );
                    })}

                    {confirmandoEliminar === ej.id ? (
                      <div style={{ padding: "12px 14px", background: "#2a1a1a", border: `1px solid #3a2a2a`, borderRadius: 6, marginTop: 4 }}>
                        <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.45 }}>
                          Se borra de {enDias.length > 1 ? `los ${enDias.length} días donde aparece` : `"${enDias[0].nombre}"`}
                          {ej.historial.length > 0
                            ? `, junto con ${ej.historial.length} ${ej.historial.length === 1 ? "sesión registrada" : "sesiones registradas"}`
                            : ""}
                          . No se puede deshacer.
                        </div>
                        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                          <button onClick={() => setConfirmandoEliminar(null)} style={CONFIRM_BTN}>
                            Cancelar
                          </button>
                          <button
                            onClick={() => { onEliminar(ej.id); setConfirmandoEliminar(null); setExpandido(null); }}
                            style={{ ...CONFIRM_BTN, color: "#c0392b", borderColor: "#3a2a2a" }}
                          >
                            Eliminar igual
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmandoEliminar(ej.id)}
                        style={{ width: "100%", marginTop: 4, background: "none", border: `1px solid #3a2a2a`, borderRadius: 4, color: "#c0392b", fontFamily: SANS, fontSize: 13, padding: "10px 0", cursor: "pointer" }}
                      >
                        Eliminar ejercicio{enDias.length > 1 ? " de todos los días" : ""}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <button
        onClick={onCrear}
        style={{ width: "100%", background: "none", border: `1px dashed ${C.sodio}`, borderRadius: 6, color: C.sodio, fontFamily: SANS, fontSize: 15, fontWeight: 600, padding: "15px 0", cursor: "pointer" }}
      >
        + Crear ejercicio
      </button>
    </div>
  );
}

/* ── panel compartir rutina ── */

function PanelCompartir({ dias, onImportar }) {
  const [modo, setModo] = useState(null); // null | "importar"
  const [texto, setTexto] = useState("");
  const [preview, setPreview] = useState(null); // dias parseados esperando confirmación
  const [error, setError] = useState("");
  const [copiado, setCopiado] = useState(false);
  const textareaRef = useRef(null);

  async function exportar() {
    const json = exportarRutina(dias);
    if (navigator.share) {
      try {
        await navigator.share({ title: "Mi rutina de gym", text: json });
        return;
      } catch {
        // si cancela o falla, copiamos al clipboard
      }
    }
    await navigator.clipboard.writeText(json);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  function parsear() {
    setError("");
    try {
      const nuevos = importarRutina(texto, dias);
      setPreview(nuevos);
    } catch (e) {
      setError(e.message);
    }
  }

  function confirmarImport() {
    onImportar(preview);
    setPreview(null);
    setTexto("");
    setModo(null);
  }

  return (
    <div style={{ marginTop: 36, paddingTop: 24, borderTop: `1px solid ${C.linea}` }}>
      <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.hueso, marginBottom: 16 }}>
        Compartir rutina
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Boton tono="fuerte" alto={54} onClick={exportar}>
          {copiado ? "Copiado al portapapeles" : "Exportar mi rutina"}
        </Boton>

        <Boton
          tono="fantasma"
          alto={46}
          onClick={() => { setModo(modo === "importar" ? null : "importar"); setError(""); setPreview(null); setTexto(""); }}
        >
          {modo === "importar" ? "Cancelar importación" : "Importar rutina"}
        </Boton>

        {modo === "importar" && !preview && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontFamily: SANS, fontSize: 12, color: C.gris, lineHeight: 1.5 }}>
              Pegá el JSON que te compartieron y tocá "Previsualizar".
            </div>
            <textarea
              ref={textareaRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={6}
              placeholder='{"v":1,"dias":[...]}'
              style={{
                width: "100%",
                background: C.sup2,
                color: C.hueso,
                border: `1px solid ${C.linea}`,
                borderRadius: 4,
                padding: "10px 12px",
                fontFamily: MONO,
                fontSize: 12,
                boxSizing: "border-box",
                resize: "vertical",
                outline: "none",
              }}
            />
            <Boton tono="neutro" alto={46} onClick={parsear}>
              Previsualizar
            </Boton>
            {error && (
              <div style={{ fontFamily: SANS, fontSize: 13, color: C.oxido }}>{error}</div>
            )}
          </div>
        )}

        {preview && (
          <div style={{ background: C.sup, border: `1px solid ${C.sodio}`, borderRadius: 6, padding: "12px 14px" }}>
            <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.5 }}>
              Tu rutina local ({resumenDias(dias)}) se reemplaza por la importada ({resumenDias(preview)}).
              El historial de los ejercicios que coincidan se conserva.
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button
                onClick={() => { setPreview(null); setModo(null); }}
                style={{ background: "none", border: `1px solid ${C.linea}`, borderRadius: 4, color: C.gris, fontFamily: SANS, fontSize: 13, padding: "7px 14px", cursor: "pointer" }}
              >
                Cancelar
              </button>
              <button
                onClick={confirmarImport}
                style={{ background: "none", border: `1px solid ${C.sodio}`, borderRadius: 4, color: C.sodio, fontFamily: SANS, fontSize: 13, padding: "7px 14px", cursor: "pointer" }}
              >
                Importar igual
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── panel de sync ── */

const contarRutina = (ds) => ({
  dias: ds.length,
  ejercicios: ds.reduce((n, d) => n + d.ejercicios.length, 0),
});

// "3 días, 17 ejercicios" / "1 día, 1 ejercicio"
const resumenRutina = (ds) => {
  const { dias: d, ejercicios: e } = contarRutina(ds);
  return `${d} día${d !== 1 ? "s" : ""}, ${e} ejercicio${e !== 1 ? "s" : ""}`;
};

function SyncPanel({ dias, traerHistorialDeHC, aplicarRutinaDeHC }) {
  const [token, setToken] = useState(leerToken);
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [estado, setEstado] = useState("idle");
  const [mensaje, setMensaje] = useState("");
  const [autoSync, setAutoSync] = useState(leerAutoSync);
  const [rutinaHC, setRutinaHC] = useState(null); // bajada, esperando confirmación de traer
  const [envioPendiente, setEnvioPendiente] = useState(null); // rutina remota que se pisaría al enviar
  const [diag, setDiag] = useState(null); // resultado de probarConexion()
  const ultimaSync = localStorage.getItem(SYNC_KEY);

  function toggleAutoSync(v) {
    localStorage.setItem(AUTOSYNC_KEY, v ? "1" : "0");
    setAutoSync(v);
  }

  async function diagnosticar() {
    setEstado("cargando"); setMensaje(""); setDiag(null);
    setDiag(await probarConexion());
    setEstado("idle");
  }

  async function conectar() {
    setEstado("cargando"); setMensaje("");
    try {
      const t = await obtenerToken(usuario, clave);
      localStorage.setItem(TOKEN_KEY, t);
      setToken(t); setUsuario(""); setClave("");
      setEstado("ok"); setMensaje("Conectado.");
    } catch (e) { setEstado("error"); setMensaje(e.message); }
  }

  async function sincronizar() {
    setEstado("cargando"); setMensaje("");
    try {
      const data = await pushSesiones(token, construirSesiones(dias));
      const ahora = new Date().toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
      localStorage.setItem(SYNC_KEY, ahora);
      setEstado("ok");
      setMensaje(`${data.count} sesión${data.count !== 1 ? "es" : ""} sincronizada${data.count !== 1 ? "s" : ""}.`);
    } catch (e) {
      if (e.message === "401") { localStorage.removeItem(TOKEN_KEY); setToken(null); }
      setEstado("error"); setMensaje(e.message === "401" ? "Token expirado. Volvé a conectarte." : e.message);
    }
  }

  async function traerHistorial() {
    setEstado("cargando"); setMensaje("");
    try {
      const count = await traerHistorialDeHC();
      setEstado("ok");
      setMensaje(`${count} sesión${count !== 1 ? "es" : ""} recuperada${count !== 1 ? "s" : ""}.`);
    } catch (e) {
      if (e.message === "401") { localStorage.removeItem(TOKEN_KEY); setToken(null); }
      setEstado("error"); setMensaje(e.message);
    }
  }

  // Dos fases: bajamos la rutina primero para poder mostrar en la
  // confirmación qué se va a reemplazar por qué.
  async function pedirRutina() {
    setEstado("cargando"); setMensaje(""); setRutinaHC(null);
    try {
      const { rutina } = await fetchRutina(token);
      if (!rutina?.length) {
        setEstado("error");
        setMensaje("No hay ninguna rutina guardada en HC todavía.");
        return;
      }
      setRutinaHC(rutina);
      setEstado("idle");
    } catch (e) {
      if (e.message === "401") { localStorage.removeItem(TOKEN_KEY); setToken(null); }
      setEstado("error"); setMensaje(e.message === "401" ? "Token expirado. Volvé a conectarte." : e.message);
    }
  }

  function confirmarRutina() {
    const resumen = resumenRutina(rutinaHC);
    aplicarRutinaDeHC(rutinaHC);
    setRutinaHC(null);
    setEstado("ok");
    setMensaje(`Rutina traída de HC: ${resumen}.`);
  }

  async function enviarRutina() {
    const resumen = resumenRutina(dias);
    await pushRutina(token, dias);
    setEnvioPendiente(null);
    setEstado("ok");
    setMensaje(`Rutina enviada a HC: ${resumen}.`);
  }

  // pushRutina reemplaza lo que haya en HC, así que primero miramos qué hay
  // del otro lado: si ya existe una rutina, pedimos confirmación.
  async function pedirEnviarRutina() {
    setEstado("cargando"); setMensaje(""); setEnvioPendiente(null);
    try {
      const { rutina } = await fetchRutina(token);
      if (!rutina?.length) {
        await enviarRutina(); // no hay nada que pisar
        return;
      }
      setEnvioPendiente(rutina);
      setEstado("idle");
    } catch (e) {
      if (e.message === "401") { localStorage.removeItem(TOKEN_KEY); setToken(null); }
      setEstado("error"); setMensaje(e.message === "401" ? "Token expirado. Volvé a conectarte." : e.message);
    }
  }

  async function confirmarEnvio() {
    setEstado("cargando"); setMensaje("");
    try {
      await enviarRutina();
    } catch (e) {
      if (e.message === "401") { localStorage.removeItem(TOKEN_KEY); setToken(null); }
      setEstado("error"); setMensaje(e.message === "401" ? "Token expirado. Volvé a conectarte." : e.message);
    }
  }

  function desconectar() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SYNC_KEY);
    setToken(null); setEstado("idle"); setMensaje("");
  }

  const cargando = estado === "cargando";

  return (
    <div style={{ marginTop: 36, paddingTop: 24, borderTop: `1px solid ${C.linea}` }}>
      <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.hueso, marginBottom: 4 }}>
        Health Monitor
      </div>
      <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris, marginBottom: 16 }}>
        Servidor: <span style={{ color: C.hueso }}>{HC_HOST}</span>
      </div>

      {!token ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input
            placeholder="Usuario"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            autoCapitalize="none"
            style={{ width: "100%", background: C.sup2, color: C.hueso, border: `1px solid ${C.linea}`, borderRadius: 4, padding: "14px 12px", fontFamily: SANS, fontSize: 16, boxSizing: "border-box" }}
          />
          <input
            placeholder="Contraseña"
            type="password"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            style={{ width: "100%", background: C.sup2, color: C.hueso, border: `1px solid ${C.linea}`, borderRadius: 4, padding: "14px 12px", fontFamily: SANS, fontSize: 16, boxSizing: "border-box" }}
          />
          <div style={{ marginTop: 4 }}>
            <Boton tono={cargando ? "neutro" : "fuerte"} alto={54} onClick={conectar} style={{ opacity: cargando ? 0.5 : 1 }}>
              {cargando ? "Conectando…" : "Conectar"}
            </Boton>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {/* auto-sync toggle */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, padding: "12px 14px" }}>
            <div>
              <div style={{ fontFamily: SANS, fontSize: 15, color: C.hueso }}>Sync automática</div>
              <div style={{ fontFamily: SANS, fontSize: 12, color: C.gris, marginTop: 2 }}>
                Sube las sesiones al cerrar cada ejercicio
              </div>
            </div>
            <Toggle activo={autoSync} onChange={toggleAutoSync} />
          </div>

          {ultimaSync && (
            <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris }}>
              Última sync: <span style={{ color: C.hueso }}>{ultimaSync}</span>
            </div>
          )}

          <Boton tono={cargando ? "neutro" : "fuerte"} alto={54} onClick={sincronizar} style={{ opacity: cargando ? 0.5 : 1 }}>
            {cargando ? "Sincronizando…" : "Sincronizar ahora"}
          </Boton>

          <Boton tono="fantasma" alto={46} onClick={pedirRutina} style={{ opacity: cargando ? 0.5 : 1 }}>
            Traer rutina de HC
          </Boton>

          {rutinaHC && (
            <div style={{ background: C.sup, border: `1px solid ${C.sodio}`, borderRadius: 6, padding: "12px 14px" }}>
              <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.5 }}>
                Tu rutina local ({resumenRutina(dias)}) se reemplaza por la de HC (
                {resumenRutina(rutinaHC)}). El historial de los ejercicios que coincidan se
                conserva.
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={() => { setRutinaHC(null); setMensaje(""); }} style={CONFIRM_BTN}>
                  Cancelar
                </button>
                <button onClick={confirmarRutina} style={{ ...CONFIRM_BTN, color: C.sodio, borderColor: C.sodio }}>
                  Traer igual
                </button>
              </div>
            </div>
          )}

          <Boton tono="fantasma" alto={46} onClick={pedirEnviarRutina} style={{ opacity: cargando ? 0.5 : 1 }}>
            Enviar rutina a HC
          </Boton>

          {envioPendiente && (
            <div style={{ background: C.sup, border: `1px solid ${C.sodio}`, borderRadius: 6, padding: "12px 14px" }}>
              <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.5 }}>
                La rutina que hay en HC ({resumenRutina(envioPendiente)}) se reemplaza por la tuya
                ({resumenRutina(dias)}).
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={() => { setEnvioPendiente(null); setMensaje(""); }} style={CONFIRM_BTN}>
                  Cancelar
                </button>
                <button onClick={confirmarEnvio} style={{ ...CONFIRM_BTN, color: C.sodio, borderColor: C.sodio }}>
                  Enviar igual
                </button>
              </div>
            </div>
          )}

          <Boton tono="fantasma" alto={46} onClick={traerHistorial} style={{ opacity: cargando ? 0.5 : 1 }}>
            Traer historial de HC
          </Boton>

          <div style={{ fontFamily: SANS, fontSize: 12, color: C.gris, lineHeight: 1.5 }}>
            En un dispositivo nuevo: primero traé la rutina, después el historial.
            La rutina sólo se envía cuando lo pedís acá.
          </div>

          <button
            onClick={desconectar}
            style={{ background: "none", border: "none", color: C.gris, fontFamily: SANS, fontSize: 13, cursor: "pointer", textAlign: "left", padding: "4px 0" }}
          >
            Desconectar cuenta
          </button>
        </div>
      )}

      {mensaje && (
        <div style={{ marginTop: 12, fontFamily: SANS, fontSize: 14, color: estado === "error" ? C.oxido : C.verde }}>
          {mensaje}
        </div>
      )}

      {/* Cuando la sync falla, desde la UI se ven iguales tres causas muy
          distintas: sin red, servidor caído o servidor que bloquea a la app.
          Este botón las separa sin tener que abrir la consola del browser. */}
      <div style={{ marginTop: 14 }}>
        <Boton tono="fantasma" alto={44} onClick={diagnosticar} style={{ opacity: cargando ? 0.5 : 1 }}>
          Probar conexión
        </Boton>
      </div>

      {diag && (
        <div
          style={{
            marginTop: 10,
            fontFamily: SANS,
            fontSize: 13,
            lineHeight: 1.5,
            color: diag.estado === "ok" ? C.verde : C.oxido,
          }}
        >
          {diag.mensaje}
        </div>
      )}
    </div>
  );
}

function esStandalone() {
  return (
    window.navigator.standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches === true
  );
}

function NotificacionesPanel() {
  const soportado = "Notification" in window;
  const [permiso, setPermiso] = useState(soportado ? Notification.permission : null);
  const [pidiendo, setPidiendo] = useState(false);
  const [prueba, setPrueba] = useState("idle"); // idle | enviada | sin-sw | error

  // Si va a Ajustes del iPhone a desbloquearlas y vuelve, la app se reanuda
  // sin recargar: hay que releer el permiso al volver a primer plano.
  useEffect(() => {
    if (!soportado) return;
    const releer = () => {
      if (document.visibilityState === "visible") setPermiso(Notification.permission);
    };
    document.addEventListener("visibilitychange", releer);
    window.addEventListener("focus", releer);
    return () => {
      document.removeEventListener("visibilitychange", releer);
      window.removeEventListener("focus", releer);
    };
  }, [soportado]);

  // OJO: requestPermission() tiene que salir de un gesto real del usuario.
  // Se llama sincrónicamente dentro del onClick, sin ningún await antes.
  function activar() {
    const aplicar = (r) => {
      setPermiso(r ?? Notification.permission);
      setPidiendo(false);
    };
    try {
      const p = Notification.requestPermission(aplicar); // forma legacy con callback
      setPidiendo(true);
      if (p && typeof p.then === "function") p.then(aplicar, () => aplicar());
    } catch (_) {
      aplicar();
    }
  }

  // Manda la notificación por el mismo camino que el timer real (service
  // worker + setTimeout) para probar la cadena completa, no sólo el permiso.
  async function probar() {
    setPrueba("idle");
    try {
      if (!("serviceWorker" in navigator)) { setPrueba("sin-sw"); return; }
      const existe = await navigator.serviceWorker.getRegistration();
      if (!existe) { setPrueba("sin-sw"); return; }
      const reg = await navigator.serviceWorker.ready;
      if (!reg.active) { setPrueba("error"); return; }
      reg.active.postMessage({
        type: "SCHEDULE_NOTIFICATION",
        tag: "prueba-notif",
        title: "Prueba de notificación",
        body: "Si ves esto, el aviso de fin de descanso te va a llegar.",
        timestamp: Date.now() + 5000,
      });
      setPrueba("enviada");
    } catch (_) {
      setPrueba("error");
    }
  }

  const mensajePrueba = {
    enviada: "Listo — bloqueá la pantalla ahora. En 5 segundos tiene que sonar.",
    "sin-sw": "No hay service worker activo. Recargá la app y probá de nuevo.",
    error: "No se pudo enviar la prueba.",
  }[prueba];

  return (
    <div style={{ marginTop: 36, paddingTop: 24, borderTop: `1px solid ${C.linea}` }}>
      <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.hueso, marginBottom: 16 }}>
        Notificaciones
      </div>

      {!soportado && (
        <div style={{ fontFamily: SANS, fontSize: 13, color: C.gris, lineHeight: 1.5 }}>
          {esStandalone()
            ? "Este dispositivo no soporta notificaciones web."
            : "En iOS las notificaciones sólo funcionan con la app instalada. Tocá Compartir → Agregar a inicio, y abrila desde el ícono de la pantalla de inicio."}
        </div>
      )}

      {soportado && permiso === "default" && (
        <>
          <div style={{ fontFamily: SANS, fontSize: 13, color: C.gris, lineHeight: 1.5, marginBottom: 14 }}>
            Te avisamos cuando termina el descanso, aunque tengas la pantalla apagada o
            estés en otra app. iOS te va a preguntar si permitís las notificaciones:
            tocá <span style={{ color: C.hueso }}>Permitir</span>. Si tocás
            "No permitir" no se puede volver a pedir desde acá.
          </div>
          <Boton
            tono={pidiendo ? "neutro" : "fuerte"}
            alto={48}
            onClick={activar}
            style={{ opacity: pidiendo ? 0.5 : 1 }}
          >
            {pidiendo ? "Esperando…" : "Activar notificaciones"}
          </Boton>
        </>
      )}

      {soportado && permiso === "granted" && (
        <>
          <div style={{ fontFamily: SANS, fontSize: 13, color: C.verde, marginBottom: 14 }}>
            Activadas. Vas a recibir el aviso al terminar cada descanso.
          </div>
          <Boton tono="fantasma" alto={48} onClick={probar}>
            Probar (llega en 5 segundos)
          </Boton>
          {mensajePrueba && (
            <div
              style={{
                marginTop: 10,
                fontFamily: SANS,
                fontSize: 13,
                lineHeight: 1.5,
                color: prueba === "enviada" ? C.verde : C.oxido,
              }}
            >
              {mensajePrueba}
            </div>
          )}
        </>
      )}

      {soportado && permiso === "denied" && (
        <div style={{ fontFamily: SANS, fontSize: 13, color: C.gris, lineHeight: 1.5 }}>
          <div style={{ color: C.oxido, marginBottom: 8 }}>Bloqueadas.</div>
          iOS no deja volver a pedirlas desde la app: hay que habilitarlas a mano en{" "}
          <span style={{ color: C.hueso }}>
            Ajustes del iPhone → Notificaciones → Gym → Permitir notificaciones
          </span>
          . Después volvé acá y el estado se actualiza solo.
          <div style={{ marginTop: 8 }}>
            No borres ni reinstales la app para resetear el permiso: se pierde todo el
            historial guardado en el teléfono.
          </div>
        </div>
      )}
    </div>
  );
}

function VersionPanel() {
  const [estado, setEstado] = useState("idle"); // idle | buscando | al-dia | actualizando | error | sin-sw
  const cargando = estado === "buscando";

  async function buscarActualizaciones() {
    setEstado("buscando");
    try {
      if (!("serviceWorker" in navigator)) { setEstado("sin-sw"); return; }
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) { setEstado("sin-sw"); return; }
      await reg.update();
      // el fetch de reg.update() puede resolver antes de que el SW nuevo
      // termine de instalarse y quede "waiting" — le damos un margen corto.
      for (let i = 0; i < 10 && !reg.waiting; i++) {
        await new Promise((r) => setTimeout(r, 400));
      }
      if (reg.waiting) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
        setEstado("actualizando");
      } else {
        setEstado("al-dia");
      }
    } catch (e) {
      setEstado("error");
    }
  }

  const mensaje = {
    "al-dia": "Ya tenés la última versión.",
    actualizando: "Hay una versión nueva — actualizando, la app se va a recargar sola.",
    error: "No se pudo chequear. Probá de nuevo.",
    "sin-sw": "Esta vista previa no tiene actualización automática disponible.",
  }[estado];

  return (
    <div style={{ marginTop: 36, paddingTop: 24, borderTop: `1px solid ${C.linea}` }}>
      <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.hueso, marginBottom: 16 }}>
        Versión
      </div>
      <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris, marginBottom: 12 }}>
        Instalada: <span style={{ color: C.hueso }}>v{version}</span>
      </div>
      <Boton
        tono={cargando ? "neutro" : "fantasma"}
        alto={48}
        onClick={buscarActualizaciones}
        style={{ opacity: cargando ? 0.5 : 1 }}
      >
        {cargando ? "Buscando…" : "Buscar actualizaciones"}
      </Boton>
      {mensaje && (
        <div style={{ marginTop: 10, fontFamily: SANS, fontSize: 13, color: estado === "error" ? C.oxido : C.verde }}>
          {mensaje}
        </div>
      )}
    </div>
  );
}

function SelectorFusionDia({ dia, candidatos, onConfirmar, volver }) {
  const [elegido, setElegido] = useState(null);

  if (elegido) {
    return (
      <Marco>
        <Cabecera izq="Fusionar días" onSalir={() => setElegido(null)} />
        <div style={{ padding: "8px 20px 40px" }}>
          <div style={{ padding: "14px 16px", background: "#2a1a1a", border: `1px solid #3a2a2a`, borderRadius: 6 }}>
            <div style={{ fontFamily: SANS, fontSize: 14, color: C.hueso, lineHeight: 1.5 }}>
              Se va a fusionar <strong>"{elegido.nombre}"</strong> con <strong>"{dia.nombre}"</strong>.
              Los ejercicios de ambos quedan juntos bajo <strong>"{dia.nombre}"</strong> y "{elegido.nombre}"
              desaparece. Los que ya compartían los dos días no se duplican. No se puede deshacer.
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button onClick={() => setElegido(null)} style={CONFIRM_BTN}>Cancelar</button>
              <button
                onClick={() => onConfirmar(elegido.id)}
                style={{ ...CONFIRM_BTN, color: "#c0392b", borderColor: "#3a2a2a" }}
              >
                Sí, fusionar
              </button>
            </div>
          </div>
        </div>
      </Marco>
    );
  }

  return (
    <Marco>
      <Cabecera izq="Fusionar con..." onSalir={volver} />
      <div style={{ padding: "8px 20px 40px" }}>
        {candidatos.length === 0 ? (
          <p style={{ fontFamily: SANS, color: C.gris, fontSize: 14, marginTop: 20, lineHeight: 1.5 }}>
            No hay otro día para fusionar.
          </p>
        ) : (
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {candidatos.map((c) => (
              <button
                key={c.id}
                onClick={() => setElegido(c)}
                style={{ width: "100%", textAlign: "left", background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, padding: "14px 16px", cursor: "pointer", WebkitTapHighlightColor: "transparent" }}
              >
                <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, color: C.hueso }}>{c.nombre}</div>
                <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris, marginTop: 4 }}>
                  {c.ejercicios.length} ejercicio{c.ejercicios.length !== 1 ? "s" : ""}
                </div>
              </button>
            ))}
          </div>
        )}
        <div style={{ marginTop: 20 }}>
          <Boton tono="fantasma" alto={54} onClick={volver}>Cancelar</Boton>
        </div>
      </div>
    </Marco>
  );
}

/* ── pantalla principal ── */

// Campos compartidos entre copias del mismo ejercicio en distintos días —
// ver actualizarCompartido en domain/rutina.js.
const CAMPOS_COMPARTIDOS = new Set(["nombre", "peso", "incremento", "repsObjetivo", "duracionObjetivo", "tecnica", "imagenUrl", "imagenId", "imagenKey"]);

export function Ajustes({ dias, setDias, agregarEjercicioADia, traerHistorialDeHC, aplicarRutinaDeHC, onImportarRutina, volver }) {
  const [agregandoEnDia, setAgregandoEnDia] = useState(null);
  const [confirmandoQuitarDia, setConfirmandoQuitarDia] = useState(null);
  const [fusionandoDia, setFusionandoDia] = useState(null);
  const [creandoEjercicio, setCreandoEjercicio] = useState(false);
  // Colapsado por default (la lista de días se hace larga); un día recién
  // creado se abre solo, para poder cargarle ejercicios sin un tap extra.
  const [colapsados, setColapsados] = useState({});
  const estaColapsado = (diaId) => colapsados[diaId] ?? true;
  const toggleColapsado = (diaId) => setColapsados((c) => ({ ...c, [diaId]: !estaColapsado(diaId) }));

  // Un campo suelto —editar("peso", 80)— o varios de una —editar({ imagenId,
  // imagenKey }). La foto necesita lo segundo: dos llamadas seguidas se
  // pisarían, porque la segunda parte del mismo `dias` del render que la
  // primera. Un objeto tiene que traer sólo campos compartidos o sólo
  // propios del día, no mezclados.
  const editar = (diaId, ejId, campo, valor) => {
    const campos = typeof campo === "object" ? campo : { [campo]: valor };
    if (Object.keys(campos).every((k) => CAMPOS_COMPARTIDOS.has(k))) {
      setDias(actualizarCompartido(dias, ejId, campos));
    } else {
      setDias(dias.map((d) =>
        d.id !== diaId ? d : { ...d, ejercicios: d.ejercicios.map((e) => (e.id !== ejId ? e : { ...e, ...campos })) }
      ));
    }
  };

  const convertirEjercicioATiempo = (ejId) => setDias(convertirATiempo(dias, ejId));

  const quitarEjercicio = (diaId, ejId) =>
    setDias(dias.map((d) =>
      d.id !== diaId ? d : { ...d, ejercicios: d.ejercicios.filter((e) => e.id !== ejId) }
    ));

  const eliminarEjercicioCompleto = (ejId) => setDias(eliminarEjercicioDeTodos(dias, ejId));

  const moverEjercicio = (diaOrigenId, ejId, diaDestinoId) => {
    const ej = dias.find((d) => d.id === diaOrigenId)?.ejercicios.find((e) => e.id === ejId);
    if (!ej) return;
    setDias(dias.map((d) => {
      if (d.id === diaOrigenId) return { ...d, ejercicios: d.ejercicios.filter((e) => e.id !== ejId) };
      if (d.id === diaDestinoId) return { ...d, ejercicios: [...d.ejercicios, ej] };
      return d;
    }));
  };

  const moverOrden = (diaId, ejId, direccion) =>
    setDias(moverEjercicioOrden(dias, diaId, ejId, direccion));

  const agregarDia = () => {
    const nuevo = crearDia("Nuevo día");
    setDias([...dias, nuevo]);
    setColapsados((c) => ({ ...c, [nuevo.id]: false }));
  };

  const quitarDia = (diaId) => {
    setConfirmandoQuitarDia(null);
    setDias(dias.filter((d) => d.id !== diaId));
  };

  // Siempre confirma — un día vacío/sin historial propio también se puede
  // borrar sin querer con un tap de más. diaPierdeHistorial sólo decide
  // qué tan fuerte es el aviso.
  const intentarQuitarDia = (diaId) => setConfirmandoQuitarDia(diaId);

  if (fusionandoDia) {
    const dia = dias.find((d) => d.id === fusionandoDia);
    return (
      <SelectorFusionDia
        dia={dia}
        candidatos={dias.filter((d) => d.id !== fusionandoDia)}
        onConfirmar={(otroId) => {
          setDias(fusionarDias(dias, fusionandoDia, otroId));
          setFusionandoDia(null);
        }}
        volver={() => setFusionandoDia(null)}
      />
    );
  }

  if (agregandoEnDia) {
    return (
      <SelectorEjercicio
        candidatos={ejerciciosVinculables(dias, agregandoEnDia)}
        onSeleccionar={(ej) => {
          agregarEjercicioADia(agregandoEnDia, ej);
          setAgregandoEnDia(null);
        }}
        onCrearNuevo={(ej) => {
          agregarEjercicioADia(agregandoEnDia, ej);
          setAgregandoEnDia(null);
        }}
        volver={() => setAgregandoEnDia(null)}
      />
    );
  }

  if (creandoEjercicio) {
    return (
      <Marco>
        <Cabecera izq="¿A qué día lo agregás?" onSalir={() => setCreandoEjercicio(false)} />
        <div style={{ padding: "8px 20px 40px" }}>
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {dias.map((d) => (
              <button
                key={d.id}
                onClick={() => { setCreandoEjercicio(false); setAgregandoEnDia(d.id); }}
                style={{ width: "100%", textAlign: "left", background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 6, padding: "14px 16px", cursor: "pointer", WebkitTapHighlightColor: "transparent" }}
              >
                <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, color: C.hueso }}>{d.nombre}</div>
                <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris, marginTop: 4 }}>
                  {d.ejercicios.length} ejercicio{d.ejercicios.length !== 1 ? "s" : ""}
                </div>
              </button>
            ))}
          </div>
          <div style={{ marginTop: 20 }}>
            <Boton tono="fantasma" alto={54} onClick={() => setCreandoEjercicio(false)}>Cancelar</Boton>
          </div>
        </div>
      </Marco>
    );
  }

  return (
    <Marco>
      <Cabecera izq="Ajustes" onSalir={volver} />
      <div style={{ padding: "12px 20px 60px" }}>

        {dias.map((d) => {
          const colapsado = estaColapsado(d.id);
          return (
          <div key={d.id} style={{ marginBottom: 32 }}>
            {/* nombre del día */}
            <div style={{ marginBottom: 12, borderBottom: `1px solid ${C.linea}`, paddingBottom: 4, display: "flex", gap: 8, alignItems: "center" }}>
              <button
                onClick={() => toggleColapsado(d.id)}
                style={{ background: "none", border: "none", color: C.gris, fontFamily: "ui-monospace, monospace", fontSize: 14, width: 44, height: 44, flexShrink: 0, cursor: "pointer" }}
              >
                {colapsado ? "▶" : "▼"}
              </button>
              <input
                value={d.nombre}
                onChange={(e) => setDias(dias.map((x) => (x.id === d.id ? { ...x, nombre: e.target.value } : x)))}
                style={{
                  flex: 1,
                  background: "transparent",
                  color: C.hueso,
                  border: "none",
                  fontFamily: SANS,
                  fontSize: 20,
                  fontWeight: 700,
                  outline: "none",
                  padding: "4px 0",
                  minWidth: 0,
                }}
              />
              {colapsado && (
                <span style={{ fontFamily: MONO, fontSize: 12, color: C.gris, flexShrink: 0 }}>
                  {d.ejercicios.length} ejercicio{d.ejercicios.length !== 1 ? "s" : ""}
                </span>
              )}
              <button
                onClick={() => setDias(dias.map((x) => (x.id === d.id ? { ...x, opcional: !x.opcional } : x)))}
                title={d.opcional ? "Día opcional (no entra en la rotación)" : "Día obligatorio"}
                style={{ background: "none", border: "none", cursor: "pointer", fontFamily: MONO, fontSize: 11, color: d.opcional ? C.gris : C.sodio, flexShrink: 0, padding: "2px 4px" }}
              >
                {d.opcional ? "OPCIONAL" : "ROTACIÓN"}
              </button>
              {dias.length > 1 && (
                <button onClick={() => intentarQuitarDia(d.id)} style={QUITAR_DIA_BTN}>×</button>
              )}
            </div>

            {confirmandoQuitarDia === d.id && (
              <div style={{ padding: "12px 14px", background: "#2a1a1a", border: `1px solid #3a2a2a`, borderRadius: 6, marginBottom: 12 }}>
                <div style={{ fontFamily: SANS, fontSize: 13, color: C.hueso, lineHeight: 1.45 }}>
                  {diaPierdeHistorial(dias, d.id)
                    ? "Este día tiene historial que no existe en ningún otro día. Si lo borrás, se pierde."
                    : `¿Borrar "${d.nombre}" y ${d.ejercicios.length ? `sus ${d.ejercicios.length} ejercicio${d.ejercicios.length !== 1 ? "s" : ""}` : "el día"}?`}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button onClick={() => setConfirmandoQuitarDia(null)} style={CONFIRM_BTN}>
                    Cancelar
                  </button>
                  <button
                    onClick={() => quitarDia(d.id)}
                    style={{ ...CONFIRM_BTN, color: "#c0392b", borderColor: "#3a2a2a" }}
                  >
                    Borrar igual
                  </button>
                </div>
              </div>
            )}

            {!colapsado && (
              <>
                {/* ejercicios */}
                {d.ejercicios.map((e, idx) => (
                  <TarjetaEjercicio
                    key={e.id}
                    ej={e}
                    diaId={d.id}
                    dias={dias}
                    idx={idx}
                    total={d.ejercicios.length}
                    onEditar={editar}
                            onConvertirTiempo={convertirEjercicioATiempo}
                    onQuitar={quitarEjercicio}
                    onMover={moverEjercicio}
                    onMoverOrden={moverOrden}
                  />
                ))}

                <button
                  onClick={() => setAgregandoEnDia(d.id)}
                  style={{ width: "100%", background: "none", border: `1px dashed ${C.linea}`, borderRadius: 6, color: C.gris, fontFamily: SANS, fontSize: 14, padding: "13px 0", cursor: "pointer" }}
                >
                  + Agregar ejercicio
                </button>

                {dias.length > 1 && (
                  <button
                    onClick={() => setFusionandoDia(d.id)}
                    style={{ width: "100%", marginTop: 8, background: "none", border: `1px dashed ${C.linea}`, borderRadius: 6, color: C.gris, fontFamily: SANS, fontSize: 14, padding: "13px 0", cursor: "pointer" }}
                  >
                    Fusionar con otro día...
                  </button>
                )}
              </>
            )}
          </div>
          );
        })}

        <button
          onClick={agregarDia}
          style={{ width: "100%", background: "none", border: `1px dashed ${C.sodio}`, borderRadius: 6, color: C.sodio, fontFamily: SANS, fontSize: 15, fontWeight: 600, padding: "15px 0", cursor: "pointer", marginBottom: 8 }}
        >
          + Agregar día
        </button>

        <PanelEjercicios
          dias={dias}
          editar={editar}
          quitarEjercicio={quitarEjercicio}
          moverEjercicio={moverEjercicio}
          moverOrden={moverOrden}
          convertirTiempo={convertirEjercicioATiempo}
          onEliminar={eliminarEjercicioCompleto}
          onCrear={() => setCreandoEjercicio(true)}
        />

        <PanelCompartir dias={dias} onImportar={onImportarRutina} />

        <SyncPanel
          dias={dias}
          traerHistorialDeHC={traerHistorialDeHC}
          aplicarRutinaDeHC={aplicarRutinaDeHC}
        />

        <NotificacionesPanel />

        <VersionPanel />

        <div style={{ marginTop: 28 }}>
          <Boton tono="fuerte" alto={54} onClick={volver}>
            Listo
          </Boton>
        </div>
      </div>
    </Marco>
  );
}
