import os
import time
from pathlib import Path
from typing import Type, TypeVar
from google import genai
from google.genai import types
from pydantic import BaseModel, ValidationError

from config.settings import GEMINI_MODEL, GEMINI_TEMPERATURE, PROMPTS_DIR
from modules.models import RawGuideOutput

T = TypeVar("T", bound=BaseModel)


def is_gemini_configured() -> bool:
    key = os.getenv("GEMINI_API_KEY", "").strip()
    return bool(key and key != "MY_GEMINI_API_KEY")


def get_genai_client() -> genai.Client:
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key or key == "MY_GEMINI_API_KEY":
        raise RuntimeError(
            "GEMINI_API_KEY is not set. Add it in Secrets/environment, or use the pre-generated Demo Guide."
        )
    return genai.Client(api_key=key)


def upload_video_and_wait(client: genai.Client, video_path: Path):
    uploaded = client.files.upload(file=str(video_path))
    for _ in range(45):
        state_name = getattr(uploaded.state, "name", str(uploaded.state))
        if state_name == "ACTIVE":
            return uploaded
        if state_name == "FAILED":
            raise RuntimeError("Gemini video processing failed. Try a shorter or clearer MP4 clip.")
        time.sleep(1.5)
        uploaded = client.files.get(name=uploaded.name)
    raise RuntimeError("Timed out waiting for Gemini video upload to become active.")


def delete_remote_file_quietly(client: genai.Client, file_name: str) -> None:
    try:
        client.files.delete(name=file_name)
    except Exception:
        pass


def validate_with_single_retry(schema_cls: Type[T], invoke_fn) -> T:
    """Call Gemini and validate with Pydantic; if invalid, retry once with the error message."""
    last_error = "Invalid JSON response."
    for attempt in range(2):
        raw_text = invoke_fn(last_error if attempt == 1 else None)
        cleaned = (raw_text or "").strip()
        try:
            return schema_cls.model_validate_json(cleaned)
        except (ValidationError, ValueError) as exc:
            last_error = str(exc)
    raise RuntimeError(f"AI output failed validation after retry: {last_error}")


def generate_guide_from_video(video_path: Path, duration_seconds: float) -> RawGuideOutput:
    client = get_genai_client()
    prompt_template = (PROMPTS_DIR / "guide.txt").read_text(encoding="utf-8")
    base_prompt = prompt_template.format(duration_seconds=duration_seconds)

    uploaded = upload_video_and_wait(client, video_path)
    try:
        def _invoke(retry_error: str | None) -> str:
            prompt = base_prompt
            if retry_error:
                prompt += f"\n\nYour previous JSON failed Pydantic validation with:\n{retry_error}\nFix it and return JSON only."
            resp = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=[uploaded, prompt],
                config=types.GenerateContentConfig(
                    temperature=GEMINI_TEMPERATURE,
                    response_mime_type="application/json",
                    response_schema=RawGuideOutput,
                ),
            )
            return resp.text or ""

        return validate_with_single_retry(RawGuideOutput, _invoke)
    finally:
        if getattr(uploaded, "name", None):
            delete_remote_file_quietly(client, uploaded.name)
