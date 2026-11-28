from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional
from PIL import Image
from google.genai import types

from config.settings import GEMINI_MODEL, GEMINI_TEMPERATURE, PROMPTS_DIR
from modules.feedback import generate_step_feedback
from modules.frame_extractor import extract_frame, is_frame_too_blurry_or_dark
from modules.guide_generator import (
    delete_remote_file_quietly,
    get_genai_client,
    upload_video_and_wait,
    validate_with_single_retry,
)
from modules.models import (
    CheckResult,
    CheckStepResult,
    ConfidenceLevel,
    Guide,
    GuideStep,
    OverallResult,
    Pass1Output,
    Pass1StepItem,
    Pass2Answer,
    Pass2Output,
    StepStatus,
)
from modules.storage import get_check_dir, save_check_result


def combine_passes(
    pass1_seen: bool,
    pass1_confidence: ConfidenceLevel,
    pass2_answer: Pass2Answer,
    pass2_confidence: ConfidenceLevel,
) -> StepStatus:
    """Combine Pass 1 (video) and Pass 2 (single frame) in plain Python code (Section 5.2)."""
    if not pass1_seen:
        if pass1_confidence == "low":
            return "not_sure"
        return "missed"

    if pass2_answer in ("unclear", "skipped"):
        return "not_sure"

    if pass1_confidence == "low" or pass2_confidence == "low":
        return "not_sure"

    if pass2_answer == "yes":
        return "done"

    if pass2_answer == "no":
        return "wrong"

    return "not_sure"


def compute_overall_result(steps: List[CheckStepResult]) -> OverallResult:
    """Pass only if every critical step is Done; minor steps can be missed and reported (Section 5.2)."""
    critical_steps = [s for s in steps if s.critical]
    target_steps = critical_steps if critical_steps else steps

    if any(s.status in ("missed", "wrong") for s in target_steps):
        return "needs_work"
    if any(s.status == "not_sure" for s in target_steps):
        return "needs_review"
    return "pass"


def run_pass1(worker_video_path: Path, steps: List[GuideStep], duration_seconds: float) -> Pass1Output:
    client = get_genai_client()
    template = (PROMPTS_DIR / "check_pass1.txt").read_text(encoding="utf-8")
    steps_text = "\n\n".join(
        f"Step {s.number}: {s.title}\nWhat done looks like: {s.done_looks_like}"
        for s in steps
    )
    base_prompt = template.format(duration_seconds=duration_seconds, steps_text=steps_text)

    uploaded = upload_video_and_wait(client, worker_video_path)
    try:
        def _invoke(retry_error: str | None) -> str:
            prompt = base_prompt
            if retry_error:
                prompt += f"\n\nFix validation error:\n{retry_error}\nReturn JSON only."
            resp = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=[uploaded, prompt],
                config=types.GenerateContentConfig(
                    temperature=GEMINI_TEMPERATURE,
                    response_mime_type="application/json",
                    response_schema=Pass1Output,
                ),
            )
            return resp.text or ""

        return validate_with_single_retry(Pass1Output, _invoke)
    finally:
        if getattr(uploaded, "name", None):
            delete_remote_file_quietly(client, uploaded.name)


def run_pass2_single_frame(frame_path: Path, step_title: str, yes_no_check: str) -> Pass2Output:
    too_poor, poor_reason = is_frame_too_blurry_or_dark(frame_path)
    if too_poor:
        return Pass2Output(answer="unclear", confidence="low", reason=poor_reason)

    client = get_genai_client()
    template = (PROMPTS_DIR / "check_pass2.txt").read_text(encoding="utf-8")
    base_prompt = template.format(step_title=step_title, yes_no_check=yes_no_check)

    img = Image.open(frame_path)

    def _invoke(retry_error: str | None) -> str:
        prompt = base_prompt
        if retry_error:
            prompt += f"\n\nFix validation error:\n{retry_error}\nReturn JSON only."
        resp = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=[img, prompt],
            config=types.GenerateContentConfig(
                temperature=GEMINI_TEMPERATURE,
                response_mime_type="application/json",
                response_schema=Pass2Output,
            ),
        )
        return resp.text or ""

    return validate_with_single_retry(Pass2Output, _invoke)


def _evaluate_step(
    check_id: str,
    step: GuideStep,
    worker_video_path: Path,
    duration_seconds: float,
    pass1_item: Optional[Pass1StepItem],
) -> CheckStepResult:
    check_dir = get_check_dir(check_id)
    frames_dir = check_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    seen = pass1_item.seen if pass1_item else False
    ts = pass1_item.timestamp if pass1_item else 0.0
    p1_conf: ConfidenceLevel = pass1_item.confidence if pass1_item else "medium"
    evidence = pass1_item.evidence if pass1_item else "Step was not seen in the worker video."

    worker_frame_path: Optional[str] = None
    p2_answer: Pass2Answer = "skipped"
    p2_conf: ConfidenceLevel = "medium"
    p2_reason = ""

    if seen:
        frame_file = frames_dir / f"step_{step.number}.jpg"
        extract_frame(worker_video_path, ts, frame_file, duration_seconds)
        worker_frame_path = str(frame_file)
        p2 = run_pass2_single_frame(frame_file, step.title, step.yes_no_check)
        p2_answer = p2.answer
        p2_conf = p2.confidence
        p2_reason = p2.reason
    else:
        fallback_ts = min(step.frame_timestamp or 0.0, max(0.0, duration_seconds - 0.2))
        frame_file = frames_dir / f"step_{step.number}_missed.jpg"
        try:
            extract_frame(worker_video_path, fallback_ts, frame_file, duration_seconds)
            worker_frame_path = str(frame_file)
        except Exception:
            worker_frame_path = None
        p2_reason = "Pass 2 skipped because Pass 1 did not observe the step."

    status = combine_passes(seen, p1_conf, p2_answer, p2_conf)

    if status == "done":
        feedback = f"Step {step.number} completed correctly. {p2_reason}"
        detailed = ""
    elif status == "not_sure":
        feedback = "We are not sure about this step. Please check with your manager."
        detailed = f"Pass 1: {evidence} Pass 2: {p2_reason}"
    else:
        fb = generate_step_feedback(
            step_number=step.number,
            step_title=step.title,
            done_looks_like=step.done_looks_like,
            evidence=evidence,
            spoken_cue=step.spoken_cue,
            status=status,
            pass2_reason=p2_reason,
        )
        feedback = fb.short_feedback
        detailed = fb.detailed_feedback

    return CheckStepResult(
        step_number=step.number,
        step_title=step.title,
        critical=step.critical,
        done_looks_like=step.done_looks_like,
        yes_no_check=step.yes_no_check,
        expert_frame_path=step.frame_path,
        worker_frame_path=worker_frame_path,
        pass1_seen=seen,
        timestamp=ts,
        pass1_confidence=p1_conf,
        evidence=evidence,
        pass2_answer=p2_answer,
        pass2_confidence=p2_conf,
        pass2_reason=p2_reason,
        status=status,
        feedback=feedback,
        detailed_feedback=detailed,
    )


def run_worker_check(
    check_id: str,
    guide: Guide,
    worker_video_hash: str,
    worker_video_path: Path,
    duration_seconds: float,
) -> CheckResult:
    pass1 = run_pass1(worker_video_path, guide.steps, duration_seconds)
    by_step = {item.step_number: item for item in pass1.steps}

    step_results: List[CheckStepResult] = []
    for step in guide.steps:
        res = _evaluate_step(
            check_id=check_id,
            step=step,
            worker_video_path=worker_video_path,
            duration_seconds=duration_seconds,
            pass1_item=by_step.get(step.number),
        )
        step_results.append(res)

    result = CheckResult(
        id=check_id,
        guide_id=guide.id,
        guide_title=guide.title,
        worker_video_hash=worker_video_hash,
        worker_video_path=str(worker_video_path),
        duration_seconds=duration_seconds,
        in_right_order=pass1.in_right_order,
        order_note=pass1.order_note,
        overall_result=compute_overall_result(step_results),
        steps=step_results,
        created_at=datetime.now(timezone.utc).isoformat(),
    )
    save_check_result(result)
    return result


def retry_single_step(
    existing_check: CheckResult,
    guide: Guide,
    step_number: int,
    clip_path: Path,
    clip_duration: float,
) -> CheckResult:
    target_step = next((s for s in guide.steps if s.number == step_number), None)
    if target_step is None:
        raise ValueError(f"Step {step_number} not found.")

    pass1 = run_pass1(clip_path, [target_step], clip_duration)
    p1_item = next((p for p in pass1.steps if p.step_number == step_number), pass1.steps[0])

    updated_step = _evaluate_step(
        check_id=existing_check.id,
        step=target_step,
        worker_video_path=clip_path,
        duration_seconds=clip_duration,
        pass1_item=p1_item,
    )

    updated_steps = [
        updated_step if s.step_number == step_number else s
        for s in existing_check.steps
    ]

    updated_check = existing_check.model_copy(
        update={
            "steps": updated_steps,
            "overall_result": compute_overall_result(updated_steps),
        }
    )
    save_check_result(updated_check)
    return updated_check
