/*
  InnLAB · Firmware de la PCB datalogger · v2.0.0
  ------------------------------------------------
  - Mide 3 sensores de presión (voltaje de señal) y 3 INA226 (voltaje y corriente).
  - Envía SIEMPRE las 6 entradas al servidor; el servidor decide qué guardar
    según los registros activos en la web. Cada cuánto enviar lo dice el servidor
    (5 s normal, 1 s mientras se calibra).
  - El envío corre en una tarea aparte (núcleo 0): la pantalla y el botón nunca
    se traban esperando al servidor.
  - Pantalla OLED con 4 páginas y un solo botón:
      clic corto  -> siguiente página
      clic largo  -> acción de la página (Presión: psi/V · Red: reconectar WiFi)
      30 s sin tocar -> vuelve a Inicio

  Librerías (Gestor de librerías del Arduino IDE):
    - ArduinoJson (Benoit Blanchon) v7
    - INA226_WE (Wolfgang Ewald)
    - Adafruit SH110X  + Adafruit GFX
  Placa: ESP32 Dev Module (core de Espressif 2.x o 3.x)
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <INA226_WE.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>

// ======================= CONFIGURACIÓN (cambiar en cada PCB) =======================
#define PCB_ID        "PCB-01"                      // nombre único de esta PCB
#define WIFI_SSID     "Universo"
#define WIFI_PASSWORD "Un1v3rs0"
#define SERVIDOR      "http://18.223.251.115:8000"   // sin "/" al final
#define DEVICE_TOKEN  "PEGA_AQUI_EL_DEVICE_TOKEN"    // el del archivo .env del servidor
#define FW_VERSION    "2.0.0"
// ====================================================================================

// ---------- Hardware (igual que la versión anterior) ----------
const int PIN_P[3] = {32, 36, 34};   // sensores de presión P1, P2, P3
#define PIN_BTN 15                    // botón (activo en ALTO, pull-down interno)

INA226_WE ina1(0x40);
INA226_WE ina2(0x45);
INA226_WE ina3(0x41);
INA226_WE* INA[3] = {&ina1, &ina2, &ina3};   // E1, E2, E3

Adafruit_SH1106G display(128, 64, &Wire, -1);
Preferences prefs;

// ---------- Lectura de sensores ----------
#define MUESTRAS_ADC      100
#define US_ENTRE_MUESTRAS 50
#define ALPHA_PANTALLA    0.3f   // suavizado SOLO para la pantalla (al servidor va sin filtrar)

// ---------- Estado compartido entre el loop (sensores/pantalla) y la tarea de red ----------
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

struct Lecturas {
  float senal[3];    // V de señal de cada sensor de presión
  float volt[3];     // V de cada INA226
  float amp[3];      // A de cada INA226
  bool  inaOk[3];
};
Lecturas lect;

struct EstadoRed {
  bool     wifi = false;
  int      rssi = 0;
  int      codigo = 0;          // último código HTTP (0 = aún no / sin respuesta)
  uint32_t ultimoOkMs = 0;      // millis() del último envío correcto
  uint32_t intervaloMs = 5000;
  bool     rec[6] = {false};    // P1..P3, E1..E3 grabando en algún registro
  float    calOff[3] = {0.127f, 0.127f, 0.1583f};      // por defecto: 10, 10 y 20 bar
  float    calPen[3] = {0.0186f, 0.0186f, 0.004544f};
};
EstadoRed red;
volatile bool pedirReconexion = false;

// ---------- Pantalla y botón ----------
enum Pagina { INICIO = 0, PRESION, ELECTRICO, RED, TOTAL_PAGINAS };
enum Evento { NADA, CORTO, LARGO };
int pagina = INICIO;
bool presionEnVoltios = false;
uint32_t ultimaTecla = 0;
float psiPantalla[3] = {0, 0, 0};

// ==================================================================================
//                                   SENSORES
// ==================================================================================
float leerVoltajeSenal(int pin) {
  long suma = 0;
  for (int i = 0; i < MUESTRAS_ADC; i++) {
    suma += analogRead(pin);
    delayMicroseconds(US_ENTRE_MUESTRAS);
  }
  // Misma conversión que el firmware anterior: las calibraciones existentes siguen sirviendo
  return (suma / (float)MUESTRAS_ADC / 4095.0f) * 3.3f;
}

void leerSensores() {
  Lecturas l;
  for (int i = 0; i < 3; i++) l.senal[i] = leerVoltajeSenal(PIN_P[i]);
  for (int i = 0; i < 3; i++) {
    l.inaOk[i] = lect.inaOk[i];
    l.volt[i] = l.inaOk[i] ? INA[i]->getBusVoltage_V() : NAN;
    l.amp[i]  = l.inaOk[i] ? INA[i]->getCurrent_mA() / 1000.0f : NAN;
  }
  portENTER_CRITICAL(&mux);
  lect = l;
  portEXIT_CRITICAL(&mux);
}

float aPsi(int canal, float senal) {
  float off, pen;
  portENTER_CRITICAL(&mux);
  off = red.calOff[canal];
  pen = red.calPen[canal];
  portEXIT_CRITICAL(&mux);
  if (pen <= 0) return 0;
  float p = (senal - off) / pen;
  return p < 0 ? 0 : p;
}

// ==================================================================================
//                         RED (tarea aparte en el núcleo 0)
// ==================================================================================
void guardarCalibracionNVS() {
  prefs.begin("innlab", false);
  for (int i = 0; i < 3; i++) {
    char k[6];
    snprintf(k, sizeof(k), "off%d", i); prefs.putFloat(k, red.calOff[i]);
    snprintf(k, sizeof(k), "pen%d", i); prefs.putFloat(k, red.calPen[i]);
  }
  prefs.end();
}

void cargarCalibracionNVS() {
  prefs.begin("innlab", true);
  for (int i = 0; i < 3; i++) {
    char k[6];
    snprintf(k, sizeof(k), "off%d", i); red.calOff[i] = prefs.getFloat(k, red.calOff[i]);
    snprintf(k, sizeof(k), "pen%d", i); red.calPen[i] = prefs.getFloat(k, red.calPen[i]);
  }
  prefs.end();
}

// Arma el JSON con las 6 entradas: {"id":..,"P":[..],"E":[[V,A],null,..]}
String armarJson(const Lecturas& l, int rssi) {
  String s;
  s.reserve(220);
  s += "{\"id\":\"" PCB_ID "\",\"fw\":\"" FW_VERSION "\",\"rssi\":";
  s += rssi;
  s += ",\"ip\":\"";
  s += WiFi.localIP().toString();
  s += "\",\"P\":[";
  for (int i = 0; i < 3; i++) {
    if (i) s += ',';
    s += String(l.senal[i], 4);
  }
  s += "],\"E\":[";
  for (int i = 0; i < 3; i++) {
    if (i) s += ',';
    if (l.inaOk[i] && !isnan(l.volt[i]) && !isnan(l.amp[i])) {
      s += '['; s += String(l.volt[i], 3); s += ','; s += String(l.amp[i], 4); s += ']';
    } else {
      s += "null";
    }
  }
  s += "]}";
  return s;
}

void procesarRespuesta(const String& cuerpo) {
  JsonDocument doc;
  if (deserializeJson(doc, cuerpo)) return;

  // Primero se interpreta todo en variables locales...
  int intervalo = doc["intervalo"] | 5;
  bool rec[6] = {false};
  for (JsonVariant v : doc["rec"].as<JsonArray>()) {
    const char* e = v.as<const char*>();
    if (!e || strlen(e) != 2) continue;
    int n = e[1] - '1';
    if (n < 0 || n > 2) continue;
    if (e[0] == 'P') rec[n] = true;
    if (e[0] == 'E') rec[3 + n] = true;
  }
  const char* nombres[3] = {"P1", "P2", "P3"};
  bool hayCal[3] = {false};
  float off[3], pen[3];
  for (int i = 0; i < 3; i++) {
    JsonArray c = doc["cal"][nombres[i]].as<JsonArray>();
    if (c.size() == 2 && c[1].as<float>() > 0) {
      hayCal[i] = true;
      off[i] = c[0].as<float>();
      pen[i] = c[1].as<float>();
    }
  }

  // ...y luego se copia al estado compartido en una sección crítica corta
  bool calCambio = false;
  portENTER_CRITICAL(&mux);
  red.intervaloMs = (uint32_t)constrain(intervalo, 1, 60) * 1000UL;
  for (int i = 0; i < 6; i++) red.rec[i] = rec[i];
  for (int i = 0; i < 3; i++) {
    if (hayCal[i] && (fabsf(off[i] - red.calOff[i]) > 1e-6f || fabsf(pen[i] - red.calPen[i]) > 1e-9f)) {
      red.calOff[i] = off[i];
      red.calPen[i] = pen[i];
      calCambio = true;
    }
  }
  portEXIT_CRITICAL(&mux);

  if (calCambio) guardarCalibracionNVS();   // la OLED muestra psi aunque luego no haya red
}

void enviarLectura() {
  Lecturas copia;
  portENTER_CRITICAL(&mux);
  copia = lect;
  portEXIT_CRITICAL(&mux);

  int rssi = WiFi.RSSI();
  String json = armarJson(copia, rssi);

  HTTPClient http;
  http.setTimeout(4000);
  http.setConnectTimeout(3000);
  http.begin(SERVIDOR "/api/pcb/lectura");
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Token", DEVICE_TOKEN);
  int codigo = http.POST(json);
  String cuerpo = (codigo > 0) ? http.getString() : "";
  http.end();

  if (codigo == 200) procesarRespuesta(cuerpo);

  portENTER_CRITICAL(&mux);
  red.codigo = codigo;
  red.rssi = rssi;
  if (codigo == 200) red.ultimoOkMs = millis();
  portEXIT_CRITICAL(&mux);

  Serial.printf("[RED] POST %d  %s\n", codigo, json.c_str());
}

void tareaRed(void*) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t ultimoIntento = millis();
  uint32_t ultimoEnvio = 0;

  for (;;) {
    bool conectado = WiFi.status() == WL_CONNECTED;
    portENTER_CRITICAL(&mux);
    red.wifi = conectado;
    uint32_t intervalo = red.intervaloMs;
    portEXIT_CRITICAL(&mux);

    if (pedirReconexion || (!conectado && millis() - ultimoIntento > 10000)) {
      pedirReconexion = false;
      Serial.println("[RED] Reconectando WiFi...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      ultimoIntento = millis();
    }

    if (conectado && millis() - ultimoEnvio >= intervalo) {
      ultimoEnvio = millis();
      enviarLectura();
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// ==================================================================================
//                                    BOTÓN
// ==================================================================================
bool presionado = false;
uint32_t tInicio = 0;

Evento leerBoton() {
  static uint32_t tCambio = 0;
  bool alto = digitalRead(PIN_BTN) == HIGH;

  if (millis() - tCambio < 30) return NADA;   // antirrebote

  if (alto && !presionado) {
    presionado = true;
    tInicio = tCambio = millis();
  } else if (!alto && presionado) {
    presionado = false;
    tCambio = millis();
    return (millis() - tInicio >= 1000) ? LARGO : CORTO;
  }
  return NADA;
}

bool clicLargoListo() {   // ya pasó 1 s presionado: al soltar será clic largo
  return presionado && millis() - tInicio >= 1000;
}

// ==================================================================================
//                                   PANTALLA
// ==================================================================================
void puntosPagina() {
  for (int i = 0; i < TOTAL_PAGINAS; i++) {
    int x = 64 - (TOTAL_PAGINAS * 8) / 2 + i * 8 + 2;
    if (i == pagina) display.fillCircle(x, 60, 2, SH110X_WHITE);
    else display.drawCircle(x, 60, 2, SH110X_WHITE);
  }
}

void titulo(const char* t) {
  display.setCursor(0, 0);
  display.print(t);
  display.drawFastHLine(0, 10, 128, SH110X_WHITE);
}

void barrasWifi(int x, int y, bool wifi, int rssi) {
  int n = !wifi ? 0 : rssi > -60 ? 4 : rssi > -70 ? 3 : rssi > -80 ? 2 : 1;
  for (int i = 0; i < 4; i++) {
    int h = 2 + i * 2;
    if (i < n) display.fillRect(x + i * 4, y + 8 - h, 3, h, SH110X_WHITE);
    else display.drawPixel(x + i * 4 + 1, y + 7, SH110X_WHITE);
  }
  if (!wifi) { display.setCursor(x - 6, y); display.print("x"); }
}

void dibujarInicio(const EstadoRed& r) {
  display.setCursor(0, 0);
  display.print("InnLAB");
  barrasWifi(110, 0, r.wifi, r.rssi);

  display.setTextSize(2);
  int ancho = strlen(PCB_ID) * 12;
  display.setCursor(max(0, (128 - ancho) / 2), 16);
  display.print(PCB_ID);
  display.setTextSize(1);

  int grabando = 0;
  for (int i = 0; i < 6; i++) grabando += r.rec[i];
  display.setCursor(0, 40);
  if (grabando) { display.fillCircle(3, 43, 3, SH110X_WHITE); display.setCursor(10, 40); display.printf("REC %d entrada%s", grabando, grabando == 1 ? "" : "s"); }
  else display.print("Sin registros activos");

  display.setCursor(0, 50);
  if (!r.wifi) display.print("Sin WiFi");
  else if (r.codigo == 200 && millis() - r.ultimoOkMs < r.intervaloMs * 3) display.print("Servidor OK");
  else if (r.codigo == 401) display.print("ERROR: token invalido");
  else if (r.codigo == 0) display.print("Conectando...");
  else display.printf("Servidor ERR %d", r.codigo);
}

void dibujarPresion(const Lecturas& l, const EstadoRed& r) {
  titulo(presionEnVoltios ? "PRESION  senal (V)" : "PRESION  (psi)");
  for (int i = 0; i < 3; i++) {
    int y = 15 + i * 13;
    if (r.rec[i]) display.fillCircle(3, y + 3, 3, SH110X_WHITE);
    else display.drawCircle(3, y + 3, 3, SH110X_WHITE);
    display.setCursor(10, y);
    display.printf("P%d", i + 1);
    char txt[12];
    if (presionEnVoltios) snprintf(txt, sizeof(txt), "%.3f V", l.senal[i]);
    else snprintf(txt, sizeof(txt), "%.1f", psiPantalla[i]);
    display.setCursor(128 - strlen(txt) * 6, y);
    display.print(txt);
  }
  puntosPagina();
}

void dibujarElectrico(const Lecturas& l, const EstadoRed& r) {
  titulo("ELECTRICO  V | A | W");
  for (int i = 0; i < 3; i++) {
    int y = 15 + i * 13;
    if (r.rec[3 + i]) display.fillCircle(3, y + 3, 3, SH110X_WHITE);
    else display.drawCircle(3, y + 3, 3, SH110X_WHITE);
    display.setCursor(10, y);
    if (!l.inaOk[i] || isnan(l.volt[i])) {
      display.printf("E%d   --.-  -.--  --.-", i + 1);
    } else {
      display.printf("E%d%6.2f%5.2f%6.1f", i + 1, l.volt[i], l.amp[i], l.volt[i] * l.amp[i]);
    }
  }
  puntosPagina();
}

void dibujarRed(const EstadoRed& r) {
  titulo("RED");
  display.setCursor(0, 14);
  if (r.wifi) display.printf("%.12s %ddBm", WIFI_SSID, r.rssi);
  else display.print("WiFi desconectado");
  display.setCursor(0, 24);
  if (r.wifi) display.printf("IP %s", WiFi.localIP().toString().c_str());
  else display.print("Clic largo:reconectar");
  display.setCursor(0, 34);
  if (r.ultimoOkMs) display.printf("Envio OK hace %lus", (unsigned long)((millis() - r.ultimoOkMs) / 1000));
  else display.print("Aun sin envios");
  display.setCursor(0, 44);
  display.printf("Cada %lus  fw %s", (unsigned long)(r.intervaloMs / 1000), FW_VERSION);
  puntosPagina();
}

void dibujar() {
  Lecturas l;
  EstadoRed r;
  portENTER_CRITICAL(&mux);
  l = lect;
  r = red;
  portEXIT_CRITICAL(&mux);

  for (int i = 0; i < 3; i++) {
    psiPantalla[i] = ALPHA_PANTALLA * aPsi(i, l.senal[i]) + (1 - ALPHA_PANTALLA) * psiPantalla[i];
  }

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SH110X_WHITE);
  switch (pagina) {
    case INICIO:    dibujarInicio(r); puntosPagina(); break;
    case PRESION:   dibujarPresion(l, r); break;
    case ELECTRICO: dibujarElectrico(l, r); break;
    case RED:       dibujarRed(r); break;
  }
  // Aviso mientras se mantiene el botón (para saber cuándo soltar en el clic largo)
  if (clicLargoListo() && (pagina == PRESION || pagina == RED)) {
    display.fillRect(0, 54, 128, 10, SH110X_BLACK);
    display.setCursor(30, 55);
    display.print("suelta...");
  }
  display.display();
}

// ==================================================================================
//                                 SETUP / LOOP
// ==================================================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\nInnLAB PCB " PCB_ID " fw " FW_VERSION);

  pinMode(PIN_BTN, INPUT_PULLDOWN);
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  Wire.begin();
  Wire.setClock(400000);

  display.begin(0x3C, true);
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SH110X_WHITE);
  display.setCursor(0, 0);  display.print("InnLAB");
  display.setCursor(0, 20); display.print(PCB_ID);
  display.setCursor(0, 40); display.print("Iniciando...");
  display.display();

  for (int i = 0; i < 3; i++) {
    lect.inaOk[i] = INA[i]->init();
    if (lect.inaOk[i]) INA[i]->setMeasureMode(CONTINUOUS);
    Serial.printf("INA E%d: %s\n", i + 1, lect.inaOk[i] ? "OK" : "NO RESPONDE");
  }

  cargarCalibracionNVS();
  leerSensores();
  for (int i = 0; i < 3; i++) psiPantalla[i] = aPsi(i, lect.senal[i]);

  // La red corre en el núcleo 0; sensores, pantalla y botón en el loop (núcleo 1)
  xTaskCreatePinnedToCore(tareaRed, "red", 8192, nullptr, 1, nullptr, 0);
}

void loop() {
  static uint32_t ultimaLectura = 0, ultimoDibujo = 0;

  Evento ev = leerBoton();
  if (ev != NADA) ultimaTecla = millis();
  if (ev == CORTO) pagina = (pagina + 1) % TOTAL_PAGINAS;
  if (ev == LARGO) {
    if (pagina == PRESION) presionEnVoltios = !presionEnVoltios;
    if (pagina == RED) pedirReconexion = true;
  }
  if (pagina != INICIO && millis() - ultimaTecla > 30000) pagina = INICIO;

  if (millis() - ultimaLectura >= 100) {   // ~10 lecturas por segundo
    ultimaLectura = millis();
    leerSensores();
  }
  if (millis() - ultimoDibujo >= 150) {
    ultimoDibujo = millis();
    dibujar();
  }
  delay(5);
}
