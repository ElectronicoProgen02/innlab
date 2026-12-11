"""Endpoints que usa la página web."""
import csv
import io
import re
import unicodedata
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..calculos import ajustar_recta, energia_acumulada, presion_desde_voltaje
from ..config import (ENTRADAS_ELECTRICAS, ENTRADAS_PRESION, MINUTOS_MODO_CALIBRACION,
                      SEGUNDOS_EN_LINEA, ZONA)
from ..database import get_session
from ..models import Calibracion, Dispositivo, Entrada, Medicion, Registro
from ..servicios import (ahora, calibraciones_por_id, energia_registro, iso,
                         mediciones_de, registro_dict, requiere_pin)

router = APIRouter(prefix="/api", tags=["Web"])

ENTRADA_P = r"^P[1-3]$"
ENTRADA_E = r"^E[1-3]$"


# ============================================================ PIN
class PinIn(BaseModel):
    pin: str


@router.post("/pin", summary="Verifica el PIN (para que la web lo pida una sola vez)")
async def verificar_pin(body: PinIn):
    from ..config import ADMIN_PIN
    if body.pin != ADMIN_PIN:
        raise HTTPException(status_code=403, detail="PIN incorrecto")
    return {"ok": True}


# ============================================================ ESTADO EN VIVO
def _lecturas_pcb(disp: Dispositivo, entradas: dict[str, Entrada], cals: dict[int, Calibracion],
                  ocupadas: dict[str, Registro]) -> dict:
    """Valores actuales de las 6 entradas de una PCB, ya convertidos."""
    lect = disp.ultima_lectura or {}
    P = lect.get("P") or [None, None, None]
    E = lect.get("E") or [None, None, None]
    salida = {}
    for i, ent in enumerate(ENTRADAS_PRESION):
        e = entradas.get(ent)
        cal = cals.get(e.calibracion_id) if e else None
        reg = ocupadas.get(ent)
        # Si un registro usa la entrada, se muestra con SU calibración
        if reg and reg.calibracion_id in cals:
            cal = cals[reg.calibracion_id]
        v = P[i] if i < len(P) else None
        salida[ent] = {
            "senal_v": v,
            "presion": presion_desde_voltaje(v, cal.offset, cal.pendiente) if cal else None,
            "calibracion_id": cal.id if cal else None,
            "calibracion": cal.nombre if cal else None,
            "registro_id": reg.id if reg else None,
            "maquina": reg.maquina if reg else None,
        }
    for i, ent in enumerate(ENTRADAS_ELECTRICAS):
        par = E[i] if i < len(E) else None
        v, a = (par[0], par[1]) if par and len(par) >= 2 else (None, None)
        reg = ocupadas.get(ent)
        salida[ent] = {
            "voltaje": v, "corriente": a,
            "potencia": round(v * a, 3) if v is not None and a is not None else None,
            "registro_id": reg.id if reg else None,
            "maquina": reg.maquina if reg else None,
        }
    return salida


def _pcb_dict(disp: Dispositivo, lecturas: dict) -> dict:
    t = ahora()
    hace = int((t - disp.ultimo_contacto).total_seconds()) if disp.ultimo_contacto else None
    return {
        "id": disp.id,
        "nombre": disp.nombre,
        "firmware": disp.firmware,
        "rssi": disp.rssi,
        "ip": disp.ip,
        "en_linea": hace is not None and hace <= SEGUNDOS_EN_LINEA,
        "segundos_sin_datos": hace,
        "ultimo_contacto": iso(disp.ultimo_contacto),
        "calibrando": bool(disp.calibrando_hasta and disp.calibrando_hasta > t),
        "lecturas": lecturas,
    }


@router.get("/estado", summary="Todo lo que muestra la pantalla En vivo")
async def estado(minutos_grafica: int = Query(10, ge=1, le=240), db: AsyncSession = Depends(get_session)):
    cals = await calibraciones_por_id(db)
    pcbs = (await db.execute(select(Dispositivo).order_by(Dispositivo.id))).scalars().all()
    todas_entradas = (await db.execute(select(Entrada))).scalars().all()
    activos = (await db.execute(select(Registro).where(Registro.fin.is_(None)).order_by(Registro.inicio))).scalars().all()

    por_pcb_ent: dict[str, dict[str, Entrada]] = {}
    for e in todas_entradas:
        por_pcb_ent.setdefault(e.dispositivo_id, {})[e.entrada] = e
    ocupadas: dict[str, dict[str, Registro]] = {}
    for r in activos:
        for ent in (r.entrada_presion, r.entrada_electrica):
            if ent:
                ocupadas.setdefault(r.dispositivo_id, {})[ent] = r

    t = ahora()
    desde_graf = t - timedelta(minutes=minutos_grafica)
    registros = []
    for r in activos:
        meds = await mediciones_de(db, r.id)
        wh = energia_acumulada([(m.ts, m.potencia) for m in meds])[-1] if meds else 0.0
        ultima = meds[-1] if meds else None
        d = registro_dict(r, cals.get(r.calibracion_id), round(wh, 3))
        d["ultima"] = None if not ultima else {
            "ts": iso(ultima.ts), "presion": ultima.presion, "voltaje": ultima.voltaje,
            "corriente": ultima.corriente, "potencia": ultima.potencia,
        }
        d["segundos_sin_datos"] = int((t - ultima.ts).total_seconds()) if ultima else int((t - r.inicio).total_seconds())
        d["serie"] = [
            {"ts": iso(m.ts), "presion": m.presion, "voltaje": m.voltaje,
             "corriente": m.corriente, "potencia": m.potencia}
            for m in meds if m.ts >= desde_graf
        ]
        registros.append(d)

    return {
        "hora_servidor": iso(t),
        "pcbs": [_pcb_dict(p, _lecturas_pcb(p, por_pcb_ent.get(p.id, {}), cals, ocupadas.get(p.id, {}))) for p in pcbs],
        "registros": registros,
    }


# ============================================================ PCBs
class PCBEditar(BaseModel):
    nombre: str | None = Field(default=None, max_length=100)


@router.patch("/pcbs/{pcb_id}", summary="Ponerle un nombre descriptivo a una PCB")
async def editar_pcb(pcb_id: str, body: PCBEditar, db: AsyncSession = Depends(get_session)):
    disp = await db.get(Dispositivo, pcb_id)
    if not disp:
        raise HTTPException(404, "PCB no encontrada")
    disp.nombre = body.nombre
    await db.commit()
    return {"ok": True}


class ModoCalibracion(BaseModel):
    activo: bool = True


@router.post("/pcbs/{pcb_id}/modo-calibracion", summary="La PCB envía cada 1 s durante 10 min")
async def modo_calibracion(pcb_id: str, body: ModoCalibracion, db: AsyncSession = Depends(get_session)):
    disp = await db.get(Dispositivo, pcb_id)
    if not disp:
        raise HTTPException(404, "PCB no encontrada")
    disp.calibrando_hasta = ahora() + timedelta(minutes=MINUTOS_MODO_CALIBRACION) if body.activo else None
    await db.commit()
    return {"ok": True, "calibrando_hasta": iso(disp.calibrando_hasta)}


class AsignarCalibracion(BaseModel):
    calibracion_id: int


@router.put("/pcbs/{pcb_id}/entradas/{entrada}", dependencies=[Depends(requiere_pin)],
            summary="Asignar una calibración a una entrada de presión")
async def asignar_calibracion(pcb_id: str, entrada: str, body: AsignarCalibracion,
                              db: AsyncSession = Depends(get_session)):
    if entrada not in ENTRADAS_PRESION:
        raise HTTPException(400, "La entrada debe ser P1, P2 o P3")
    if not await db.get(Calibracion, body.calibracion_id):
        raise HTTPException(404, "Calibración no encontrada")
    e = await db.get(Entrada, (pcb_id, entrada))
    if not e:
        raise HTTPException(404, "PCB o entrada no encontrada")
    e.calibracion_id = body.calibracion_id
    await db.commit()
    return {"ok": True}


# ============================================================ CALIBRACIONES
def _cal_dict(c: Calibracion, usos: int = 0) -> dict:
    return {"id": c.id, "nombre": c.nombre, "offset": c.offset, "pendiente": c.pendiente,
            "unidad": c.unidad, "puntos": c.puntos, "r2": c.r2, "predeterminada": c.predeterminada,
            "creada": iso(c.creada), "registros": usos}


@router.get("/calibraciones")
async def listar_calibraciones(db: AsyncSession = Depends(get_session)):
    usos = dict((await db.execute(
        select(Registro.calibracion_id, func.count()).group_by(Registro.calibracion_id))).all())
    cals = (await db.execute(select(Calibracion).order_by(Calibracion.predeterminada.desc(), Calibracion.creada))).scalars().all()
    return [_cal_dict(c, usos.get(c.id, 0)) for c in cals]


class Punto(BaseModel):
    v: float
    p: float


class AjusteIn(BaseModel):
    puntos: list[Punto] = Field(min_length=2, max_length=50)


@router.post("/calibraciones/ajustar", summary="Calcula la recta sin guardar (vista previa del asistente)")
async def ajustar(body: AjusteIn):
    try:
        return ajustar_recta([pt.model_dump() for pt in body.puntos])
    except ValueError as e:
        raise HTTPException(400, str(e))


class CalibracionIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=100)
    puntos: list[Punto] | None = Field(default=None, max_length=50)
    offset: float | None = None
    pendiente: float | None = None
    # Opcional: asignarla de una vez a una entrada
    pcb_id: str | None = None
    entrada: str | None = Field(default=None, pattern=ENTRADA_P)

    @model_validator(mode="after")
    def _uno_u_otro(self):
        if not self.puntos and (self.offset is None or self.pendiente is None):
            raise ValueError("Envía puntos, o bien offset y pendiente")
        return self


@router.post("/calibraciones", dependencies=[Depends(requiere_pin)], status_code=201)
async def crear_calibracion(body: CalibracionIn, db: AsyncSession = Depends(get_session)):
    if body.puntos:
        try:
            fit = ajustar_recta([pt.model_dump() for pt in body.puntos])
        except ValueError as e:
            raise HTTPException(400, str(e))
        cal = Calibracion(nombre=body.nombre, offset=fit["offset"], pendiente=fit["pendiente"],
                          r2=fit["r2"], puntos=[pt.model_dump() for pt in body.puntos], unidad="psi")
    else:
        if body.pendiente <= 0:
            raise HTTPException(400, "La pendiente debe ser positiva")
        cal = Calibracion(nombre=body.nombre, offset=body.offset, pendiente=body.pendiente, unidad="psi")
    db.add(cal)
    await db.flush()
    if body.pcb_id and body.entrada:
        e = await db.get(Entrada, (body.pcb_id, body.entrada))
        if e:
            e.calibracion_id = cal.id
    await db.commit()
    return _cal_dict(cal)


@router.delete("/calibraciones/{cal_id}", dependencies=[Depends(requiere_pin)])
async def borrar_calibracion(cal_id: int, db: AsyncSession = Depends(get_session)):
    cal = await db.get(Calibracion, cal_id)
    if not cal:
        raise HTTPException(404, "Calibración no encontrada")
    if cal.predeterminada:
        raise HTTPException(409, "Las calibraciones predeterminadas no se pueden borrar")
    usada = (await db.execute(select(func.count()).select_from(Registro).where(Registro.calibracion_id == cal_id))).scalar()
    asignada = (await db.execute(select(func.count()).select_from(Entrada).where(Entrada.calibracion_id == cal_id))).scalar()
    if usada or asignada:
        raise HTTPException(409, "Está en uso por registros o entradas; no se puede borrar")
    await db.delete(cal)
    await db.commit()
    return {"ok": True}


# ============================================================ REGISTROS
class RegistroIn(BaseModel):
    maquina: str = Field(min_length=1, max_length=150)
    bateria: str | None = Field(default=None, max_length=150)
    bomba: str | None = Field(default=None, max_length=150)
    responsable: str | None = Field(default=None, max_length=100)
    observaciones: str | None = Field(default=None, max_length=2000)
    dispositivo_id: str
    entrada_presion: str | None = Field(default=None, pattern=ENTRADA_P)
    entrada_electrica: str | None = Field(default=None, pattern=ENTRADA_E)
    calibracion_id: int | None = None

    @model_validator(mode="after")
    def _validar(self):
        if not self.entrada_presion and not self.entrada_electrica:
            raise ValueError("Elige al menos una entrada (presión o eléctrica)")
        if self.entrada_presion and self.calibracion_id is None:
            raise ValueError("Elige el tipo de sensor de presión (calibración)")
        return self


class RegistroEditar(BaseModel):
    maquina: str | None = Field(default=None, min_length=1, max_length=150)
    bateria: str | None = Field(default=None, max_length=150)
    bomba: str | None = Field(default=None, max_length=150)
    responsable: str | None = Field(default=None, max_length=100)
    observaciones: str | None = Field(default=None, max_length=2000)


@router.post("/registros", status_code=201, summary="Iniciar el registro de una máquina")
async def crear_registro(body: RegistroIn, db: AsyncSession = Depends(get_session)):
    if not await db.get(Dispositivo, body.dispositivo_id):
        raise HTTPException(404, "PCB no encontrada")
    if body.entrada_presion and not await db.get(Calibracion, body.calibracion_id):
        raise HTTPException(404, "Calibración no encontrada")

    pedidas = [e for e in (body.entrada_presion, body.entrada_electrica) if e]
    choque = (await db.execute(select(Registro).where(
        Registro.dispositivo_id == body.dispositivo_id, Registro.fin.is_(None),
        or_(Registro.entrada_presion.in_(pedidas), Registro.entrada_electrica.in_(pedidas)),
    ))).scalars().first()
    if choque:
        raise HTTPException(409, f"Esa entrada ya la está usando «{choque.maquina}»")

    reg = Registro(**body.model_dump(exclude={"calibracion_id"}),
                   calibracion_id=body.calibracion_id if body.entrada_presion else None,
                   inicio=ahora())
    db.add(reg)
    if body.entrada_presion:  # recordar la última calibración usada en esa entrada
        e = await db.get(Entrada, (body.dispositivo_id, body.entrada_presion))
        if e:
            e.calibracion_id = body.calibracion_id
    await db.commit()
    await db.refresh(reg)
    return registro_dict(reg, await db.get(Calibracion, reg.calibracion_id) if reg.calibracion_id else None, 0.0)


@router.get("/registros", summary="Historial con buscador")
async def listar_registros(
    q: str | None = None,
    estado: str | None = Query(default=None, pattern="^(activo|terminado)$"),
    desde: datetime | None = None,
    hasta: datetime | None = None,
    limite: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_session),
):
    consulta = select(Registro)
    if q:
        patron = f"%{q}%"
        consulta = consulta.where(or_(Registro.maquina.ilike(patron), Registro.bateria.ilike(patron),
                                      Registro.bomba.ilike(patron), Registro.responsable.ilike(patron),
                                      Registro.observaciones.ilike(patron)))
    if estado == "activo":
        consulta = consulta.where(Registro.fin.is_(None))
    elif estado == "terminado":
        consulta = consulta.where(Registro.fin.is_not(None))
    if desde:
        consulta = consulta.where(Registro.inicio >= desde)
    if hasta:
        consulta = consulta.where(Registro.inicio <= hasta)
    regs = (await db.execute(consulta.order_by(Registro.inicio.desc()).limit(limite))).scalars().all()
    cals = await calibraciones_por_id(db)
    salida = []
    for r in regs:
        wh = r.energia_wh if r.fin else round(await energia_registro(db, r.id), 3)
        salida.append(registro_dict(r, cals.get(r.calibracion_id), wh))
    return salida


async def _registro_o_404(db: AsyncSession, reg_id: int) -> Registro:
    reg = await db.get(Registro, reg_id)
    if not reg:
        raise HTTPException(404, "Registro no encontrado")
    return reg


@router.get("/registros/{reg_id}")
async def ver_registro(reg_id: int, db: AsyncSession = Depends(get_session)):
    reg = await _registro_o_404(db, reg_id)
    wh = reg.energia_wh if reg.fin else round(await energia_registro(db, reg.id), 3)
    return registro_dict(reg, await db.get(Calibracion, reg.calibracion_id) if reg.calibracion_id else None, wh)


@router.patch("/registros/{reg_id}", summary="Corregir los datos de la máquina")
async def editar_registro(reg_id: int, body: RegistroEditar, db: AsyncSession = Depends(get_session)):
    reg = await _registro_o_404(db, reg_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(reg, k, v)
    await db.commit()
    return {"ok": True}


@router.post("/registros/{reg_id}/finalizar")
async def finalizar_registro(reg_id: int, db: AsyncSession = Depends(get_session)):
    reg = await _registro_o_404(db, reg_id)
    if reg.fin:
        raise HTTPException(409, "Este registro ya estaba finalizado")
    reg.fin = ahora()
    reg.energia_wh = round(await energia_registro(db, reg.id), 3)
    await db.commit()
    return registro_dict(reg, None, reg.energia_wh)


@router.delete("/registros/{reg_id}", dependencies=[Depends(requiere_pin)])
async def borrar_registro(reg_id: int, db: AsyncSession = Depends(get_session)):
    reg = await _registro_o_404(db, reg_id)
    await db.execute(delete(Medicion).where(Medicion.registro_id == reg.id))
    await db.delete(reg)
    await db.commit()
    return {"ok": True}


class RecalcularIn(BaseModel):
    calibracion_id: int


@router.post("/registros/{reg_id}/recalcular", dependencies=[Depends(requiere_pin)],
             summary="Recalcular la presión de un registro con otra calibración")
async def recalcular(reg_id: int, body: RecalcularIn, db: AsyncSession = Depends(get_session)):
    reg = await _registro_o_404(db, reg_id)
    if not reg.entrada_presion:
        raise HTTPException(400, "Este registro no mide presión")
    cal = await db.get(Calibracion, body.calibracion_id)
    if not cal:
        raise HTTPException(404, "Calibración no encontrada")
    for m in await mediciones_de(db, reg.id):
        m.presion = presion_desde_voltaje(m.senal_v, cal.offset, cal.pendiente)
    reg.calibracion_id = cal.id
    await db.commit()
    return {"ok": True}


# ============================================================ DATOS, GRÁFICAS Y CSV
def _promedio(valores):
    vals = [v for v in valores if v is not None]
    return round(sum(vals) / len(vals), 3) if vals else None


@router.get("/registros/{reg_id}/mediciones", summary="Datos para las gráficas del detalle")
async def datos_registro(
    reg_id: int,
    desde: datetime | None = None,
    hasta: datetime | None = None,
    max_puntos: int = Query(2000, ge=50, le=20000),
    db: AsyncSession = Depends(get_session),
):
    reg = await _registro_o_404(db, reg_id)
    todas = await mediciones_de(db, reg.id)
    energias = energia_acumulada([(m.ts, m.potencia) for m in todas])
    filas = [(m, e) for m, e in zip(todas, energias)
             if (not desde or m.ts >= desde) and (not hasta or m.ts <= hasta)]

    resumen = {
        "n": len(filas),
        "presion_prom": _promedio(m.presion for m, _ in filas),
        "presion_max": max((m.presion for m, _ in filas if m.presion is not None), default=None),
        "voltaje_inicial": next((m.voltaje for m, _ in filas if m.voltaje is not None), None),
        "voltaje_final": next((m.voltaje for m, _ in reversed(filas) if m.voltaje is not None), None),
        "corriente_prom": _promedio(m.corriente for m, _ in filas),
        "potencia_prom": _promedio(m.potencia for m, _ in filas),
        "energia_wh": round(filas[-1][1] - (filas[0][1] if len(filas) > 1 else 0), 3) if filas else 0,
    }

    paso = max(1, len(filas) // max_puntos)
    puntos = filas[::paso]
    if filas and puntos[-1] is not filas[-1]:
        puntos.append(filas[-1])
    return {
        "resumen": resumen,
        "puntos": [{
            "ts": iso(m.ts), "t_s": int((m.ts - reg.inicio).total_seconds()),
            "presion": m.presion, "voltaje": m.voltaje, "corriente": m.corriente,
            "potencia": m.potencia, "energia_wh": e,
        } for m, e in puntos],
    }


def _num(v, decimales=3) -> str:
    """Número con coma decimal para Excel en español."""
    return "" if v is None else f"{v:.{decimales}f}".replace(".", ",")


def _hms(segundos: int) -> str:
    h, r = divmod(max(segundos, 0), 3600)
    m, s = divmod(r, 60)
    return f"{h:02d}:{m:02d}:{s:02d}"


def _nombre_archivo(texto: str) -> str:
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "_", t).strip("_")[:60] or "registro"


@router.get("/registros/{reg_id}/csv", summary="Descargar CSV (separado por ; y con coma decimal)")
async def descargar_csv(reg_id: int, desde: datetime | None = None, hasta: datetime | None = None,
                        db: AsyncSession = Depends(get_session)):
    reg = await _registro_o_404(db, reg_id)
    todas = await mediciones_de(db, reg.id)
    energias = energia_acumulada([(m.ts, m.potencia) for m in todas])

    buf = io.StringIO()
    buf.write("﻿")  # BOM: Excel reconoce tildes y ñ
    w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    w.writerow(["Fecha y hora", "Tiempo (hh:mm:ss)", "Tiempo (s)", "Presión (psi)", "Señal (V)",
                "Voltaje (V)", "Corriente (A)", "Potencia (W)", "Energía acumulada (Wh)"])
    for m, e in zip(todas, energias):
        if (desde and m.ts < desde) or (hasta and m.ts > hasta):
            continue
        t_s = int((m.ts - reg.inicio).total_seconds())
        w.writerow([m.ts.astimezone(ZONA).strftime("%Y-%m-%d %H:%M:%S"), _hms(t_s), t_s,
                    _num(m.presion, 2), _num(m.senal_v, 4), _num(m.voltaje, 3),
                    _num(m.corriente, 3), _num(m.potencia, 2), _num(e, 3)])

    fecha = reg.inicio.astimezone(ZONA).strftime("%Y-%m-%d")
    nombre = f"{_nombre_archivo(reg.maquina)}_{fecha}_reg{reg.id}.csv"
    return StreamingResponse(
        iter([buf.getvalue().encode("utf-8")]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )
