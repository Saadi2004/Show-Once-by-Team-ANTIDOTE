from typing import List
from modules.models import GuideStep


def validate_guide_sanity(steps: List[GuideStep], video_duration: float) -> List[str]:
    """Run deterministic Python sanity checks on generated or edited steps."""
    warnings: List[str] = []

    for i, step in enumerate(steps):
        if (
            not step.title.strip()
            or not step.description.strip()
            or not step.done_looks_like.strip()
            or not step.yes_no_check.strip()
        ):
            warnings.append(f"Step {step.number} has an empty required text or visual check field.")

        if (
            step.start_time < 0
            or step.end_time > video_duration + 0.5
            or step.frame_timestamp > video_duration + 0.5
        ):
            warnings.append(
                f"Step {step.number} timestamps ({step.start_time:.1f}s–{step.end_time:.1f}s) "
                f"exceed video length ({video_duration:.1f}s)."
            )

        if step.end_time < step.start_time:
            warnings.append(f"Step {step.number} ends before its start time.")

        if step.frame_timestamp < step.start_time - 0.5 or step.frame_timestamp > step.end_time + 0.5:
            warnings.append(
                f"Step {step.number} photo timestamp ({step.frame_timestamp:.1f}s) sits outside the step window."
            )

        if i > 0:
            prev = steps[i - 1]
            if step.start_time < prev.start_time:
                warnings.append(
                    f"Step {step.number} starts before Step {prev.number}. Verify step order."
                )
            elif step.start_time < prev.end_time - 1.5:
                warnings.append(
                    f"Step {step.number} overlaps substantially with Step {prev.number}."
                )

        if step.confidence == "low":
            note = step.uncertainty_note.strip() or f"AI flagged low confidence on Step {step.number}."
            warnings.append(note)

    return warnings
