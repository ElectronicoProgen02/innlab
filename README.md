# InnLAB

Registro de pruebas de autonomía del Laboratorio de Innovación (PROGEN).

Las PCB (ESP32 con 3 sensores de presión y 3 INA226) envían sus lecturas cada 5 s.
El laboratorista inicia un **registro por máquina** desde la web, eligiendo la PCB,
las entradas (P1–P3, E1–E3) y la calibración del sensor de presión. Solo se guardan
las entradas que están en uso.

## Estructura

```
main.py              Arranque de FastAPI (y sirve la web compilada en web/dist)
app/config.py        Variables de entorno
app/models.py        Tablas: pcbs, pcb_entradas, calibraciones, registros, mediciones
app/calculos.py      Calibración (recta), presión, energía (Wh)
app/routers/pcb.py   POST /api/pcb/lectura  (lo usa la PCB)
app/routers/web.py   Endpoints de la web (/api/estado, /api/registros, …)
deploy/              Servicio systemd y limpieza de tablas viejas
web/                 Página web (React + Vite). web/dist ya viene compilada.
```

## Página web

La API sirve la página compilada que está en `web/dist`, así que el servidor no
necesita Node. Para modificarla (en un PC con Node 18+):

```bash
cd web
npm install
API_URL=http://18.223.251.115:8000 npm run dev   # desarrollo, contra la API de AWS
npm run build                                  # genera web/dist; súbelo con git
```

Las tablas se crean solas al arrancar, junto con las calibraciones de fábrica
(10 bar y 20 bar).

## Instalar en el servidor (Ubuntu)

```bash
git clone https://github.com/<usuario>/innlab.git ~/InnLAB
cd ~/InnLAB
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # y editar DATABASE_URL, ADMIN_PIN, DEVICE_TOKEN
sudo cp deploy/innlab.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now innlab
```

Actualizar: `git pull && sudo systemctl restart innlab`.
Ver lo que pasa: `journalctl -u innlab -f`.

## Lo que envía la PCB

`POST /api/pcb/lectura` con encabezado `X-Token: <DEVICE_TOKEN>`:

```json
{"id": "PCB-01", "fw": "2.0.0", "rssi": -58,
 "P": [0.912, 1.084, 0.696],
 "E": [[12.41, 1.82], [18.92, 3.07], null]}
```

`P` = voltaje de señal de cada sensor de presión. `E` = [voltaje V, corriente A]
de cada INA226 (null si no responde). La respuesta dice cada cuánto enviar,
qué entradas están grabando y la calibración de cada entrada (para la OLED):

```json
{"ok": true, "intervalo": 5, "rec": ["E1", "P1"],
 "cal": {"P1": [0.127, 0.0186], "P2": [0.127, 0.0186], "P3": [0.1583, 0.004544]}}
```

Presión = (voltaje − offset) / pendiente, en psi.

## Firmware de la PCB

`firmware/innlab_pcb/innlab_pcb.ino` (Arduino IDE, placa *ESP32 Dev Module*).

1. Instala desde el Gestor de librerías: **ArduinoJson** (v7), **INA226_WE**, **Adafruit SH110X** y **Adafruit GFX**.
2. Arriba del archivo, en CONFIGURACIÓN, pon el nombre de la PCB (`PCB-01`, `PCB-02`…; uno distinto por placa),
   el WiFi y el `DEVICE_TOKEN` del `.env` del servidor.
3. Carga el programa. La PCB aparece sola en la web en cuanto envía su primer dato.

Para probar la web sin hardware: `python herramientas/simular_pcb.py http://18.223.251.115:8000 <DEVICE_TOKEN> PCB-99`
