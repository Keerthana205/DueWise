from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import account, auth, deadlines, extract, health, summary


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="DueWise API", version="0.1.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(account.router)
    app.include_router(extract.router)
    app.include_router(deadlines.router)
    app.include_router(summary.router)
    return app


app = create_app()
