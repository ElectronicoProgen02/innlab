"""Configuración leída desde variables de entorno (.env)."""
import os
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("Falta DATABASE_URL en el archivo .env")

# PIN para acciones delicadas desde la web (calibrar, borrar registros)
ADMIN_PIN = os.getenv("ADMIN_PIN", "1234")

# Token que deben enviar las PCB en el encabezado X-Token (vacío = sin verificación)
DEVICE_TOKEN = os.getenv("DEVICE_TOKEN", "")

# Zona horaria para mostrar fechas y para el CSV
ZONA = ZoneInfo(os.getenv("ZONA_HORARIA", "America/Bogota"))

# Cada cuántos segundos envía la PCB en modo normal y en modo calibración
INTERVALO_NORMAL_S = int(os.getenv("INTERVALO_S", "5"))
INTERVALO_CALIBRACION_S = 1
MINUTOS_MODO_CALIBRACION = 10

# Si no llegan datos en este tiempo, la PCB se considera desconectada
SEGUNDOS_EN_LINEA = INTERVALO_NORMAL_S * 3

# Para calcular Wh: huecos mayores a esto no se integran (equipo sin datos)
MAX_HUECO_ENERGIA_S = INTERVALO_NORMAL_S * 4

ENTRADAS_PRESION = ("P1", "P2", "P3")
ENTRADAS_ELECTRICAS = ("E1", "E2", "E3")
