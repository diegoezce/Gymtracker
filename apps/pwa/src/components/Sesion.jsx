import { useEffect, useRef, useState } from "react";
import { C, MONO, SANS } from "../theme";
import { barra } from "../styles/helpers";
import { fmt, hoy } from "@gymtracker/core/utils/format";
import { describirBase, sugerirPeso } from "@gymtracker/core/domain/progression";
import { tieneImagen } from "@gymtracker/core/domain/imagen";
import { editarSerie as editarSerieEnSesion, iniciarReloj, pausarReloj, reanudarReloj, segundosDeReloj, minutosDeCardio } from "@gymtracker/core/domain/sesion";
import { Marco } from "./Marco";
import { Cabecera } from "./Cabecera";
import { Etiqueta } from "./Etiqueta";
import { Repeticiones } from "./Repeticiones";
import { TiempoInput } from "./TiempoInput";
import { Boton } from "./Boton";
import { ModalTecnica } from "./ModalTecnica";

const R = 54;
const CIRC = 2 * Math.PI * R;

/* ── notificaciones ── */

// Sólo consulta el permiso, nunca lo pide: Safari en iOS exige un gesto
// directo del usuario para conceder Notification.requestPermission(), y esto
// corre desde un useEffect. El permiso se pide desde el panel de Ajustes.
function tienePermiso() {
  return "Notification" in window && Notification.permission === "granted";
}

async function programarNotificacion(ejId, finTimestamp) {
  if (!tienePermiso() || !navigator.serviceWorker) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({
      type: "SCHEDULE_NOTIFICATION",
      tag: `rest-timer-${ejId}`,
      title: "¡Terminó el descanso!",
      body: "A moverse. Próxima serie lista.",
      timestamp: finTimestamp,
    });
  } catch (_) {}
}

async function cancelarNotificacion(ejId) {
  if (!navigator.serviceWorker) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({
      type: "CANCEL_NOTIFICATION",
      tag: `rest-timer-${ejId}`,
    });
  } catch (_) {}
}

/* ── timer ── */

function TimerDescanso({ segundos, total, onSaltar }) {
  const progreso = segundos / total;
  const offset = CIRC * (1 - progreso);
  const mm = String(Math.floor(segundos / 60)).padStart(2, "0");
  const ss = String(segundos % 60).padStart(2, "0");
  const urgente = segundos <= 5;
  return (
    <div style={{ marginTop: 28, display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
      <Etiqueta>Descansá</Etiqueta>
      <svg width={130} height={130} viewBox="0 0 130 130">
        <circle cx={65} cy={65} r={R} fill="none" stroke={C.linea} strokeWidth={6} />
        <circle
          cx={65} cy={65} r={R} fill="none"
          stroke={urgente ? C.oxido : C.sodio}
          strokeWidth={6}
          strokeDasharray={CIRC}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 65 65)"
          style={{ transition: "stroke-dashoffset 0.9s linear, stroke 0.3s" }}
        />
        <text x={65} y={68} textAnchor="middle" dominantBaseline="middle"
          fontFamily="ui-monospace, monospace" fontSize={28} fontWeight={700}
          fill={urgente ? C.oxido : C.hueso}>
          {mm}:{ss}
        </text>
      </svg>
      <Boton tono="fantasma" alto={48} onClick={onSaltar}>Saltar descanso</Boton>
    </div>
  );
}

/* ── cardio ── */

function NumStep({ value, onChange, step = 1, min = 0 }) {
  return (
    <div style={{ display: "flex", border: `1px solid ${C.linea}`, borderRadius: 4, overflow: "hidden" }}>
      <button onClick={() => onChange(Math.max(min, value - step))}
        style={{ ...barra("left"), fontSize: 24, fontWeight: 700, color: C.gris }}>−</button>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: MONO, fontSize: 48, fontWeight: 700, color: C.sodio, padding: "14px 0" }}>
        {value}
      </div>
      <button onClick={() => onChange(value + step)}
        style={{ ...barra("right"), fontSize: 24, fontWeight: 700, color: C.gris }}>+</button>
    </div>
  );
}

function SesionCardio({ ej, guardarCardio, salir, sesion, setSesion }) {
  const ultima = [...ej.historial].reverse().find((h) => h.fecha !== hoy());
  const [duracion, setDuracion] = useState(ultima?.duracion ?? ej.duracionMin);
  const [distancia, setDistancia] = useState(ultima?.distancia ?? ej.distanciaKm ?? 0);
  const trackDist = ej.distanciaKm !== null;

  // El cronómetro vive en `sesion` y no en estado local: así sobrevive a
  // salir al menú del día, a bloquear el teléfono y a que se recargue la
  // app — que es justo lo que pasa durante 20 minutos de bici.
  const reloj = sesion?.cardio?.ejId === ej.id ? sesion.cardio.tiempo : null;
  const corriendo = Boolean(reloj?.inicio);
  const [seg, setSeg] = useState(() => segundosDeReloj(reloj));

  useEffect(() => {
    setSeg(segundosDeReloj(reloj));
    if (!corriendo) return undefined;
    // Cuenta contra el timestamp real, no sumando ticks: si el teléfono
    // suspende el timer, al volver muestra el tiempo verdadero.
    const id = setInterval(() => setSeg(segundosDeReloj(reloj)), 500);
    return () => clearInterval(id);
  }, [reloj, corriendo]);

  const guardarReloj = (tiempo) => setSesion({ ...sesion, cardio: { ejId: ej.id, tiempo } });
  const arrancar = () => guardarReloj(reloj ? reanudarReloj(reloj) : iniciarReloj());
  const detener = () => {
    const parado = pausarReloj(reloj);
    guardarReloj(parado);
    const medidos = minutosDeCardio(parado);
    if (medidos) setDuracion(medidos);
  };

  return (
    <div style={{ padding: "8px 20px 32px" }}>
      <h1 style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, lineHeight: 1.1, color: C.hueso, margin: "16px 0 4px" }}>
        {ej.nombre}
      </h1>
      <Etiqueta>Cardio · objetivo {ej.duracionMin} min{trackDist ? ` · ${ej.distanciaKm} km` : ""}</Etiqueta>

      <div style={{ marginTop: 24 }}>
        <Etiqueta>{corriendo ? "Cronómetro en marcha" : seg > 0 ? "Cronometrado" : "Cronómetro"}</Etiqueta>
        <div
          style={{
            marginTop: 8,
            background: C.sup,
            border: `1px solid ${corriendo ? C.sodio : C.linea}`,
            borderRadius: 4,
            padding: "14px 0 16px",
            textAlign: "center",
          }}
        >
          <div style={{ fontFamily: MONO, fontSize: 40, fontWeight: 700, color: corriendo ? C.sodio : C.hueso }}>
            {String(Math.floor(seg / 60)).padStart(2, "0")}:{String(seg % 60).padStart(2, "0")}
          </div>
          <div style={{ padding: "10px 14px 0" }}>
            <Boton tono={corriendo ? "fantasma" : "fuerte"} alto={46} onClick={corriendo ? detener : arrancar}>
              {corriendo ? "Terminar cardio" : seg > 0 ? "Seguir" : "Empezar cardio"}
            </Boton>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 20 }}>
        <Etiqueta>Duración (min)</Etiqueta>
        <div style={{ marginTop: 8 }}>
          <NumStep value={duracion} onChange={setDuracion} step={5} min={1} />
        </div>
        <div style={{ fontFamily: SANS, fontSize: 12, color: C.gris, marginTop: 6 }}>
          {seg > 0
            ? "Lo cronometrado ya quedó acá. Podés corregirlo igual."
            : "Se registra este número. Cronometrá arriba si querés el real."}
        </div>
      </div>

      {trackDist && (
        <div style={{ marginTop: 20 }}>
          <Etiqueta>Distancia (km)</Etiqueta>
          <div style={{ marginTop: 8, display: "flex", border: `1px solid ${C.linea}`, borderRadius: 4, overflow: "hidden" }}>
            <button onClick={() => setDistancia((d) => Math.max(0, Math.round((d - 0.5) * 10) / 10))}
              style={{ ...barra("left"), fontSize: 24, fontWeight: 700, color: C.gris }}>−</button>
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: MONO, fontSize: 48, fontWeight: 700, color: C.sodio, padding: "14px 0" }}>
              {(distancia ?? 0).toFixed(1)}
            </div>
            <button onClick={() => setDistancia((d) => Math.round(((d ?? 0) + 0.5) * 10) / 10)}
              style={{ ...barra("right"), fontSize: 24, fontWeight: 700, color: C.gris }}>+</button>
          </div>
        </div>
      )}

      {ultima && (
        <div style={{ marginTop: 20, padding: "12px 14px", background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 4 }}>
          <Etiqueta>Última sesión ({ultima.fecha})</Etiqueta>
          <div style={{ fontFamily: MONO, fontSize: 15, color: C.hueso, marginTop: 6 }}>
            {ultima.duracion} min{ultima.distancia != null ? ` · ${Number(ultima.distancia).toFixed(1)} km` : ""}
          </div>
        </div>
      )}

      <div style={{ marginTop: 28 }}>
        <Boton tono="fuerte" alto={54} onClick={() => guardarCardio(duracion, trackDist ? distancia : null)}>
          Registrar
        </Boton>
      </div>
      <div style={{ marginTop: 10 }}>
        <Boton tono="fantasma" alto={48} onClick={salir}>Volver al menú del día</Boton>
      </div>
    </div>
  );
}

/* ── sesión principal ── */

export function Sesion({ dia, ej, sesion, setSesion, guardarSerie, guardarSerieTiempo, guardarCardio, agregarSerieExtra, initialTimerFin = null, salir, terminarEjercicio }) {
  // Restore timer from saved state if returning to an exercise mid-session
  const validoInicial = initialTimerFin && initialTimerFin > Date.now() ? initialTimerFin : null;
  const [timerFin, setTimerFin] = useState(validoInicial);
  const [timerSeg, setTimerSeg] = useState(
    validoInicial ? Math.max(0, Math.ceil((validoInicial - Date.now()) / 1000)) : null
  );
  const prevSeg = useRef(timerSeg);
  // Skip the timer-start effect on mount so a restored timer isn't overwritten
  const mountHandled = useRef(false);

  const objetivoSeries = ej.tipo !== "cardio" ? ej.series + (sesion.extra?.[ej.id] ?? 0) : 0;
  const hayMasSeries = sesion.series.length > 0 && sesion.series.length < objetivoSeries;
  const esTiempo = ej.tipo === "tiempo";
  const historialPrevio = ej.historial.filter((h) => h.fecha !== hoy());
  // Busca desde el final la sesión más reciente con datos reales. Se trata
  // como fuerza todo lo que no sea cardio ni tiempo: los datos viejos (o los
  // restaurados desde HC) pueden tener `tipo` undefined en vez de "fuerza",
  // y con un guard `=== "fuerza"` esos ejercicios mostraban "sin registro
  // previo" aunque tuvieran historial cargado.
  const ultimaSesion =
    !esTiempo && ej.tipo !== "cardio"
      ? [...historialPrevio].reverse().find((h) => h.series?.length > 0)
      : null;

  // Sugerencia para la próxima serie, a partir de cómo vino la última.
  // Sólo tiene sentido si queda al menos una serie por hacer.
  const sugerencia = hayMasSeries ? sugerirPeso(ej, sesion.series) : null;
  const aplicarSugerencia = () => setSesion({ ...sesion, pesoActual: sugerencia.peso });
  // De qué serie salió: sin esto, un peso sugerido que no cuadra con la
  // tarjeta no se puede explicar desde la pantalla.
  const baseSugerencia = sugerencia ? describirBase(sesion.series) : null;

  // Re-schedule SW notification when mounting with a restored timer
  useEffect(() => {
    if (timerFin) programarNotificacion(ej.id, timerFin);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Start/stop timer when series count changes (skip on initial mount)
  useEffect(() => {
    if (!mountHandled.current) {
      mountHandled.current = true;
      return; // don't overwrite restored timer on mount
    }
    if (hayMasSeries && ej.descanso) {
      const fin = Date.now() + ej.descanso * 1000;
      setTimerFin(fin);
      setTimerSeg(ej.descanso);
      prevSeg.current = ej.descanso;
      programarNotificacion(ej.id, fin);
    } else {
      setTimerFin(null);
      setTimerSeg(null);
      prevSeg.current = null;
    }
  }, [sesion.series.length]);

  // Recalculate remaining time from real timestamp every ~500ms
  useEffect(() => {
    if (!timerFin) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((timerFin - Date.now()) / 1000));
      if (rem !== prevSeg.current) {
        prevSeg.current = rem;
        if (rem === 0) {
          navigator.vibrate?.([200, 100, 200]);
          setTimerSeg(null);
          setTimerFin(null);
        } else {
          setTimerSeg(rem);
          if (rem === 10 || rem === 5) navigator.vibrate?.(80);
        }
      }
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [timerFin]);

  const saltarTimer = () => {
    cancelarNotificacion(ej.id);
    setTimerFin(null);
    setTimerSeg(null);
    prevSeg.current = null;
  };

  // Descanso a pedido. El timer arranca solo al guardar una serie, pero hay
  // veces que hace falta parar igual: antes de la primera, después de la
  // última, o cuando una serie salió más dura de lo previsto. Usa el mismo
  // descanso configurado del ejercicio y la misma notificación.
  const iniciarDescanso = () => {
    const fin = Date.now() + ej.descanso * 1000;
    setTimerFin(fin);
    setTimerSeg(ej.descanso);
    prevSeg.current = ej.descanso;
    programarNotificacion(ej.id, fin);
  };

  const [editandoIdx, setEditandoIdx] = useState(null);
  const [modalTecnica, setModalTecnica] = useState(false);
  const [pesoInputStr, setPesoInputStr] = useState(null);
  const tieneTecnica = ej.tecnica?.trim() || tieneImagen(ej);

  const editarSerie = (i, campo, valor) => setSesion(editarSerieEnSesion(sesion, i, campo, valor));

  return (
    <Marco>
      <Cabecera izq={`${dia.nombre} · ${sesion.ejIdx + 1}/${dia.ejercicios.length}`} onSalir={() => salir(timerFin)} />
      {modalTecnica && <ModalTecnica ej={ej} onCerrar={() => setModalTecnica(false)} />}
      {ej.tipo === "cardio" ? (
        <SesionCardio ej={ej} guardarCardio={guardarCardio} salir={salir} sesion={sesion} setSesion={setSesion} />
      ) : (
        <div style={{ padding: "8px 20px 32px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10, margin: "16px 0 4px" }}>
            <h1 style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, lineHeight: 1.1, color: C.hueso, margin: 0, flex: 1 }}>
              {ej.nombre}
            </h1>
            {tieneTecnica && (
              <button
                onClick={() => setModalTecnica(true)}
                style={{
                  flexShrink: 0,
                  marginTop: 4,
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  border: `1px solid ${C.gris}`,
                  background: "none",
                  color: C.gris,
                  fontFamily: SANS,
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: "pointer",
                  lineHeight: 1,
                }}
              >
                ?
              </button>
            )}
          </div>
          <Etiqueta>
            {/* Al reabrir un ejercicio ya cerrado las series hechas pueden
                igualar o superar al objetivo, y "serie 5 de 4" se lee como
                un error. En ese caso la que viene es una serie extra. */}
            {sesion.series.length >= objetivoSeries
              ? `Serie ${sesion.series.length + 1} · extra`
              : `Serie ${sesion.series.length + 1} de ${objetivoSeries}`}{" "}
            · objetivo{" "}
            {esTiempo
              ? `${ej.duracionObjetivo}s`
              : `${ej.repsMax ? `${ej.repsObjetivo}–${ej.repsMax}` : ej.repsObjetivo} reps`}
            {ej.descanso ? ` · ${ej.descanso}s descanso` : ""}
          </Etiqueta>
          <button
            onClick={agregarSerieExtra}
            style={{
              background: "none",
              border: "none",
              padding: 0,
              marginTop: 6,
              color: C.sodio,
              fontFamily: SANS,
              fontSize: 12,
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            + agregar una serie más
          </button>

          {!esTiempo && (
            <div style={{ marginTop: 8, padding: "10px 12px", background: C.sup, border: `1px solid ${C.linea}`, borderRadius: 4 }}>
              {ultimaSesion ? (
                <>
                  <div style={{ fontFamily: SANS, fontSize: 11, color: C.gris, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>
                    Última sesión · {ultimaSesion.fecha}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    {ultimaSesion.series.map((s, i) => (
                      <div key={i} style={{ fontFamily: MONO, fontSize: 14, color: C.hueso }}>
                        <span style={{ color: C.gris, marginRight: 8 }}>{i + 1}</span>
                        {fmt(s.peso)} kg × {s.reps} reps{s.rir === 0 ? " · fallo" : ""}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div style={{ fontFamily: MONO, fontSize: 12, color: C.gris }}>Sin registro previo</div>
              )}
            </div>
          )}

          {!esTiempo && (
            <div style={{ margin: "28px 0 8px", border: `1px solid ${C.linea}`, borderRadius: 4, overflow: "hidden", background: C.sup }}>
              <div style={{ padding: "22px 0 14px", textAlign: "center" }}>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pesoInputStr !== null ? pesoInputStr : fmt(sesion.pesoActual)}
                  onFocus={(e) => { setPesoInputStr(fmt(sesion.pesoActual)); e.target.select(); }}
                  onChange={(e) => setPesoInputStr(e.target.value)}
                  onBlur={() => {
                    const v = parseFloat(pesoInputStr?.replace(",", "."));
                    if (!isNaN(v) && v >= 0) setSesion({ ...sesion, pesoActual: Math.round(v * 100) / 100 });
                    setPesoInputStr(null);
                  }}
                  style={{ fontFamily: MONO, fontSize: 76, fontWeight: 700, letterSpacing: "-0.04em", color: C.sodio, lineHeight: 1, background: "transparent", border: "none", outline: "none", textAlign: "center", width: "100%", padding: 0, cursor: "text" }}
                />
                <div style={{ marginTop: 6 }}><Etiqueta>kilos</Etiqueta></div>
              </div>
              <div style={{ display: "flex", borderTop: `1px solid ${C.linea}` }}>
                <button
                  onClick={() => setSesion({ ...sesion, pesoActual: Math.max(0, sesion.pesoActual - ej.incremento) })}
                  style={barra("left")}
                >
                  −{fmt(ej.incremento)}
                </button>
                <button
                  onClick={() => setSesion({ ...sesion, pesoActual: sesion.pesoActual + ej.incremento })}
                  style={barra("right")}
                >
                  +{fmt(ej.incremento)}
                </button>
              </div>
            </div>
          )}

          {sugerencia && (
            sugerencia.peso !== sesion.pesoActual ? (
              <button
                onClick={aplicarSugerencia}
                style={{
                  width: "100%",
                  textAlign: "left",
                  background: C.sup,
                  border: `1px solid ${C.sodio}`,
                  borderRadius: 4,
                  padding: "10px 12px",
                  cursor: "pointer",
                  WebkitTapHighlightColor: "transparent",
                }}
              >
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
                  <span style={{ fontFamily: MONO, fontSize: 14, color: C.sodio, fontWeight: 700 }}>
                    {sugerencia.delta > 0 ? "↑" : sugerencia.delta < 0 ? "↓" : "→"} Sugerido: {fmt(sugerencia.peso)} kg
                  </span>
                  <span style={{ fontFamily: SANS, fontSize: 11, color: C.gris, flexShrink: 0 }}>tocá para usar</span>
                </div>
                <div style={{ fontFamily: SANS, fontSize: 12, color: C.gris, marginTop: 3 }}>
                  {sugerencia.motivo}
                </div>
                {baseSugerencia && (
                  <div style={{ fontFamily: MONO, fontSize: 11, color: C.gris, marginTop: 4, opacity: 0.8 }}>
                    {baseSugerencia}
                  </div>
                )}
              </button>
            ) : (
              <div style={{ fontFamily: SANS, fontSize: 12, color: C.gris, padding: "2px 2px 0" }}>
                {sugerencia.delta === 0 ? "Mantené este peso" : "Peso sugerido"} · {sugerencia.motivo}
                {baseSugerencia && (
                  <div style={{ fontFamily: MONO, fontSize: 11, marginTop: 4, opacity: 0.8 }}>{baseSugerencia}</div>
                )}
              </div>
            )
          )}

          {timerSeg !== null ? (
            <TimerDescanso segundos={timerSeg} total={ej.descanso} onSaltar={saltarTimer} />
          ) : esTiempo ? (
            <TiempoInput objetivo={ej.duracionObjetivo} onGuardar={guardarSerieTiempo} series={sesion.series} />
          ) : (
            <Repeticiones objetivo={ej.repsObjetivo} onGuardar={guardarSerie} series={sesion.series} />
          )}

          <div style={{ marginTop: 28, display: "flex", flexDirection: "column", gap: 8 }}>
            {timerSeg === null && ej.descanso > 0 && (
              <Boton tono="fantasma" alto={46} onClick={iniciarDescanso}>
                Descansar {ej.descanso}s
              </Boton>
            )}
            {sesion.series.length > 0 && (
              <Boton tono="fuerte" alto={50} onClick={() => { cancelarNotificacion(ej.id); terminarEjercicio(); }}>
                Terminar ejercicio
              </Boton>
            )}
            <Boton tono="fantasma" alto={46} onClick={() => salir(timerFin)}>Volver al menú del día</Boton>
          </div>

          {sesion.series.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <Etiqueta>Series de hoy</Etiqueta>
              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                {sesion.series.map((s, i) => {
                  const editando = editandoIdx === i;
                  return (
                    <div key={i} style={{
                      background: C.sup,
                      border: `1px solid ${editando ? C.sodio : C.linea}`,
                      borderRadius: 4,
                      overflow: "hidden",
                    }}>
                      {/* fila resumen — toca para editar */}
                      <button
                        onClick={() => setEditandoIdx(editando ? null : i)}
                        style={{
                          width: "100%", background: "none", border: "none", cursor: "pointer",
                          padding: "12px 14px", display: "flex", justifyContent: "space-between",
                          alignItems: "center", WebkitTapHighlightColor: "transparent",
                        }}
                      >
                        <span style={{ fontFamily: MONO, fontSize: 14, color: C.gris }}>{i + 1}</span>
                        <span style={{ fontFamily: MONO, fontSize: 15, color: C.hueso }}>
                          {esTiempo ? `${s.segundos}s` : `${fmt(s.peso)} kg × ${s.reps} reps`}
                        </span>
                        <span style={{ fontFamily: MONO, fontSize: 12, color: editando ? C.sodio : C.gris }}>
                          {editando ? "cerrar" : "editar"}
                        </span>
                      </button>

                      {/* panel de edición */}
                      {editando && esTiempo && (
                        <div style={{ padding: "12px 14px 14px", borderTop: `1px solid ${C.linea}` }}>
                          <div style={{ fontFamily: SANS, fontSize: 11, color: C.gris, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Segundos</div>
                          <div style={{ display: "flex", border: `1px solid ${C.linea}`, borderRadius: 4, overflow: "hidden" }}>
                            <button
                              onClick={() => editarSerie(i, "segundos", Math.max(5, s.segundos - 5))}
                              style={{ ...barra("left"), fontSize: 18, color: C.gris }}
                            >−5</button>
                            <div style={{ flex: 1, textAlign: "center", fontFamily: MONO, fontSize: 26, fontWeight: 700, color: C.sodio, padding: "10px 0" }}>
                              {s.segundos}
                            </div>
                            <button
                              onClick={() => editarSerie(i, "segundos", s.segundos + 5)}
                              style={{ ...barra("right"), fontSize: 18, color: C.gris }}
                            >+5</button>
                          </div>
                        </div>
                      )}
                      {editando && !esTiempo && (
                        <div style={{ padding: "12px 14px 14px", borderTop: `1px solid ${C.linea}` }}>
                          {/* peso */}
                          <div style={{ marginBottom: 12 }}>
                            <div style={{ fontFamily: SANS, fontSize: 11, color: C.gris, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Peso (kg)</div>
                            <div style={{ display: "flex", border: `1px solid ${C.linea}`, borderRadius: 4, overflow: "hidden" }}>
                              <button
                                onClick={() => editarSerie(i, "peso", Math.max(0, Math.round((s.peso - ej.incremento) * 100) / 100))}
                                style={{ ...barra("left"), fontSize: 18, color: C.gris }}
                              >−{fmt(ej.incremento)}</button>
                              <div style={{ flex: 1, textAlign: "center", fontFamily: MONO, fontSize: 26, fontWeight: 700, color: C.sodio, padding: "10px 0" }}>
                                {fmt(s.peso)}
                              </div>
                              <button
                                onClick={() => editarSerie(i, "peso", Math.round((s.peso + ej.incremento) * 100) / 100)}
                                style={{ ...barra("right"), fontSize: 18, color: C.gris }}
                              >+{fmt(ej.incremento)}</button>
                            </div>
                          </div>
                          {/* reps */}
                          <div>
                            <div style={{ fontFamily: SANS, fontSize: 11, color: C.gris, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Reps</div>
                            <div style={{ display: "flex", border: `1px solid ${C.linea}`, borderRadius: 4, overflow: "hidden" }}>
                              <button
                                onClick={() => editarSerie(i, "reps", Math.max(1, s.reps - 1))}
                                style={{ ...barra("left"), fontSize: 18, color: C.gris }}
                              >−1</button>
                              <div style={{ flex: 1, textAlign: "center", fontFamily: MONO, fontSize: 26, fontWeight: 700, color: C.sodio, padding: "10px 0" }}>
                                {s.reps}
                              </div>
                              <button
                                onClick={() => editarSerie(i, "reps", s.reps + 1)}
                                style={{ ...barra("right"), fontSize: 18, color: C.gris }}
                              >+1</button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </Marco>
  );
}
