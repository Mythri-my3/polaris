from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import time

from app.database import Base, engine
from app.routes import router
from app.config import settings

# Attempt to auto-create tables on startup (handy for local SQLite or Postgres developers)
# In production/advanced setups, Alembic migrations are preferred.
# We wrap this in a retry block to wait for PostgreSQL to boot up if started concurrently via docker-compose.
print("Initializing database connection...")
for attempt in range(5):
    try:
        Base.metadata.create_all(bind=engine)
        print("Database tables validated/created successfully.")
        break
    except Exception as e:
        print(f"Database connection attempt {attempt+1} failed: {e}. Retrying in 3 seconds...")
        time.sleep(3)
else:
    print("WARNING: Could not automatically establish database connection or create tables.")

app = FastAPI(
    title="Memos Backend API",
    description="Local FastAPI backend serving audio uploads, transcription queues, and career intelligence pattern analysis.",
    version="1.0.0"
)

# Configure CORS for Expo mobile client connections
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Allow all origins in local development
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routes
app.include_router(router, prefix="/api")

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "time": time.time(),
        "ollama_url": settings.OLLAMA_API_URL,
        "upload_dir": settings.UPLOAD_DIR
    }
