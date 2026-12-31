from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.admin import router as admin_router
from app.api.auth import router as auth_router
from app.api.budgets import router as budgets_router
from app.api.donnees import router as donnees_router
from app.api.health import router as health_router
from app.api.imports import router as imports_router
from app.api.notifications import router as notifications_router
from app.api.parametrage import router as parametrage_router
from app.api.parcours import router as parcours_router
from app.api.periodes import router as periodes_router
from app.api.pilotage import router as pilotage_router
from app.api.rapports import router as rapports_router
from app.api.reglages import router as reglages_router
from app.api.salaries import router as salaries_router
from app.api.support import router as support_router
from app.api.synthese import router as synthese_router
from app.core.config import settings
from app.imports import dossier
from app.kpi import prechauffage
from app.security.contexte import MemeOrigineMiddleware, OrigineMiddleware


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Surveillance du dossier de paie et préchauffage des rapports : jamais lancés par les
    tests."""
    if settings.ENV != "test":
        dossier.demarrer()
        prechauffage.demarrer()
    yield
    prechauffage.arreter()
    dossier.arreter()


app = FastAPI(
    lifespan=lifespan,
    title=settings.APP_NAME,
    docs_url=None if settings.ENV == "prod" else "/docs",
    redoc_url=None,
    openapi_url=None if settings.ENV == "prod" else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)
app.add_middleware(MemeOrigineMiddleware)
app.add_middleware(OrigineMiddleware)  # ajouté en dernier : s'exécute en premier
app.include_router(health_router)
app.include_router(auth_router, prefix=settings.API_PREFIX)
app.include_router(admin_router, prefix=settings.API_PREFIX)
app.include_router(synthese_router, prefix=settings.API_PREFIX)
app.include_router(imports_router, prefix=settings.API_PREFIX)
app.include_router(support_router, prefix=settings.API_PREFIX)
app.include_router(periodes_router, prefix=settings.API_PREFIX)
app.include_router(parametrage_router, prefix=settings.API_PREFIX)
app.include_router(budgets_router, prefix=settings.API_PREFIX)
app.include_router(pilotage_router, prefix=settings.API_PREFIX)
app.include_router(rapports_router, prefix=settings.API_PREFIX)
app.include_router(salaries_router, prefix=settings.API_PREFIX)
app.include_router(parcours_router, prefix=settings.API_PREFIX)
app.include_router(donnees_router, prefix=settings.API_PREFIX)
app.include_router(reglages_router, prefix=settings.API_PREFIX)
app.include_router(notifications_router, prefix=settings.API_PREFIX)
