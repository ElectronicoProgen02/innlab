"""Funciones compartidas por los routers."""
from datetime import datetime, timezone

from fastapi import Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .calculos import energia_acumulada
from .config import ADMIN_PIN, ENTRADAS_PRESION, ZONA
from .models import Calibracion, Entrada, Medicion, Registro

# Calibraciones de fábrica (las del firmware anterior)
CALIBRACIONES_BASE = [
    {"nombre": "10 bar", "offset": 0.127, "pendiente": 0.0186},
    {"nombre": "20 bar", "offset": 0.1583, "pendiente": 0.004544},
]
# Calibración inicial de cada entrada de una PCB nueva
ENTRADA_POR_DEFECTO = {"P1": "10 bar", "P2": "10 bar", "P3": "20 bar"}


async def sembrar_calibraciones(db: AsyncSession) -> None:
    existentes = (await db.execute(select(Calibracion).where(Calibracion.predeterminada.is_(True)))).scalars().all()
    nombres = {c.nombre for c in existentes}
    for base in CALIBRACIONES_BASE:
        if base["nombre"] not in nombres:
            db.add(Calibracion(**base, unidad="psi", predeterminada=True))
    await db.commit()


async def calibraciones_por_id(db: AsyncSession) -> dict[int, Calibracion]:
    return {c.id: c for c in (await db.execute(select(Calibracion))).scalars().all()}


async def asegurar_entradas(db: AsyncSession, dispositivo_id: str) -> None:
    """Crea las filas P1..P3 de una PCB nueva con su calibración por defecto."""
    tiene = {e.entrada for e in (await db.execute(
        select(Entrada).where(Entrada.dispositivo_id == dispositivo_id))).scalars().all()}
    if len(tiene) == len(ENTRADAS_PRESION):
        return
    base = {c.nombre: c.id for c in (await db.execute(
        select(Calibracion).where(Calibracion.predeterminada.is_(True)))).scalars().all()}
    for ent in ENTRADAS_PRESION:
        if ent not in tiene and ENTRADA_POR_DEFECTO[ent] in base:
            db.add(Entrada(dispositivo_id=dispositivo_id, entrada=ent,
                           calibracion_id=base[ENTRADA_POR_DEFECTO[ent]]))
    await db.flush()


def requiere_pin(x_pin: str | None = Header(default=None)):
    if x_pin != ADMIN_PIN:
        raise HTTPException(status_code=403, detail="PIN incorrecto")


def iso(dt: datetime | None) -> str | None:
    return dt.astimezone(ZONA).isoformat(timespec="seconds") if dt else None


def ahora() -> datetime:
    return datetime.now(timezone.utc)


async def mediciones_de(db: AsyncSession, registro_id: int,
                        desde: datetime | None = None, hasta: datetime | None = None) -> list[Medicion]:
    q = select(Medicion).where(Medicion.registro_id == registro_id)
    if desde:
        q = q.where(Medicion.ts >= desde)
    if hasta:
        q = q.where(Medicion.ts <= hasta)
    return (await db.execute(q.order_by(Medicion.ts))).scalars().all()


async def energia_registro(db: AsyncSession, registro_id: int) -> float:
    filas = (await db.execute(
        select(Medicion.ts, Medicion.potencia).where(Medicion.registro_id == registro_id).order_by(Medicion.ts)
    )).all()
    if not filas:
        return 0.0
    return energia_acumulada([(t, w) for t, w in filas])[-1]


def registro_dict(r: Registro, cal: Calibracion | None = None, energia: float | None = None) -> dict:
    fin_o_ahora = r.fin or ahora()
    return {
        "id": r.id,
        "maquina": r.maquina,
        "bateria": r.bateria,
        "bomba": r.bomba,
        "responsable": r.responsable,
        "observaciones": r.observaciones,
        "dispositivo_id": r.dispositivo_id,
        "entrada_presion": r.entrada_presion,
        "entrada_electrica": r.entrada_electrica,
        "calibracion_id": r.calibracion_id,
        "calibracion": cal.nombre if cal else None,
        "inicio": iso(r.inicio),
        "fin": iso(r.fin),
        "activo": r.fin is None,
        "duracion_s": int((fin_o_ahora - r.inicio).total_seconds()) if r.inicio else 0,
        "energia_wh": energia if energia is not None else r.energia_wh,
    }
