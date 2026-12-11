"""Endpoint que usan las PCB.

La PCB envía SIEMPRE sus 6 entradas crudas (voltaje de señal de P1..P3 y V/A de
E1..E3). El servidor decide qué guardar: solo las entradas que estén asignadas a
un registro activo. Lo demás solo se usa para la vista en vivo y la calibración.
"""
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..calculos import potencia, presion_desde_voltaje
from ..config import (DEVICE_TOKEN, ENTRADAS_PRESION, INTERVALO_CALIBRACION_S,
                      INTERVALO_NORMAL_S)
from ..database import get_session
from ..models import Calibracion, Dispositivo, Entrada, Medicion, Registro
from ..servicios import asegurar_entradas, calibraciones_por_id

router = APIRouter(prefix="/api/pcb", tags=["PCB"])

# Última vez que se guardó una medición de cada registro (para guardar cada 5 s
# aunque la PCB envíe cada 1 s en modo calibración).
_ultimo_guardado: dict[int, float] = {}


class LecturaPCB(BaseModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$", examples=["PCB-01"])
    fw: str | None = Field(default=None, max_length=20)
    rssi: int | None = None
    ip: str | None = Field(default=None, max_length=45)
    # Voltaje de señal de cada sensor de presión [P1, P2, P3] (V)
    P: list[float | None] = Field(min_length=3, max_length=3)
    # [voltaje (V), corriente (A)] de cada INA226 [E1, E2, E3]; null si no responde
    E: list[list[float | None] | None] = Field(min_length=3, max_length=3)


def _r(v: float | None, dec: int) -> float | None:
    return None if v is None else round(v, dec)


def _lectura_e(lectura: LecturaPCB, entrada: str):
    par = lectura.E[int(entrada[1]) - 1]
    if not par or len(par) < 2:
        return None, None
    return _r(par[0], 3), _r(par[1], 4)  # V con 3 decimales, A con 4


@router.post("/lectura")
async def recibir_lectura(
    lectura: LecturaPCB,
    request: Request,
    x_token: str | None = Header(default=None),
    db: AsyncSession = Depends(get_session),
):
    if DEVICE_TOKEN and x_token != DEVICE_TOKEN:
        raise HTTPException(status_code=401, detail="Token de PCB inválido")

    ahora = datetime.now(timezone.utc)

    disp = await db.get(Dispositivo, lectura.id)
    if disp is None:
        disp = Dispositivo(id=lectura.id)
        db.add(disp)
        await db.flush()
    await asegurar_entradas(db, disp.id)

    disp.firmware = lectura.fw
    disp.rssi = lectura.rssi
    disp.ip = lectura.ip or (request.client.host if request.client else None)
    disp.ultimo_contacto = ahora
    disp.ultima_lectura = {"P": lectura.P, "E": lectura.E}

    # Registros activos de esta PCB
    activos = (await db.execute(
        select(Registro).where(Registro.dispositivo_id == disp.id, Registro.fin.is_(None))
    )).scalars().all()
    cals = await calibraciones_por_id(db)

    reloj = time.monotonic()
    en_uso: list[str] = []
    for reg in activos:
        if reg.entrada_presion:
            en_uso.append(reg.entrada_presion)
        if reg.entrada_electrica:
            en_uso.append(reg.entrada_electrica)

        previo = _ultimo_guardado.get(reg.id)
        if previo is not None and reloj - previo < INTERVALO_NORMAL_S - 0.5:
            continue
        _ultimo_guardado[reg.id] = reloj

        senal = presion = voltaje = corriente = None
        if reg.entrada_presion:
            senal = _r(lectura.P[int(reg.entrada_presion[1]) - 1], 4)
            cal = cals.get(reg.calibracion_id)
            if cal:
                presion = presion_desde_voltaje(senal, cal.offset, cal.pendiente)
        if reg.entrada_electrica:
            voltaje, corriente = _lectura_e(lectura, reg.entrada_electrica)

        db.add(Medicion(
            registro_id=reg.id, ts=ahora, senal_v=senal, presion=presion,
            voltaje=voltaje, corriente=corriente, potencia=potencia(voltaje, corriente),
        ))

    await db.commit()

    # Calibraciones para que la OLED muestre psi
    entradas = (await db.execute(select(Entrada).where(Entrada.dispositivo_id == disp.id))).scalars().all()
    cal_oled = {}
    for e in entradas:
        c: Calibracion | None = cals.get(e.calibracion_id)
        if c:
            cal_oled[e.entrada] = [round(c.offset, 6), round(c.pendiente, 8)]

    calibrando = disp.calibrando_hasta is not None and disp.calibrando_hasta > ahora
    return {
        "ok": True,
        "intervalo": INTERVALO_CALIBRACION_S if calibrando else INTERVALO_NORMAL_S,
        "rec": sorted(en_uso),
        "cal": {k: cal_oled[k] for k in ENTRADAS_PRESION if k in cal_oled},
    }
