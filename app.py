import base64
from pathlib import Path
from datetime import datetime, timezone
import streamlit as st

from config.settings import (
    DEMO_CHECK_ID,
    DEMO_GUIDE_ID,
    MAX_VIDEO_MB,
    MAX_VIDEO_SECONDS,
    TMP_DIR,
)
from modules.checker import compute_overall_result, retry_single_step, run_worker_check
from modules.demo_seed import ensure_demo_seeded
from modules.frame_extractor import extract_frame
from modules.guide_generator import generate_guide_from_video, is_gemini_configured
from modules.guide_validator import validate_guide_sanity
from modules.models import Guide, GuideStep
from modules.pdf_generator import generate_guide_pdf
from modules.storage import (
    ensure_storage_dirs,
    get_check_dir,
    get_guide_dir,
    list_checks_for_guide,
    list_guides,
    load_check_result,
    load_guide,
    load_learning_progress,
    save_check_result,
    save_guide,
    save_learning_progress,
)
from modules.video_processor import (
    compress_video,
    compute_file_hash,
    probe_video,
    validate_upload_metadata,
)

st.set_page_config(
    page_title="Show Once — Show Once. Learn Forever.",
    page_icon="▶",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Subtle clean styling: one accent color (#0F766E), plenty of white space, no clutter
st.markdown(
    """
    <style>
    .stApp {
        background-color: #F8FAFC;
        color: #0F172A;
    }
    .stButton > button[kind="primary"] {
        background-color: #0F766E;
        border-color: #0F766E;
    }
    .stButton > button[kind="primary"]:hover {
        background-color: #0D655E;
        border-color: #0D655E;
    }
    </style>
    """,
    unsafe_allow_html=True,
)


def fmt_time(sec: float) -> str:
    s = max(0, int(sec))
    return f"{s // 60}:{s % 60:02d}"


MAX_INLINE_VIDEO_BYTES = 8 * 1024 * 1024


@st.cache_data(max_entries=16, show_spinner=False)
def _encode_video_data_uri(video_path: str, mtime_ns: int, size_bytes: int) -> str:
    encoded = base64.b64encode(Path(video_path).read_bytes()).decode("ascii")
    return f"data:video/mp4;base64,{encoded}"


def render_video_file(video_path: str, start_time: int = 0) -> None:
    p = Path(video_path)
    if not p.exists():
        st.info("Video file not found on disk.")
        return
    stat = p.stat()
    if p.suffix.lower() == ".mp4" and 0 < stat.st_size <= MAX_INLINE_VIDEO_BYTES:
        data_uri = _encode_video_data_uri(str(p), stat.st_mtime_ns, stat.st_size)
        st.video(data_uri, start_time=int(start_time))
    else:
        st.video(str(p), start_time=int(start_time))


@st.cache_data(max_entries=16, show_spinner=False)
def _build_guide_pdf_bytes(guide_json: str) -> bytes:
    return generate_guide_pdf(Guide.model_validate_json(guide_json))


def init_state() -> None:
    ensure_storage_dirs()
    ensure_demo_seeded()

    if "page" not in st.session_state:
        st.session_state.page = "Home"
    if "active_guide_id" not in st.session_state:
        st.session_state.active_guide_id = DEMO_GUIDE_ID
    if "guide_video_start" not in st.session_state:
        st.session_state.guide_video_start = 0
    if "learning_step_idx" not in st.session_state:
        st.session_state.learning_step_idx = 0
    if "learning_checked" not in st.session_state:
        st.session_state.learning_checked = load_learning_progress()
    if "active_check_id" not in st.session_state:
        st.session_state.active_check_id = DEMO_CHECK_ID
    if "worker_video_start" not in st.session_state:
        st.session_state.worker_video_start = 0
    if "editing_step_num" not in st.session_state:
        st.session_state.editing_step_num = None
    if "explain_more_steps" not in st.session_state:
        st.session_state.explain_more_steps = {}
    if "retry_open_step" not in st.session_state:
        st.session_state.retry_open_step = None


def open_guide(guide_id: str, page: str = "Guide") -> None:
    st.session_state.active_guide_id = guide_id
    st.session_state.guide_video_start = 0
    st.session_state.learning_step_idx = 0
    st.session_state.editing_step_num = None
    checks = list_checks_for_guide(guide_id)
    st.session_state.active_check_id = checks[0].id if checks else None
    st.session_state.page = page


def render_sidebar() -> None:
    with st.sidebar:
        st.title("Show Once")
        st.caption("Show Once. Learn Forever.")
        st.divider()

        pages = ["Home", "Guide", "Learning Mode", "Check Mode", "About Project"]
        selected = st.radio(
            "Navigation",
            pages,
            index=pages.index(st.session_state.page),
            label_visibility="collapsed",
        )
        if selected != st.session_state.page:
            st.session_state.page = selected
            st.rerun()

        st.divider()
        guides = list_guides()
        if guides:
            guide_map = {g.id: g.title for g in guides}
            ids = list(guide_map.keys())
            current_idx = (
                ids.index(st.session_state.active_guide_id)
                if st.session_state.active_guide_id in ids
                else 0
            )
            chosen_id = st.selectbox(
                "Active Guide",
                ids,
                index=current_idx,
                format_func=lambda gid: guide_map.get(gid, gid),
            )
            if chosen_id != st.session_state.active_guide_id:
                open_guide(chosen_id, st.session_state.page)
                st.rerun()

        if st.button("Open Demo Guide", use_container_width=True):
            open_guide(DEMO_GUIDE_ID, "Guide")
            st.rerun()


def render_home_progress_summary() -> None:
    guides = list_guides()
    if not guides:
        return

    checked_map = st.session_state.learning_checked
    guide_stats = []
    total_steps = 0
    total_completed = 0
    guides_mastered = 0

    for g in guides:
        valid_nums = {s.number for s in g.steps}
        done_n = len(set(checked_map.get(g.id, [])) & valid_nums)
        step_n = len(g.steps)
        total_steps += step_n
        total_completed += done_n
        if step_n > 0 and done_n == step_n:
            guides_mastered += 1
        guide_stats.append((g, done_n, step_n))

    overall_ratio = (total_completed / total_steps) if total_steps > 0 else 0.0
    overall_pct = int(round(overall_ratio * 100))

    with st.container(border=True):
        st.subheader("Your Training Progress")
        m1, m2, m3 = st.columns(3)
        with m1:
            st.metric(
                "Total Completed Steps",
                f"{total_completed} / {total_steps}",
                delta=f"{overall_pct}% overall" if total_steps else None,
            )
        with m2:
            st.metric("Guides Mastered", f"{guides_mastered} / {len(guides)}")
        with m3:
            st.metric("Active Guides", str(len(guides)))

        if total_completed == 0:
            bar_text = "0% completed — open Learning Mode on any guide to start tracking steps."
        elif total_completed < total_steps:
            remaining = total_steps - total_completed
            bar_text = f"{overall_pct}% completed — {remaining} step(s) left to finish all guides."
        else:
            bar_text = "100% completed — every step across all guides has been practiced!"

        st.progress(overall_ratio, text=bar_text)

        if guide_stats:
            cols = st.columns(min(len(guide_stats), 3), gap="medium")
            for idx, (g, done_n, step_n) in enumerate(guide_stats[:3]):
                ratio = (done_n / step_n) if step_n > 0 else 0.0
                with cols[idx]:
                    st.caption(f"**{g.title}**")
                    st.progress(ratio, text=f"{done_n}/{step_n} steps")
                    if st.button("Practice", key=f"home_practice_{g.id}", use_container_width=True):
                        open_guide(g.id, "Learning Mode")
                        st.rerun()


def render_home() -> None:
    st.header("Show Once")
    st.write(
        "Turn a video of someone doing a task into a step-by-step guide, "
        "then check if a new worker did the same task right."
    )
    if st.button("About Project, Workflow & Tasks Done"):
        st.session_state.page = "About Project"
        st.rerun()

    render_home_progress_summary()

    col_left, col_right = st.columns([3, 2], gap="large")

    with col_left:
        st.subheader("Upload expert video")
        st.caption(
            f"MP4 or MOV · Up to {MAX_VIDEO_SECONDS} seconds · Up to {MAX_VIDEO_MB} MB · Keep voice audio on"
        )

        if not is_gemini_configured():
            st.info(
                "GEMINI_API_KEY is not configured. You can explore the pre-generated Demo Guide and Demo Check immediately without a live AI call."
            )

        uploaded = st.file_uploader(
            "Choose an expert video",
            type=["mp4", "mov"],
            key="expert_uploader",
        )

        if uploaded is not None:
            raw_bytes = uploaded.getvalue()
            try:
                validate_upload_metadata(uploaded.name, len(raw_bytes))
                if uploaded.name.lower().endswith(".mp4") and 0 < len(raw_bytes) <= MAX_INLINE_VIDEO_BYTES:
                    b64 = base64.b64encode(raw_bytes).decode("ascii")
                    st.video(f"data:video/mp4;base64,{b64}")
                else:
                    st.video(raw_bytes)

                if st.button("Create Step-by-Step Guide", type="primary"):
                    TMP_DIR.mkdir(parents=True, exist_ok=True)
                    tmp_path = TMP_DIR / f"upload_{uploaded.name}"
                    tmp_path.write_bytes(raw_bytes)
                    try:
                        with st.spinner(
                            "Checking video, compressing to 720p, and building guide with Gemini..."
                        ):
                            probe = probe_video(tmp_path)
                            video_hash = compute_file_hash(tmp_path)
                            guide_id = f"guide-{video_hash}"

                            existing = load_guide(guide_id)
                            if existing is not None:
                                st.success("Loaded cached guide from disk without calling AI.")
                                open_guide(existing.id, "Guide")
                                st.rerun()

                            guide_dir = get_guide_dir(guide_id)
                            frames_dir = guide_dir / "frames"
                            frames_dir.mkdir(parents=True, exist_ok=True)
                            compressed_path = guide_dir / "video.mp4"
                            compress_video(tmp_path, compressed_path)
                            c_probe = probe_video(compressed_path)

                            raw_guide = generate_guide_from_video(
                                compressed_path, c_probe["duration"]
                            )

                            steps = []
                            for idx, s in enumerate(raw_guide.steps, start=1):
                                frame_file = frames_dir / f"step_{idx}.jpg"
                                clamped_ts = max(
                                    0.0,
                                    min(s.frame_timestamp, max(0.0, c_probe["duration"] - 0.1)),
                                )
                                extract_frame(
                                    compressed_path,
                                    clamped_ts,
                                    frame_file,
                                    c_probe["duration"],
                                )
                                steps.append(
                                    GuideStep(
                                        number=idx,
                                        title=s.title,
                                        description=s.description,
                                        start_time=max(0.0, min(s.start_time, c_probe["duration"])),
                                        end_time=max(0.0, min(s.end_time, c_probe["duration"])),
                                        frame_timestamp=clamped_ts,
                                        tools=s.tools,
                                        spoken_cue=s.spoken_cue,
                                        done_looks_like=s.done_looks_like,
                                        yes_no_check=s.yes_no_check,
                                        critical=s.critical,
                                        confidence=s.confidence,
                                        uncertainty_note=s.uncertainty_note,
                                        frame_path=str(frame_file),
                                    )
                                )

                            warnings = validate_guide_sanity(steps, c_probe["duration"])
                            now = datetime.now(timezone.utc).isoformat()
                            new_guide = Guide(
                                id=guide_id,
                                video_hash=video_hash,
                                title=raw_guide.title,
                                description=raw_guide.description,
                                tools=raw_guide.tools,
                                steps=steps,
                                video_path=str(compressed_path),
                                duration_seconds=c_probe["duration"],
                                reviewed_by_manager=False,
                                sanity_warnings=warnings,
                                created_at=now,
                                updated_at=now,
                            )
                            save_guide(new_guide)
                            open_guide(new_guide.id, "Guide")
                            st.rerun()
                    finally:
                        if tmp_path.exists():
                            tmp_path.unlink()
            except Exception as exc:
                st.error(str(exc))

    with col_right:
        st.subheader("Demo & Saved Guides")
        demo = load_guide(DEMO_GUIDE_ID)
        if demo is not None:
            with st.container(border=True):
                if demo.steps and demo.steps[0].frame_path and Path(demo.steps[0].frame_path).exists():
                    st.image(demo.steps[0].frame_path, use_container_width=True)
                st.markdown(f"**{demo.title}**")
                st.write(demo.description)
                st.caption(
                    f"{len(demo.steps)} steps · "
                    f"{sum(1 for s in demo.steps if s.critical)} critical · "
                    f"{fmt_time(demo.duration_seconds)} · Pre-generated demo"
                )
                b1, b2 = st.columns(2)
                with b1:
                    if st.button("Open Demo Guide", type="primary", use_container_width=True):
                        open_guide(DEMO_GUIDE_ID, "Guide")
                        st.rerun()
                with b2:
                    if st.button("Open Demo Check", use_container_width=True):
                        open_guide(DEMO_GUIDE_ID, "Check Mode")
                        st.rerun()

        custom_guides = [g for g in list_guides() if not g.is_demo]
        if custom_guides:
            st.markdown("**Saved on disk**")
            for g in custom_guides:
                with st.container(border=True):
                    st.markdown(f"**{g.title}**")
                    st.caption(
                        f"{len(g.steps)} steps · {fmt_time(g.duration_seconds)} · "
                        f"{'Approved' if g.reviewed_by_manager else 'Draft'}"
                    )
                    if st.button(f"Open {g.title}", key=f"open_{g.id}"):
                        open_guide(g.id, "Guide")
                        st.rerun()


def render_guide_page() -> None:
    guide = load_guide(st.session_state.active_guide_id)
    if guide is None:
        st.warning("No guide selected. Returning to Home.")
        st.session_state.page = "Home"
        st.rerun()
        return

    top_left, top_right = st.columns([3, 2], gap="medium")
    with top_left:
        st.header(guide.title)
        st.write(guide.description)
        status_label = "Manager Approved" if guide.reviewed_by_manager else "AI Draft — Human Review Required"
        st.caption(
            f"{len(guide.steps)} steps · {sum(1 for s in guide.steps if s.critical)} critical · "
            f"{fmt_time(guide.duration_seconds)} · Tools: {', '.join(guide.tools) or 'None'} · {status_label}"
        )

    with top_right:
        a1, a2, a3 = st.columns(3)
        with a1:
            btn_label = "Reviewed" if guide.reviewed_by_manager else "Approve Guide"
            if st.button(btn_label, type="primary", use_container_width=True):
                updated = guide.model_copy(
                    update={
                        "reviewed_by_manager": not guide.reviewed_by_manager,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
                save_guide(updated)
                st.rerun()
        with a2:
            if st.button("Learning Mode", use_container_width=True):
                st.session_state.page = "Learning Mode"
                st.rerun()
        with a3:
            if st.button("Check Mode", use_container_width=True):
                st.session_state.page = "Check Mode"
                st.rerun()

        pdf_bytes = _build_guide_pdf_bytes(guide.model_dump_json())
        st.download_button(
            "Export Printable PDF",
            data=pdf_bytes,
            file_name=f"{guide.id}-training-guide.pdf",
            mime="application/pdf",
            help="Export the current step-by-step training guide as a printable PDF for offline reference.",
            use_container_width=True,
        )

    if guide.sanity_warnings:
        with st.container(border=True):
            st.warning("Sanity checks flagged items for manager review:")
            for w in guide.sanity_warnings:
                st.write(f"- {w}")

    vid_col, steps_col = st.columns([5, 7], gap="large")

    with vid_col:
        st.subheader("Expert Video")
        if Path(guide.video_path).exists():
            render_video_file(guide.video_path, start_time=int(st.session_state.guide_video_start))
            st.caption(f"Playing from {fmt_time(st.session_state.guide_video_start)}")
        else:
            st.info("Video file not found on disk.")

    with steps_col:
        st.subheader("Steps & Review Controls")
        for idx, step in enumerate(guide.steps):
            with st.container(border=True):
                h_left, h_right = st.columns([4, 2])
                with h_left:
                    crit_text = " · CRITICAL" if step.critical else ""
                    st.caption(
                        f"Step {step.number} · {fmt_time(step.start_time)}–{fmt_time(step.end_time)}{crit_text}"
                    )
                    st.markdown(f"### {step.number}. {step.title}")
                with h_right:
                    c1, c2 = st.columns(2)
                    with c1:
                        if st.button(f"▶ {fmt_time(step.start_time)}", key=f"play_{step.number}"):
                            st.session_state.guide_video_start = int(step.start_time)
                            st.rerun()
                    with c2:
                        if st.button("Edit", key=f"edit_btn_{step.number}"):
                            st.session_state.editing_step_num = (
                                None if st.session_state.editing_step_num == step.number else step.number
                            )
                            st.rerun()

                if st.session_state.editing_step_num == step.number:
                    with st.form(key=f"edit_form_{step.number}"):
                        new_title = st.text_input("Step title", value=step.title)
                        new_desc = st.text_area("Description", value=step.description)
                        new_done = st.text_input("What done looks like", value=step.done_looks_like)
                        new_yn = st.text_input("Yes/No check question", value=step.yes_no_check)
                        new_crit = st.checkbox("Critical step", value=step.critical)
                        s_col, d_col = st.columns(2)
                        with s_col:
                            submitted = st.form_submit_button("Save Step", type="primary")
                        with d_col:
                            deleted = st.form_submit_button("Delete Step")

                        if submitted:
                            edited_step = step.model_copy(
                                update={
                                    "title": new_title.strip() or step.title,
                                    "description": new_desc.strip() or step.description,
                                    "done_looks_like": new_done.strip() or step.done_looks_like,
                                    "yes_no_check": new_yn.strip() or step.yes_no_check,
                                    "critical": new_crit,
                                }
                            )
                            new_steps = [
                                edited_step if s.number == step.number else s
                                for s in guide.steps
                            ]
                            warnings = validate_guide_sanity(new_steps, guide.duration_seconds)
                            save_guide(
                                guide.model_copy(
                                    update={
                                        "steps": new_steps,
                                        "sanity_warnings": warnings,
                                        "updated_at": datetime.now(timezone.utc).isoformat(),
                                    }
                                )
                            )
                            st.session_state.editing_step_num = None
                            st.rerun()

                        if deleted:
                            if len(guide.steps) <= 1:
                                st.error("A guide must keep at least 1 step.")
                            else:
                                filtered = [s for s in guide.steps if s.number != step.number]
                                renumbered = [
                                    s.model_copy(update={"number": i})
                                    for i, s in enumerate(filtered, start=1)
                                ]
                                warnings = validate_guide_sanity(renumbered, guide.duration_seconds)
                                save_guide(
                                    guide.model_copy(
                                        update={
                                            "steps": renumbered,
                                            "sanity_warnings": warnings,
                                            "updated_at": datetime.now(timezone.utc).isoformat(),
                                        }
                                    )
                                )
                                st.session_state.editing_step_num = None
                                st.rerun()
                else:
                    img_col, text_col = st.columns([2, 3], gap="medium")
                    with img_col:
                        if step.frame_path and Path(step.frame_path).exists():
                            st.image(step.frame_path, use_container_width=True)
                        else:
                            st.info("No step photo")
                    with text_col:
                        st.write(step.description)
                        if step.spoken_cue:
                            st.caption(f"Expert said: {step.spoken_cue}")
                        st.markdown(f"**What done looks like:** {step.done_looks_like}")
                        st.markdown(f"**Yes/No check:** {step.yes_no_check}")
                        if step.tools:
                            st.caption(f"Tools: {', '.join(step.tools)}")
                        if step.critical:
                            st.error("Critical step — skipping or doing this wrong ruins the task.")
                        if step.confidence == "low" or step.uncertainty_note:
                            st.warning(
                                step.uncertainty_note or "AI is unsure about this step. Please check."
                            )


def render_learning_mode() -> None:
    guide = load_guide(st.session_state.active_guide_id)
    if guide is None or not guide.steps:
        st.warning("No guide loaded.")
        return

    st.header(f"Learning Mode — {guide.title}")

    checked_set = set(st.session_state.learning_checked.get(guide.id, []))
    total = len(guide.steps)
    done_count = len([s for s in guide.steps if s.number in checked_set])
    progress = done_count / total if total else 0.0

    st.progress(progress, text=f"{done_count} of {total} steps completed ({int(progress * 100)}%)")

    idx = min(st.session_state.learning_step_idx, total - 1)
    step = guide.steps[idx]

    with st.container(border=True):
        st.caption(f"Step {step.number} of {total}")
        st.subheader(f"{step.number}. {step.title}")
        if step.critical:
            st.error("Critical step — pay special attention here.")

        p_col, d_col = st.columns([1, 1], gap="large")
        with p_col:
            if step.frame_path and Path(step.frame_path).exists():
                st.image(step.frame_path, use_container_width=True)
            if Path(guide.video_path).exists():
                with st.expander(f"Watch video clip ({fmt_time(step.start_time)}–{fmt_time(step.end_time)})"):
                    render_video_file(guide.video_path, start_time=int(step.start_time))

        with d_col:
            st.write(step.description)
            if step.spoken_cue:
                st.info(f"Expert cue: {step.spoken_cue}")
            st.markdown(f"**What done looks like:** {step.done_looks_like}")
            if step.tools:
                st.markdown(f"**Tools needed:** {', '.join(step.tools)}")

            is_checked = st.checkbox(
                "Mark this step complete",
                value=(step.number in checked_set),
                key=f"learn_chk_{guide.id}_{step.number}",
            )
            if is_checked and step.number not in checked_set:
                checked_set.add(step.number)
                st.session_state.learning_checked[guide.id] = sorted(checked_set)
                save_learning_progress(st.session_state.learning_checked)
                st.rerun()
            elif not is_checked and step.number in checked_set:
                checked_set.remove(step.number)
                st.session_state.learning_checked[guide.id] = sorted(checked_set)
                save_learning_progress(st.session_state.learning_checked)
                st.rerun()

    nav1, nav2, nav3 = st.columns([1, 2, 1])
    with nav1:
        if st.button("Previous", disabled=(idx == 0), use_container_width=True):
            st.session_state.learning_step_idx = max(0, idx - 1)
            st.rerun()
    with nav3:
        if st.button("Next", type="primary", disabled=(idx >= total - 1), use_container_width=True):
            st.session_state.learning_step_idx = min(total - 1, idx + 1)
            st.rerun()

    if done_count == total:
        st.success("All steps practiced! Ready to test yourself in Check Mode.")
        if st.button("Go to Check Mode", type="primary"):
            st.session_state.page = "Check Mode"
            st.rerun()


def render_check_mode() -> None:
    guide = load_guide(st.session_state.active_guide_id)
    if guide is None:
        st.warning("No guide selected.")
        return

    st.header(f"Check Mode — {guide.title}")
    st.write(
        "Upload a new worker's video. Pass 1 scans the video for each step, "
        "and Pass 2 checks one yes/no question on each extracted frame."
    )

    up_col, saved_col = st.columns([3, 2], gap="large")

    with up_col:
        worker_file = st.file_uploader(
            f"Upload worker video (MP4/MOV, up to {MAX_VIDEO_SECONDS}s, {MAX_VIDEO_MB} MB)",
            type=["mp4", "mov"],
            key="worker_uploader",
        )
        if worker_file is not None:
            raw_bytes = worker_file.getvalue()
            try:
                validate_upload_metadata(worker_file.name, len(raw_bytes))
                if st.button("Run Two-Pass Check", type="primary"):
                    TMP_DIR.mkdir(parents=True, exist_ok=True)
                    tmp_path = TMP_DIR / f"worker_{worker_file.name}"
                    tmp_path.write_bytes(raw_bytes)
                    try:
                        with st.spinner(
                            "Running Pass 1 (video), extracting frames with FFmpeg, and running Pass 2 (yes/no per frame)..."
                        ):
                            probe = probe_video(tmp_path)
                            w_hash = compute_file_hash(tmp_path)
                            check_id = f"{guide.id}_{w_hash}"

                            existing = load_check_result(check_id)
                            if existing is not None and existing.created_at >= guide.updated_at:
                                st.session_state.active_check_id = existing.id
                                st.success("Loaded cached check result from disk.")
                                st.rerun()

                            check_dir = get_check_dir(check_id)
                            compressed_worker = check_dir / "video.mp4"
                            compress_video(tmp_path, compressed_worker)
                            c_probe = probe_video(compressed_worker)

                            res = run_worker_check(
                                check_id=check_id,
                                guide=guide,
                                worker_video_hash=w_hash,
                                worker_video_path=compressed_worker,
                                duration_seconds=c_probe["duration"],
                            )
                            st.session_state.active_check_id = res.id
                            st.rerun()
                    finally:
                        if tmp_path.exists():
                            tmp_path.unlink()
            except Exception as exc:
                st.error(str(exc))

    with saved_col:
        saved_checks = list_checks_for_guide(guide.id)
        if saved_checks:
            check_labels = {
                c.id: f"{c.label or c.worker_video_hash} ({c.overall_result.replace('_', ' ').title()})"
                for c in saved_checks
            }
            c_ids = list(check_labels.keys())
            cur_idx = (
                c_ids.index(st.session_state.active_check_id)
                if st.session_state.active_check_id in c_ids
                else 0
            )
            chosen_cid = st.selectbox(
                "Saved Check Results",
                c_ids,
                index=cur_idx,
                format_func=lambda cid: check_labels[cid],
            )
            if chosen_cid != st.session_state.active_check_id:
                st.session_state.active_check_id = chosen_cid
                st.rerun()
        else:
            st.info("No check runs saved for this guide yet.")

    active_check = (
        load_check_result(st.session_state.active_check_id)
        if st.session_state.active_check_id
        else None
    )
    if active_check is None:
        return

    st.divider()

    # Manager Summary Banner
    sum_col, vid_col = st.columns([7, 5], gap="large")
    with sum_col:
        if active_check.overall_result == "pass":
            st.success("### Overall Result: PASS — Every critical step is Done")
        elif active_check.overall_result == "needs_review":
            st.warning("### Overall Result: NEEDS MANAGER REVIEW — Unclear step needs confirmation")
        else:
            st.error("### Overall Result: NEEDS WORK — Critical step missed or wrong")

        done_n = sum(1 for s in active_check.steps if s.status == "done")
        wrong_n = sum(1 for s in active_check.steps if s.status == "wrong")
        missed_n = sum(1 for s in active_check.steps if s.status == "missed")
        unsure_n = sum(1 for s in active_check.steps if s.status == "not_sure")
        order_str = (
            "Steps in right order"
            if active_check.in_right_order
            else f"Order issue: {active_check.order_note or 'Out of order'}"
        )
        st.write(
            f"**Summary:** {done_n} Done · {wrong_n} Wrong · {missed_n} Missed · {unsure_n} Not sure · {order_str}"
        )

    with vid_col:
        if Path(active_check.worker_video_path).exists():
            render_video_file(
                active_check.worker_video_path,
                start_time=int(st.session_state.worker_video_start),
            )

    st.subheader("Per-Step Results")
    status_icons = {
        "done": "✅ Done",
        "missed": "❌ Missed",
        "wrong": "❌ Wrong",
        "not_sure": "⚠️ Not sure",
    }

    for step in active_check.steps:
        with st.container(border=True):
            r1, r2, r3 = st.columns([4, 2, 2])
            with r1:
                crit = " · CRITICAL" if step.critical else ""
                st.markdown(
                    f"### {status_icons[step.status]} — Step {step.step_number}: {step.step_title}{crit}"
                )
                st.caption(
                    f"Pass 1: {'Seen' if step.pass1_seen else 'Not seen'} ({step.pass1_confidence}) · "
                    f"Pass 2 ({step.yes_no_check}): {step.pass2_answer}"
                )
            with r2:
                if step.pass1_seen:
                    if st.button(f"▶ Worker {fmt_time(step.timestamp)}", key=f"wplay_{step.step_number}"):
                        st.session_state.worker_video_start = int(step.timestamp)
                        st.rerun()
            with r3:
                if st.button("Retry Step", key=f"retry_btn_{step.step_number}"):
                    st.session_state.retry_open_step = (
                        None if st.session_state.retry_open_step == step.step_number else step.step_number
                    )
                    st.rerun()

            if step.status in ("wrong", "missed"):
                st.error(step.feedback)
            elif step.status == "not_sure":
                st.warning("We are not sure about this step. Please check with your manager.")
                o1, o2 = st.columns(2)
                with o1:
                    if st.button("Manager: Mark Done", key=f"ov_done_{step.step_number}"):
                        new_steps = [
                            s.model_copy(
                                update={
                                    "status": "done",
                                    "manager_override": True,
                                    "feedback": "Marked done by manager.",
                                }
                            )
                            if s.step_number == step.step_number
                            else s
                            for s in active_check.steps
                        ]
                        save_check_result(
                            active_check.model_copy(
                                update={
                                    "steps": new_steps,
                                    "overall_result": compute_overall_result(new_steps),
                                }
                            )
                        )
                        st.rerun()
                with o2:
                    if st.button("Manager: Mark Wrong", key=f"ov_wrong_{step.step_number}"):
                        new_steps = [
                            s.model_copy(
                                update={
                                    "status": "wrong",
                                    "manager_override": True,
                                    "feedback": "Marked wrong by manager.",
                                }
                            )
                            if s.step_number == step.step_number
                            else s
                            for s in active_check.steps
                        ]
                        save_check_result(
                            active_check.model_copy(
                                update={
                                    "steps": new_steps,
                                    "overall_result": compute_overall_result(new_steps),
                                }
                            )
                        )
                        st.rerun()

            if step.detailed_feedback:
                with st.expander("Explain more"):
                    st.write(step.detailed_feedback)
                    st.caption(f"Pass 1 evidence: {step.evidence}")
                    st.caption(f"Pass 2 frame note: {step.pass2_reason}")

            # Side-by-side Expert Photo next to Worker Photo for wrong/missed/not_sure (or expandable)
            if step.status in ("wrong", "missed", "not_sure"):
                ex_col, wk_col = st.columns(2, gap="medium")
                with ex_col:
                    st.markdown("**What it should look like (Expert)**")
                    if step.expert_frame_path and Path(step.expert_frame_path).exists():
                        st.image(step.expert_frame_path, use_container_width=True)
                    else:
                        st.info("No expert photo available.")
                    st.caption(step.done_looks_like)
                with wk_col:
                    st.markdown("**What happened (Worker)**")
                    if step.worker_frame_path and Path(step.worker_frame_path).exists():
                        st.image(step.worker_frame_path, use_container_width=True)
                    else:
                        st.info("No worker frame captured.")
                    st.caption(step.evidence)

            # Retry single step with a short clip
            if st.session_state.retry_open_step == step.step_number:
                retry_clip = st.file_uploader(
                    f"Upload short retry clip for Step {step.step_number}",
                    type=["mp4", "mov"],
                    key=f"retry_up_{step.step_number}",
                )
                if retry_clip is not None:
                    clip_bytes = retry_clip.getvalue()
                    try:
                        validate_upload_metadata(retry_clip.name, len(clip_bytes))
                        if st.button(f"Check Step {step.step_number} Clip", type="primary", key=f"run_retry_{step.step_number}"):
                            TMP_DIR.mkdir(parents=True, exist_ok=True)
                            tmp_clip = TMP_DIR / f"retry_{step.step_number}_{retry_clip.name}"
                            compressed_clip = TMP_DIR / f"retry_{step.step_number}_comp.mp4"
                            tmp_clip.write_bytes(clip_bytes)
                            try:
                                with st.spinner(f"Re-checking Step {step.step_number}..."):
                                    probe_video(tmp_clip)
                                    compress_video(tmp_clip, compressed_clip)
                                    c_probe = probe_video(compressed_clip)
                                    retry_single_step(
                                        existing_check=active_check,
                                        guide=guide,
                                        step_number=step.step_number,
                                        clip_path=compressed_clip,
                                        clip_duration=c_probe["duration"],
                                    )
                                    st.session_state.retry_open_step = None
                                    st.rerun()
                            finally:
                                for p in (tmp_clip, compressed_clip):
                                    if p.exists():
                                        p.unlink()
                    except Exception as exc:
                        st.error(str(exc))


def render_about_project() -> None:
    st.header("About Show Once")
    st.caption("Tagline: Show Once. Learn Forever. · Built for Cafe Staff & Managers")
    st.info(
        '"Others turn video into guides. We also check if the new worker did it right."'
    )

    tab_overview, tab_tech, tab_progress = st.tabs(
        [
            "Overview & Workflow (Non-Technical)",
            "Technical Stack & Pipeline",
            "Tasks Done & Next Steps",
        ]
    )

    with tab_overview:
        c1, c2 = st.columns(2, gap="large")
        with c1:
            with st.container(border=True):
                st.subheader("The Problem")
                st.write(
                    "- **Repeated teaching:** Practical cafe tasks are taught by showing. "
                    "New hires forget steps, so managers have to demonstrate the same routine again."
                )
                st.write(
                    "- **Hidden mistakes:** Managers cannot easily tell whether a new worker truly learned the steps "
                    "until a drink goes out wrong or equipment is damaged."
                )
                st.write(
                    "- **No time for manuals:** Writing step-by-step guides by hand takes too long, so most cafes rely on memory."
                )

            with st.container(border=True):
                st.subheader("Who Pays & Why")
                st.write(
                    "Cafe and restaurant owners dealing with frequent staff turnover. "
                    "They save hours of repetitive training and catch costly mistakes before they reach customers."
                )

        with c2:
            with st.container(border=True):
                st.subheader("The Solution")
                st.write(
                    "1. **Expert records once:** A skilled barista films the task once while explaining each step out loud."
                )
                st.write(
                    "2. **AI drafts the guide:** Show Once generates numbered steps, extracted photos, clickable video timestamps, "
                    "tools needed, and a visual check question for every step."
                )
                st.write(
                    "3. **Manager reviews & approves:** A human reviews the AI draft, edits wording, marks critical steps, "
                    "and exports a printable PDF if needed."
                )
                st.write(
                    "4. **Worker trains in Learning Mode:** New staff follow one big step at a time with photos, video clips, "
                    "and a completion checklist."
                )
                st.write(
                    "5. **Check Mode verifies the work:** The worker films themselves doing the task. Show Once marks each step "
                    "**Done**, **Missed**, **Wrong**, or **Not sure**, gives calm coaching feedback, and shows the expert photo "
                    "side-by-side next to the worker's photo."
                )

        with st.container(border=True):
            st.subheader("End-to-End User Workflow")
            w1, w2, w3, w4 = st.columns(4)
            with w1:
                st.markdown("**1. Home (Upload)**")
                st.caption("Upload an expert MP4/MOV video (up to 130s) or open the pre-generated Demo Guide.")
            with w2:
                st.markdown("**2. Guide (Review)**")
                st.caption("Jump to timestamps, edit steps, toggle Critical flags, approve, or download PDF.")
            with w3:
                st.markdown("**3. Learning Mode**")
                st.caption("New worker steps through photos, clips, and checkboxes until 100% practiced.")
            with w4:
                st.markdown("**4. Check Mode**")
                st.caption("Upload worker video, inspect Pass/Needs Work verdict, side-by-side photos, and retry steps.")

    with tab_tech:
        t1, t2 = st.columns(2, gap="large")
        with t1:
            with st.container(border=True):
                st.subheader("Technical Stack")
                st.write("- **Language & UI:** Python 3.11 + Streamlit (`app.py`, `st.session_state`, `st.video`)")
                st.write("- **AI Vision & Audio:** Gemini API (`gemini-4-hydrogen` via `google-genai`, temperature `0.2`, structured JSON)")
                st.write("- **Video & Frames:** FFmpeg / FFprobe (720p compression keeping audio, frame extraction) + OpenCV (`opencv-python-headless` blur/brightness checks)")
                st.write("- **Validation & Export:** Pydantic v2 (`modules/models.py`) + ReportLab (`modules/pdf_generator.py`)")
                st.write("- **Storage:** Hash-addressed JSON + media folders cached on disk under `generated/`")

            with st.container(border=True):
                st.subheader("Repository Layout")
                st.code(
                    "app.py                  # Streamlit entry point & page routing\n"
                    "run_app.py              # CLI wrapper for hosting flags\n"
                    "config/settings.py      # Model name, 130s/100MB limits, paths\n"
                    "modules/\n"
                    "  video_processor.py    # Validation, ffprobe, SHA-256, 720p FFmpeg\n"
                    "  frame_extractor.py    # FFmpeg frames + OpenCV clarity check\n"
                    "  guide_generator.py    # 1 Gemini video call + Pydantic retry\n"
                    "  guide_validator.py    # Deterministic sanity checks\n"
                    "  checker.py            # Pass 1, Pass 2, Python combine, retry\n"
                    "  feedback.py           # Short blame-free coaching text\n"
                    "  storage.py            # Disk cache by video hash\n"
                    "  pdf_generator.py      # ReportLab PDF export\n"
                    "  demo_seed.py          # Offline Demo Guide & Check seeder\n"
                    "prompts/                # guide, check_pass1, check_pass2, feedback",
                    language="text",
                )

        with t2:
            with st.container(border=True):
                st.subheader("Guide Creation Pipeline")
                st.write("1. Validate extension (MP4/MOV), size (<= 100 MB), and duration (<= 130s) with `ffprobe`.")
                st.write("2. Compute SHA-256 hash; if already cached in `generated/guides/`, load from disk without calling Gemini.")
                st.write("3. Compress video to ~720p H.264 MP4 while preserving the expert's voice audio.")
                st.write("4. Send full video + audio in **one Gemini call** to avoid duplicate or out-of-order steps.")
                st.write("5. Validate JSON against `RawGuideOutput` (Pydantic); retry once with the error message if invalid.")
                st.write("6. Run Python sanity checks (ascending timestamps, overlaps, video bounds, empty fields) and extract one JPEG per step.")

            with st.container(border=True):
                st.subheader("Two-Pass Check Mode Logic")
                st.write("- **Pass 1 (Full Video):** Gemini scans the worker video against the guide's steps and `done_looks_like` criteria, returning `seen`, `timestamp`, `confidence`, `evidence`, and `in_right_order`.")
                st.write("- **Frame Check:** FFmpeg extracts the frame at `timestamp`; OpenCV checks brightness and Laplacian sharpness.")
                st.write("- **Pass 2 (Single Frame):** Gemini answers one binary `yes` / `no` / `unclear` question (`yes_no_check`) on that single image only.")
                st.write("- **Deterministic Python Verdict (`combine_passes`):**")
                st.code(
                    "Pass 1 not seen                 -> Missed (or Not sure if low conf)\n"
                    "Pass 1 seen + Pass 2 'yes'      -> Done\n"
                    "Pass 1 seen + Pass 2 'no'       -> Wrong\n"
                    "Unclear frame / low confidence  -> Not sure (Manager decides)\n"
                    "Overall Pass                    -> Every Critical step is Done",
                    language="text",
                )

    with tab_progress:
        p1, p2 = st.columns(2, gap="large")
        with p1:
            with st.container(border=True):
                st.subheader("Tasks Completed So Far")
                completed_tasks = [
                    "Python 3.11 + Streamlit architecture matching the build plan repository layout.",
                    "Video validation, SHA-256 hashing, and 720p FFmpeg compression keeping audio (130s / 100 MB limit).",
                    "Single-call Gemini guide generation with Pydantic schema validation and 1 automatic retry.",
                    "Deterministic Python sanity checks flagging timestamp order, overlap, or low-confidence steps.",
                    "Interactive Guide review & edit screen (edit text, toggle Critical, delete step, approve, ReportLab PDF export).",
                    "Learning Mode with large step photos, video clip playback, checkboxes, and progress tracking.",
                    "Two-pass Check Mode (Pass 1 video scan, FFmpeg frame extraction, OpenCV blur check, Pass 2 yes/no frame check, Python verdict combiner).",
                    "Blame-free 2-sentence feedback + 'Explain more' details, side-by-side Expert vs. Worker photos, manager overrides, and single-step clip retry.",
                    "Hash-based disk caching and pre-generated offline Demo Guide & Demo Check Result.",
                ]
                for item in completed_tasks:
                    st.write(f"✅ {item}")

        with p2:
            with st.container(border=True):
                st.subheader("Remaining Testing & Demo Tasks")
                remaining_tasks = [
                    "Film real cafe candidate videos (1 clean expert video, 5+ worker runs with skipped/wrong/out-of-order steps, 1 dark/shaky clip for 'Not sure').",
                    "Measure and record real test numbers (steps found correctly, skipped steps caught, false alarms, error-free runs).",
                    "Speak with a real cafe manager/owner for feedback and demo validation.",
                    "Record the 2-minute walkthrough demo + backup recording and finalize pitch slides.",
                ]
                for item in remaining_tasks:
                    st.write(f"⬜ {item}")

            with st.container(border=True):
                st.subheader("Known Limits & Honesty Rules")
                st.write("- Tested around one focused cafe task with steady lighting and spoken steps.")
                st.write("- Poor lighting, blocked hands, or low confidence return **Not sure** for human review instead of guessing.")
                st.write("- Do not claim accuracy percentages that have not been measured on real test runs.")


def main() -> None:
    init_state()
    render_sidebar()

    page = st.session_state.page
    if page == "Home":
        render_home()
    elif page == "Guide":
        render_guide_page()
    elif page == "Learning Mode":
        render_learning_mode()
    elif page == "Check Mode":
        render_check_mode()
    elif page == "About Project":
        render_about_project()


if __name__ == "__main__":
    main()
