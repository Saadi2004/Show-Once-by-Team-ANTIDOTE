from pathlib import Path
import os
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
PROMPTS_DIR = BASE_DIR / "prompts"
GENERATED_DIR = BASE_DIR / "generated"
GUIDES_DIR = GENERATED_DIR / "guides"
CHECKS_DIR = GENERATED_DIR / "results"
FRAMES_DIR = GENERATED_DIR / "frames"
TMP_DIR = GENERATED_DIR / "tmp"

# Gemini settings (per Section 6 & 7.1)
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-4-hydrogen")
GEMINI_TEMPERATURE = 0.2  # Low randomness (0.2 or lower)

# Video limits (per Section 5.1 & user requirement)
MAX_VIDEO_SECONDS = 130
MAX_VIDEO_MB = 100
ALLOWED_EXTENSIONS = {".mp4", ".mov"}
TARGET_HEIGHT = 720

# Demo IDs
DEMO_GUIDE_ID = "demo-espresso-clean"
DEMO_CHECK_ID = "demo-check-step4-missed"
