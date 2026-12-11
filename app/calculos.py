"""Cálculos puros: calibración, presión y energía. Sin base de datos."""
from datetime import datetime

from .config import MAX_HUECO_ENERGIA_S


def presion_desde_voltaje(voltaje: float | None, offset: float, pendiente: float) -> float | None:
    """presion = (voltaje - offset) / pendiente, nunca negativa."""
    if voltaje is None or not pendiente:
        return None
    p = (voltaje - offset) / pendiente
    return round(max(p, 0.0), 3)


def ajustar_recta(puntos: list[dict]) -> dict:
    """Regresión lineal voltaje = pendiente * presion + offset (igual que el Excel:
    PENDIENTE(V; P), INTERSECCION.EJE(V; P), COEFICIENTE.R2).

    puntos: [{"v": voltaje, "p": presion}, ...] con al menos 2 presiones distintas.
    """
    if len(puntos) < 2:
        raise ValueError("Se necesitan al menos 2 puntos")
    n = len(puntos)
    xs = [float(pt["p"]) for pt in puntos]
    ys = [float(pt["v"]) for pt in puntos]
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        raise ValueError("Los puntos deben tener presiones distintas")
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    pendiente = sxy / sxx
    if pendiente <= 0:
        raise ValueError("La señal debe aumentar con la presión (pendiente positiva)")
    offset = my - pendiente * mx
    syy = sum((y - my) ** 2 for y in ys)
    r2 = 1.0 if syy == 0 else (sxy * sxy) / (sxx * syy)
    return {"pendiente": pendiente, "offset": offset, "r2": r2}


def potencia(voltaje: float | None, corriente: float | None) -> float | None:
    if voltaje is None or corriente is None:
        return None
    return round(voltaje * corriente, 3)


def energia_acumulada(filas: list[tuple[datetime, float | None]]) -> list[float]:
    """Integra la potencia (W) en el tiempo con trapecios y devuelve Wh acumulados
    para cada fila. Los huecos largos (equipo sin datos) no se integran."""
    total = 0.0
    salida = []
    prev_t, prev_w = None, None
    for t, w in filas:
        if prev_t is not None and w is not None and prev_w is not None:
            dt = (t - prev_t).total_seconds()
            if 0 < dt <= MAX_HUECO_ENERGIA_S:
                total += (prev_w + w) / 2 * dt / 3600.0
        salida.append(round(total, 4))
        if w is not None:
            prev_t, prev_w = t, w
    return salida
