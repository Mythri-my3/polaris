import sys
import os
import time

# Add app to path
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

def test_db():
    print("Checking Database Connection...")
    try:
        from app.database import engine
        from sqlalchemy import text
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        print("✅ Database connection successful.")
        return True
    except Exception as e:
        print(f"❌ Database connection failed: {e}")
        print("   Make sure your Docker container is running (docker compose up -d).")
        return False

def test_redis():
    print("Checking Redis connection...")
    try:
        import redis
        from app.config import settings
        r = redis.from_url(settings.REDIS_URL)
        r.ping()
        print("✅ Redis connection successful.")
        return True
    except Exception as e:
        print(f"❌ Redis connection failed: {e}")
        print("   Make sure your Redis container is running.")
        return False

def test_ollama():
    print("Checking Ollama API...")
    import requests
    from app.config import settings
    
    url = settings.OLLAMA_API_URL.replace("/v1", "")
    try:
        # Check base endpoint
        res = requests.get(url)
        if res.status_code == 200:
            print(f"✅ Ollama service is active at {url}")
        else:
            print(f"⚠️ Ollama replied with status {res.status_code}")
            
        # Check models
        models_res = requests.get(f"{url}/api/tags")
        if models_res.status_code == 200:
            models_list = [m['name'] for m in models_res.json().get('models', [])]
            print(f"Available local models: {models_list}")
            
            # Verify llama3
            target_model = settings.OLLAMA_MODEL
            # Handle versions (e.g. llama3:latest, llama3:8b)
            has_llama = any(target_model in m for m in models_list)
            if has_llama:
                print(f"✅ LLM model '{target_model}' is pulled.")
            else:
                print(f"❌ LLM model '{target_model}' not found in Ollama.")
                print(f"   Please run: 'ollama pull {target_model}' in your terminal.")
                
            # Verify embedding model
            embed_model = settings.OLLAMA_EMBEDDING_MODEL
            has_embed = any(embed_model in m for m in models_list)
            if has_embed:
                print(f"✅ Embedding model '{embed_model}' is pulled.")
            else:
                print(f"❌ Embedding model '{embed_model}' not found in Ollama.")
                print(f"   Please run: 'ollama pull {embed_model}' in your terminal.")
        else:
            print("❌ Could not retrieve pulled models list from Ollama.")
    except Exception as e:
        print(f"❌ Ollama is not accessible at {url}: {e}")
        print("   Make sure the Ollama application is running on your Mac.")

def test_whisper_imports():
    print("Testing Whisper dependencies...")
    try:
        import faster_whisper
        print("✅ faster-whisper package is correctly installed.")
    except ImportError:
        print("❌ faster-whisper is not installed. Run 'pip install -r pyproject.toml' or 'uv pip install .'")

if __name__ == "__main__":
    print("=== MEMOS SYSTEM DIAGNOSTIC COMPANION ===\n")
    test_db()
    print("-" * 40)
    test_redis()
    print("-" * 40)
    test_ollama()
    print("-" * 40)
    test_whisper_imports()
    print("\n=========================================")
