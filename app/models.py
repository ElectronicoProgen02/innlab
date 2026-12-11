"""Tablas de la base de datos.

- Dispositivo:  cada PCB (se registra sola la primera vez que envía datos).
- Calibracion:  recta voltaje -> presión de un tipo/ejemplar de sensor.
- Entrada:      última calibración usada en cada entrada de presión (P1..P3) de cada PCB
                (se propone al crear un registro y la usa la OLED para mostrar psi).
- Registro:     una máquina en prueba: su información, qué entradas usa, con qué
                calibración, inicio y fin.
- Medicion:     cada lectura guardada de un registro (solo de las entradas en uso).
"""
from datetime import datetime

from sqlalchemy import (BigInteger, Boolean, DateTime, Float, ForeignKey, Index,
                        Integer, String, Text, func)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


class Dispositivo(Base):
    __tablename__ = "pcbs"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # ej. "PCB-01"
    nombre: Mapped[str | None] = mapped_column(String(100))
    firmware: Mapped[str | None] = mapped_column(String(20))
    rssi: Mapped[int | None] = mapped_column(Integer)
    ip: Mapped[str | None] = mapped_column(String(45))
    ultimo_contacto: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Última lectura cruda: {"P": [v1, v2, v3], "E": [[V, A], [V, A], [V, A]]}
    ultima_lectura: Mapped[dict | None] = mapped_column(JSONB)
    calibrando_hasta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    creado: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Calibracion(Base):
    __tablename__ = "calibraciones"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    nombre: Mapped[str] = mapped_column(String(100))
    # presion = (voltaje - offset) / pendiente
    offset: Mapped[float] = mapped_column(Float)
    pendiente: Mapped[float] = mapped_column(Float)
    unidad: Mapped[str] = mapped_column(String(10), default="psi")
    puntos: Mapped[list | None] = mapped_column(JSONB)  # [{"v": 0.5, "p": 20.0}, ...]
    r2: Mapped[float | None] = mapped_column(Float)
    predeterminada: Mapped[bool] = mapped_column(Boolean, default=False)
    creada: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Entrada(Base):
    __tablename__ = "pcb_entradas"

    dispositivo_id: Mapped[str] = mapped_column(ForeignKey("pcbs.id", ondelete="CASCADE"), primary_key=True)
    entrada: Mapped[str] = mapped_column(String(4), primary_key=True)  # P1, P2, P3
    calibracion_id: Mapped[int] = mapped_column(ForeignKey("calibraciones.id"))


class Registro(Base):
    __tablename__ = "registros"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    maquina: Mapped[str] = mapped_column(String(150))
    bateria: Mapped[str | None] = mapped_column(String(150))
    bomba: Mapped[str | None] = mapped_column(String(150))
    responsable: Mapped[str | None] = mapped_column(String(100))
    observaciones: Mapped[str | None] = mapped_column(Text)

    dispositivo_id: Mapped[str] = mapped_column(ForeignKey("pcbs.id"))
    entrada_presion: Mapped[str | None] = mapped_column(String(4))     # P1..P3 o None
    entrada_electrica: Mapped[str | None] = mapped_column(String(4))   # E1..E3 o None
    calibracion_id: Mapped[int | None] = mapped_column(ForeignKey("calibraciones.id"))

    inicio: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    fin: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # None = registrando
    energia_wh: Mapped[float | None] = mapped_column(Float)  # se guarda al finalizar


class Medicion(Base):
    __tablename__ = "mediciones"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    registro_id: Mapped[int] = mapped_column(ForeignKey("registros.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    senal_v: Mapped[float | None] = mapped_column(Float)    # voltaje crudo del sensor de presión
    presion: Mapped[float | None] = mapped_column(Float)
    voltaje: Mapped[float | None] = mapped_column(Float)
    corriente: Mapped[float | None] = mapped_column(Float)  # A
    potencia: Mapped[float | None] = mapped_column(Float)   # W

    __table_args__ = (Index("ix_mediciones_registro_ts", "registro_id", "ts"),)
