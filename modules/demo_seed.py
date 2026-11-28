import shutil
from pathlib import Path

from config.settings import BASE_DIR, DEMO_CHECK_ID, DEMO_GUIDE_ID
from modules.frame_extractor import create_slideshow_mp4
from modules.models import CheckResult, CheckStepResult, Guide, GuideStep
from modules.storage import (
    ensure_storage_dirs,
    get_check_dir,
    get_guide_dir,
    load_check_result,
    load_guide,
    save_check_result,
    save_guide,
)

ASSETS_IMAGES_DIR = BASE_DIR / "src" / "assets" / "images"

DEMO_ASSETS = {
    "step1": "demo_step1_purge_1795803483776.jpg",
    "step2": "demo_step2_unlock_portafilter_1795803484466.jpg",
    "step3": "demo_step3_brush_grouphead_1795803484472.jpg",
    "step4": "demo_step4_remove_filter_1795803484586.jpg",
    "step5": "demo_step5_wipe_wand_1795803486051.jpg",
    "worker_wrong4": "demo_worker_step4_wrong_1795803486805.jpg",
}


def ensure_demo_seeded() -> None:
    """Pre-generate the demo guide, frames, MP4 videos, and demo check result on disk."""
    ensure_storage_dirs()

    guide_dir = get_guide_dir(DEMO_GUIDE_ID)
    guide_frames = guide_dir / "frames"
    guide_frames.mkdir(parents=True, exist_ok=True)

    ordered_keys = ["step1", "step2", "step3", "step4", "step5"]
    expert_slide_paths = []
    for idx, key in enumerate(ordered_keys, start=1):
        src = ASSETS_IMAGES_DIR / DEMO_ASSETS[key]
        dst = guide_frames / f"step_{idx}.jpg"
        if src.exists() and not dst.exists():
            shutil.copy2(src, dst)
        if dst.exists():
            expert_slide_paths.append((dst, 5.0))

    expert_video = guide_dir / "video.mp4"
    if not expert_video.exists() and expert_slide_paths:
        create_slideshow_mp4(expert_slide_paths, expert_video)

    if load_guide(DEMO_GUIDE_ID) is None:
        guide = Guide(
            id=DEMO_GUIDE_ID,
            video_hash="demo-espresso-v2",
            title="Daily Espresso Machine Cleaning & Filter Prep",
            description=(
                "End-of-shift cleaning routine for a commercial espresso machine: "
                "steam purge, unlocking portafilter, brushing the group head, removing the filter basket "
                "before pouring cleaner, and wiping the steam wand."
            ),
            tools=[
                "Group head brush",
                "Blue microfiber towel",
                "Portafilter",
                "Espresso machine cleaner",
            ],
            video_path=str(expert_video),
            duration_seconds=25.0,
            reviewed_by_manager=True,
            sanity_warnings=[],
            created_at="2026-11-27T08:00:00+00:00",
            updated_at="2026-11-27T08:00:00+00:00",
            is_demo=True,
            steps=[
                GuideStep(
                    number=1,
                    title="Purge the steam wand",
                    description="Open the steam valve knob for 2 seconds over the drip tray to clear residual moisture.",
                    start_time=0.0,
                    end_time=5.0,
                    frame_timestamp=2.5,
                    tools=["Steam valve knob"],
                    spoken_cue='"First, open the steam knob for two seconds to purge the wand over the tray."',
                    done_looks_like="A burst of steam is venting cleanly downward toward the metal drip tray.",
                    yes_no_check="Is the steam wand positioned over the drip tray while purging steam?",
                    critical=False,
                    confidence="high",
                    frame_path=str(guide_frames / "step_1.jpg"),
                ),
                GuideStep(
                    number=2,
                    title="Unlock and remove the portafilter",
                    description="Grip the portafilter handle and turn left to detach it cleanly from the group head.",
                    start_time=5.0,
                    end_time=10.0,
                    frame_timestamp=7.5,
                    tools=["Portafilter"],
                    spoken_cue='"Twist left to unlock the portafilter and lower it straight down."',
                    done_looks_like="The stainless steel portafilter is detached below the group head.",
                    yes_no_check="Is the portafilter completely detached from the espresso group head?",
                    critical=False,
                    confidence="high",
                    frame_path=str(guide_frames / "step_2.jpg"),
                ),
                GuideStep(
                    number=3,
                    title="Brush the group head shower screen",
                    description="Use the angled nylon brush to scrub coffee oils and grounds from the shower screen.",
                    start_time=10.0,
                    end_time=15.0,
                    frame_timestamp=12.5,
                    tools=["Group head brush"],
                    spoken_cue='"Scrub around the gasket and shower screen with the angled brush."',
                    done_looks_like="The nylon brush bristles are pressed against the group head shower screen.",
                    yes_no_check="Is the barista brushing the group head shower screen with a cleaning brush?",
                    critical=True,
                    confidence="high",
                    frame_path=str(guide_frames / "step_3.jpg"),
                ),
                GuideStep(
                    number=4,
                    title="Remove the filter basket before pouring cleaner",
                    description="Pop the metal filter basket completely out of the portafilter before pouring cleaning powder.",
                    start_time=15.0,
                    end_time=20.0,
                    frame_timestamp=17.5,
                    tools=["Portafilter", "Espresso machine cleaner"],
                    spoken_cue='"Always take the filter out first before pouring cleaner."',
                    done_looks_like="The empty portafilter sits on the counter with the metal filter basket removed beside it.",
                    yes_no_check="Is the filter basket removed from the portafilter?",
                    critical=True,
                    confidence="high",
                    frame_path=str(guide_frames / "step_4.jpg"),
                ),
                GuideStep(
                    number=5,
                    title="Wipe the steam wand with a blue microfiber towel",
                    description="Wipe the full length of the steam wand down to the tip with a clean folded blue microfiber cloth.",
                    start_time=20.0,
                    end_time=25.0,
                    frame_timestamp=22.5,
                    tools=["Blue microfiber towel"],
                    spoken_cue='"Finish by wiping the steam wand clean with the blue microfiber towel."',
                    done_looks_like="The barista is wiping the stainless steam wand with a folded blue microfiber cloth.",
                    yes_no_check="Is the steam wand being wiped with a blue microfiber cloth?",
                    critical=False,
                    confidence="high",
                    frame_path=str(guide_frames / "step_5.jpg"),
                ),
            ],
        )
        save_guide(guide)

    check_dir = get_check_dir(DEMO_CHECK_ID)
    check_frames = check_dir / "frames"
    check_frames.mkdir(parents=True, exist_ok=True)

    worker_keys = ["step1", "step2", "step3", "worker_wrong4", "step5"]
    worker_slides = []
    for idx, key in enumerate(worker_keys, start=1):
        src = ASSETS_IMAGES_DIR / DEMO_ASSETS[key]
        dst = check_frames / f"step_{idx}.jpg"
        if src.exists() and not dst.exists():
            shutil.copy2(src, dst)
        if dst.exists():
            worker_slides.append((dst, 5.0))

    worker_video = check_dir / "video.mp4"
    if not worker_video.exists() and worker_slides:
        create_slideshow_mp4(worker_slides, worker_video)

    if load_check_result(DEMO_CHECK_ID) is None:
        check_res = CheckResult(
            id=DEMO_CHECK_ID,
            guide_id=DEMO_GUIDE_ID,
            guide_title="Daily Espresso Machine Cleaning & Filter Prep",
            worker_video_hash="demo-worker-skip4",
            worker_video_path=str(worker_video),
            duration_seconds=25.0,
            in_right_order=True,
            order_note="",
            overall_result="needs_work",
            created_at="2026-11-27T08:15:00+00:00",
            is_demo=True,
            label="Demo Check Run (Step 4 Filter Still In)",
            steps=[
                CheckStepResult(
                    step_number=1,
                    step_title="Purge the steam wand",
                    critical=False,
                    done_looks_like="A burst of steam is venting cleanly downward toward the metal drip tray.",
                    yes_no_check="Is the steam wand positioned over the drip tray while purging steam?",
                    expert_frame_path=str(guide_frames / "step_1.jpg"),
                    worker_frame_path=str(check_frames / "step_1.jpg"),
                    pass1_seen=True,
                    timestamp=2.5,
                    pass1_confidence="high",
                    evidence="Worker turns the steam knob and purges steam over the drip tray.",
                    pass2_answer="yes",
                    pass2_confidence="high",
                    pass2_reason="Steam is venting directly over the metal drip tray.",
                    status="done",
                    feedback="Step 1 completed correctly.",
                ),
                CheckStepResult(
                    step_number=2,
                    step_title="Unlock and remove the portafilter",
                    critical=False,
                    done_looks_like="The stainless steel portafilter is detached below the group head.",
                    yes_no_check="Is the portafilter completely detached from the espresso group head?",
                    expert_frame_path=str(guide_frames / "step_2.jpg"),
                    worker_frame_path=str(check_frames / "step_2.jpg"),
                    pass1_seen=True,
                    timestamp=7.5,
                    pass1_confidence="high",
                    evidence="Worker unlocks the portafilter and lowers it clear of the group head.",
                    pass2_answer="yes",
                    pass2_confidence="high",
                    pass2_reason="The portafilter is detached below the espresso group head.",
                    status="done",
                    feedback="Step 2 completed correctly.",
                ),
                CheckStepResult(
                    step_number=3,
                    step_title="Brush the group head shower screen",
                    critical=True,
                    done_looks_like="The nylon brush bristles are pressed against the group head shower screen.",
                    yes_no_check="Is the barista brushing the group head shower screen with a cleaning brush?",
                    expert_frame_path=str(guide_frames / "step_3.jpg"),
                    worker_frame_path=str(check_frames / "step_3.jpg"),
                    pass1_seen=True,
                    timestamp=12.5,
                    pass1_confidence="high",
                    evidence="Worker scrubs the shower screen using the angled group head brush.",
                    pass2_answer="yes",
                    pass2_confidence="high",
                    pass2_reason="The angled cleaning brush is pressed against the group head screen.",
                    status="done",
                    feedback="Step 3 completed correctly.",
                ),
                CheckStepResult(
                    step_number=4,
                    step_title="Remove the filter basket before pouring cleaner",
                    critical=True,
                    done_looks_like="The empty portafilter sits on the counter with the metal filter basket removed beside it.",
                    yes_no_check="Is the filter basket removed from the portafilter?",
                    expert_frame_path=str(guide_frames / "step_4.jpg"),
                    worker_frame_path=str(check_frames / "step_4.jpg"),
                    pass1_seen=True,
                    timestamp=17.5,
                    pass1_confidence="high",
                    evidence="Worker pours cleaner into the portafilter while the metal filter basket is still inside.",
                    pass2_answer="no",
                    pass2_confidence="high",
                    pass2_reason="The metal filter basket is still seated inside the portafilter.",
                    status="wrong",
                    feedback="Step 4 was missed. The filter was still in when you poured the cleaner. Take it out first, then pour.",
                    detailed_feedback=(
                        "Pouring espresso cleaner directly into the regular coffee basket can leave detergent residue "
                        "inside the fine mesh holes. Pop the metal filter basket out first, set it aside, and only pour "
                        "cleaner into the blind backflush basket."
                    ),
                ),
                CheckStepResult(
                    step_number=5,
                    step_title="Wipe the steam wand with a blue microfiber towel",
                    critical=False,
                    done_looks_like="The barista is wiping the stainless steam wand with a folded blue microfiber cloth.",
                    yes_no_check="Is the steam wand being wiped with a blue microfiber cloth?",
                    expert_frame_path=str(guide_frames / "step_5.jpg"),
                    worker_frame_path=str(check_frames / "step_5.jpg"),
                    pass1_seen=True,
                    timestamp=22.5,
                    pass1_confidence="medium",
                    evidence="Worker wipes the steam wand cleanly with the blue microfiber towel.",
                    pass2_answer="yes",
                    pass2_confidence="high",
                    pass2_reason="The steam wand is being wiped with a folded blue microfiber cloth.",
                    status="done",
                    feedback="Step 5 completed correctly.",
                ),
            ],
        )
        save_check_result(check_res)
