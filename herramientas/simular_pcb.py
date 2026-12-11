"""Simula una PCB enviando datos al servidor (para probar la web sin hardware).

Uso:  python simular_pcb.py http://18.223.251.115:8000 <DEVICE_TOKEN> [PCB-99]
Ctrl+C para detener. Envía exactamente el mismo JSON que el firmware.
"""
import json
import math
import random
import sys
import time
import urllib.request

servidor, token = sys.argv[1].rstrip("/"), sys.argv[2]
pcb = sys.argv[3] if len(sys.argv) > 3 else "PCB-99"
intervalo, k = 5, 0
print(f"Simulando {pcb} contra {servidor} (Ctrl+C para salir)")
while True:
    k += 1
    psi = 42 + math.sin(k / 5) * 1.5
    cuerpo = {
        "id": pcb, "fw": "sim", "rssi": -60, "ip": "simulador",
        "P": [round(0.127 + 0.0186 * psi, 4), 0.1300, round(0.1583 + 0.004544 * 118, 4)],
        "E": [[round(12.6 - k * 0.003, 3), round(1.8 + random.uniform(-.05, .05), 4)], [18.9, 3.05], None],
    }
    req = urllib.request.Request(f"{servidor}/api/pcb/lectura", data=json.dumps(cuerpo).encode(),
                                 headers={"Content-Type": "application/json", "X-Token": token}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            resp = json.loads(r.read())
            intervalo = resp.get("intervalo", 5)
            print(time.strftime("%H:%M:%S"), "OK · grabando:", resp.get("rec") or "nada")
    except Exception as e:
        print(time.strftime("%H:%M:%S"), "ERROR:", e)
    time.sleep(intervalo)
