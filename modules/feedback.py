from google.genai import types

from config.settings import GEMINI_MODEL, GEMINI_TEMPERATURE, PROMPTS_DIR
from modules.guide_generator import get_genai_client, validate_with_single_retry
from modules.models import FeedbackOutput


def generate_step_feedback(
    step_number: int,
    step_title: str,
    done_looks_like: str,
    evidence: str,
    spoken_cue: str,
    status: str,
    pass2_reason: str,
) -> FeedbackOutput:
    """Generate short, blame-free 2-sentence feedback + longer explanation for wrong/missed steps."""
    template = (PROMPTS_DIR / "feedback.txt").read_text(encoding="utf-8")
    prompt = template.format(
        step_number=step_number,
        step_title=step_title,
        status=status,
        done_looks_like=done_looks_like,
        evidence=evidence,
        pass2_reason=pass2_reason,
        spoken_cue=spoken_cue or "None",
    )

    try:
        client = get_genai_client()

        def _invoke(retry_error: str | None) -> str:
            full_prompt = prompt
            if retry_error:
                full_prompt += f"\n\nFix validation error: {retry_error}"
            resp = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=full_prompt,
                config=types.GenerateContentConfig(
                    temperature=GEMINI_TEMPERATURE,
                    response_mime_type="application/json",
                    response_schema=FeedbackOutput,
                ),
            )
            return resp.text or ""

        return validate_with_single_retry(FeedbackOutput, _invoke)
    except Exception:
        if status == "missed":
            short = f"Step {step_number} was missed. Complete '{step_title}' so that: {done_looks_like}"
        else:
            short = f"Step {step_number} did not match the guide. Adjust so that: {done_looks_like}"
        return FeedbackOutput(
            short_feedback=short,
            detailed_feedback=f"Expected result: {done_looks_like}. Observed in video: {evidence}.",
        )
