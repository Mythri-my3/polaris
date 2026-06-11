import os
from pydantic_settings import BaseSettings
from pydantic import Field

class Settings(BaseSettings):
    DATABASE_URL: str = Field(
        default="sqlite:///./memos.db",
        env="DATABASE_URL"
    )
    REDIS_URL: str = Field(
        default="redis://localhost:6379/0",
        env="REDIS_URL"
    )
    OLLAMA_API_URL: str = Field(
        default="http://localhost:11434/v1",
        env="OLLAMA_API_URL"
    )
    OLLAMA_MODEL: str = Field(
        default="llama3",
        env="OLLAMA_MODEL"
    )
    OLLAMA_EMBEDDING_MODEL: str = Field(
        default="nomic-embed-text",
        env="OLLAMA_EMBEDDING_MODEL"
    )
    JWT_SECRET: str = Field(
        default="super-secret-memos-token-key-should-be-changed",
        env="JWT_SECRET"
    )
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRATION_MINUTES: int = 1440
    
    # Store audio uploads in a shared folder in the workspace
    UPLOAD_DIR: str = Field(
        default=os.path.abspath(os.path.join(os.path.dirname(__file__), "../../uploads")),
        env="UPLOAD_DIR"
    )

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()

# Ensure upload directory exists
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
