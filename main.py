"""InnLAB – registro de pruebas de autonomía del Laboratorio de Innovación.

Arranque:  uvicorn main:app --host 0.0.0.0 --port 8000
Docs API:  /docs
"""
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.database import Base, SessionLocal, engine
from app.routers import pcb, web
from app.servicios import sembrar_calibraciones

WEB_DIR = Path(__file__).parent / "web" / "dist"


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with SessionLocal() as db:
        await sembrar_calibraciones(db)
    yield
    await engine.dispose()


app = FastAPI(title="InnLAB", version="2.0.0", lifespan=lifespan,
              docs_url="/docs", redoc_url=None)

# La web se sirve desde el mismo servidor; CORS abierto solo para desarrollo local
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(pcb.router)
app.include_router(web.router)


@app.get("/api/salud", tags=["Web"], summary="Prueba de vida")
async def salud():
    return {"ok": True}


# ---- Página web (React compilado en web/dist) ----
if WEB_DIR.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIR / "assets"), name="assets")

    @app.get("/{ruta:path}", include_in_schema=False)
    async def spa(ruta: str):
        archivo = WEB_DIR / ruta
        if ruta and archivo.is_file() and WEB_DIR in archivo.resolve().parents:
            return FileResponse(archivo)
        return FileResponse(WEB_DIR / "index.html")
