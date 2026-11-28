import json
from pathlib import Path
from typing import List, Optional

from config.settings import CHECKS_DIR, FRAMES_DIR, GENERATED_DIR, GUIDES_DIR, TMP_DIR
from modules.models import CheckResult, Guide


def ensure_storage_dirs() -> None:
    for d in (GENERATED_DIR, GUIDES_DIR, CHECKS_DIR, FRAMES_DIR, TMP_DIR):
        d.mkdir(parents=True, exist_ok=True)


def get_guide_dir(guide_id: str) -> Path:
    ensure_storage_dirs()
    target = (GUIDES_DIR / guide_id).resolve()
    if GUIDES_DIR.resolve() not in target.parents:
        raise ValueError("Invalid guide ID.")
    target.mkdir(parents=True, exist_ok=True)
    return target


def get_check_dir(check_id: str) -> Path:
    ensure_storage_dirs()
    target = (CHECKS_DIR / check_id).resolve()
    if CHECKS_DIR.resolve() not in target.parents:
        raise ValueError("Invalid check ID.")
    target.mkdir(parents=True, exist_ok=True)
    return target


def save_guide(guide: Guide) -> None:
    guide_dir = get_guide_dir(guide.id)
    (guide_dir / "guide.json").write_text(guide.model_dump_json(indent=2), encoding="utf-8")


def load_guide(guide_id: str) -> Optional[Guide]:
    try:
        guide_file = (GUIDES_DIR / guide_id / "guide.json").resolve()
        if GUIDES_DIR.resolve() not in guide_file.parents or not guide_file.exists():
            return None
        return Guide.model_validate_json(guide_file.read_text(encoding="utf-8"))
    except Exception:
        return None


def list_guides() -> List[Guide]:
    ensure_storage_dirs()
    guides: List[Guide] = []
    for sub in GUIDES_DIR.iterdir():
        if sub.is_dir():
            g = load_guide(sub.name)
            if g is not None:
                guides.append(g)
    guides.sort(key=lambda g: (not g.is_demo, g.created_at), reverse=False)
    # Put demo first, then newest custom guides
    demos = [g for g in guides if g.is_demo]
    custom = sorted([g for g in guides if not g.is_demo], key=lambda g: g.created_at, reverse=True)
    return demos + custom


def save_check_result(result: CheckResult) -> None:
    check_dir = get_check_dir(result.id)
    (check_dir / "result.json").write_text(result.model_dump_json(indent=2), encoding="utf-8")


def load_check_result(check_id: str) -> Optional[CheckResult]:
    try:
        res_file = (CHECKS_DIR / check_id / "result.json").resolve()
        if CHECKS_DIR.resolve() not in res_file.parents or not res_file.exists():
            return None
        return CheckResult.model_validate_json(res_file.read_text(encoding="utf-8"))
    except Exception:
        return None


def list_checks_for_guide(guide_id: str) -> List[CheckResult]:
    ensure_storage_dirs()
    results: List[CheckResult] = []
    for sub in CHECKS_DIR.iterdir():
        if sub.is_dir():
            c = load_check_result(sub.name)
            if c is not None and c.guide_id == guide_id:
                results.append(c)
    results.sort(key=lambda c: c.created_at, reverse=True)
    return results


def load_learning_progress() -> dict[str, list[int]]:
    ensure_storage_dirs()
    progress_file = GENERATED_DIR / "learning_progress.json"
    if not progress_file.exists():
        return {}
    try:
        raw = json.loads(progress_file.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return {}
        cleaned: dict[str, list[int]] = {}
        for guide_id, step_nums in raw.items():
            if isinstance(guide_id, str) and isinstance(step_nums, list):
                cleaned[guide_id] = sorted({int(n) for n in step_nums if isinstance(n, (int, float))})
        return cleaned
    except Exception:
        return {}


def save_learning_progress(progress: dict[str, list[int]]) -> None:
    ensure_storage_dirs()
    progress_file = GENERATED_DIR / "learning_progress.json"
    serializable = {
        str(gid): sorted({int(n) for n in nums})
        for gid, nums in progress.items()
    }
    progress_file.write_text(json.dumps(serializable, indent=2), encoding="utf-8")
