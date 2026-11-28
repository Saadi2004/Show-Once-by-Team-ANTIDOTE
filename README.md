# Show Once

**Show Once. Learn Forever.**  
*"Others turn video into guides. We also check if the new worker did it right."*

Show Once turns a short video of an expert performing a cafe task into a reviewed step-by-step training guide, helps new staff practice it in Learning Mode, and verifies whether a new worker performed every step correctly in Check Mode.

---

## 1. Problem & Solution (Non-Technical Overview)

### The Problem
- **Repeated teaching:** Practical cafe tasks (cleaning the espresso machine, preparing drinks) are taught by showing in person. New hires forget steps and managers have to teach the same routine repeatedly.
- **Hidden mistakes:** Managers cannot easily verify whether a new hire actually learned the task until a drink goes out wrong or equipment is damaged.
- **No time to write manuals:** Writing step-by-step guides by hand takes too long, so most cafes don't have them.

### Our Solution
1. **Expert records once:** A skilled staff member records a short video (up to 130 seconds) while explaining each step out loud.
2. **AI creates a draft guide:** Show Once extracts numbered steps, step photos, clickable video timestamps, tools needed, and a visual check question per step.
3. **Manager reviews & approves:** AI output is treated as a draft—managers can edit text, mark **Critical** steps, delete steps, review sanity warnings, and export a PDF.
4. **Worker learns in Learning Mode:** New staff follow one big step at a time with photos, video clip playback, and completion checkboxes.
5. **Check Mode verifies the work:** The worker films themselves doing the task. Check Mode marks each step **Done**, **Missed**, **Wrong**, or **Not sure**, gives calm, blame-free coaching feedback, and shows the expert photo side-by-side next to the worker's photo.

### Who Pays & Why
Cafe and restaurant owners with high staff turnover—they save hours of re-teaching and catch mistakes before they cost money or customers.

---

## 2. User Workflow & Technical Pipeline

### User Workflow
`Home (Upload Expert Video or Open Demo)` → `Guide (Review, Edit, Approve, Export PDF)` → `Learning Mode (Practice Step-by-Step)` → `Check Mode (Upload Worker Video → Two-Pass Result & Side-by-Side Comparison)`

### Technical Stack & Services
- **Language & UI:** Python 3.11, Streamlit (`app.py`, `st.session_state`, `st.video`)
- **AI Model:** Gemini API (`gemini-4-hydrogen` via `google-genai`, temperature `0.2`, JSON schema mode)
- **Video & Frame Processing:** FFmpeg / FFprobe (720p compression keeping audio, timestamp frame extraction) + OpenCV (`opencv-python-headless` blur and darkness checks)
- **Validation & Export:** Pydantic (`pydantic`) for strict schema validation + ReportLab (`reportlab`) for PDF export
- **Persistence:** Disk-based caching by SHA-256 video hash under `generated/`

### How Check Mode Works Under the Hood
1. **Pass 1 (Full Worker Video):** Sends the compressed worker video and approved step list (`done_looks_like`) to Gemini to detect `seen`, `timestamp`, `confidence`, `evidence`, and `in_right_order`.
2. **Frame Extraction & Quality Gate:** FFmpeg extracts the frame at `timestamp`; OpenCV checks for excessive darkness or blur.
3. **Pass 2 (Single Frame Yes/No):** Sends only that single image and the step's `yes_no_check` question (`yes`, `no`, or `unclear`).
4. **Deterministic Python Decision (`combine_passes`):**
   - Pass 1 not seen → **Missed** (or **Not sure** if low confidence)
   - Pass 1 seen + Pass 2 `yes` → **Done**
   - Pass 1 seen + Pass 2 `no` → **Wrong**
   - Unclear frame or low confidence → **Not sure** (Manager decides)
   - Overall **Pass** requires every **Critical** step to be **Done**; minor steps can be missed and reported.

---

## 3. Project Progress: Tasks Done vs. Next Steps

### Completed Tasks
- [x] Python 3.11 + Streamlit app structure matching Section 12 (`app.py`, `config/`, `modules/`, `prompts/`)
- [x] Video validation, SHA-256 hashing, and 720p FFmpeg compression keeping audio (up to 130s, 100 MB)
- [x] Single-call Gemini full-video guide generator with Pydantic validation and 1 automatic retry
- [x] Python guide sanity validator (step order, overlaps, video bounds, empty fields, low-confidence flags)
- [x] Guide review & edit screen (clickable timestamps, inline step editor, critical toggle, delete step, approval, ReportLab PDF download)
- [x] Learning Mode (step navigation, large photo, clip playback expander, checkboxes, progress bar)
- [x] Two-pass Check Mode with deterministic Python pass combiner, blame-free feedback, "Explain more" toggle, side-by-side photos, manager overrides, and single-step clip retry
- [x] Pre-generated offline Demo Guide and Demo Check Result seeded to disk (`generated/`)
- [x] In-app **About Project** page covering non-technical and technical documentation

### Remaining Field & Demo Tasks
- [ ] Film real cafe candidate videos (1 expert video, 5+ worker test runs, 1 dark/shaky video for `"Not sure"`)
- [ ] Run real test suite and record actual metrics (skipped steps caught, false alarms, error-free runs)
- [ ] Interview a real cafe manager/owner and incorporate feedback
- [ ] Record the 2-minute live walkthrough video + backup and prepare final slides

---

## 4. Repository Structure
- `app.py` — Streamlit entry point and page routing (`Home`, `Guide`, `Learning Mode`, `Check Mode`, `About Project`)
- `run_app.py` — Wrapper mapping `--port`/`--host` flags cleanly to Streamlit options
- `config/settings.py` — Model name, upload limits (130s, 100 MB), and paths
- `modules/video_processor.py` — Metadata probing, validation, SHA-256 hashing, 720p FFmpeg compression
- `modules/frame_extractor.py` — FFmpeg frame extraction and OpenCV blur/brightness check
- `modules/guide_generator.py` — Single Gemini video call with Pydantic validation and 1 retry
- `modules/guide_validator.py` — Python sanity checks on step order, overlaps, and timestamps
- `modules/checker.py` — Two-pass Check Mode (`Pass 1`, `Pass 2`, `combine_passes`, order check, single-step retry)
- `modules/feedback.py` — Calm, blame-free 2-sentence feedback + detailed explanation
- `modules/storage.py` — Disk caching by video hash under `generated/`
- `modules/pdf_generator.py` — ReportLab PDF guide export
- `modules/demo_seed.py` — Offline Demo Guide and Demo Check Result seeder
- `prompts/` — `guide.txt`, `check_pass1.txt`, `check_pass2.txt`, `feedback.txt`
- `requirements.txt`, `packages.txt` (for FFmpeg), `.env.example`, `.gitignore`

## 5. Setup & Known Limits
1. Install Python 3.11 and FFmpeg, then `pip install -r requirements.txt`.
2. Set `GEMINI_API_KEY` in **Settings > Secrets** (or `.env` locally; never commit API keys).
3. Run `streamlit run app.py`.
4. **Known limits:** Built and structured around one fixed-angle cafe task (up to 130s, MP4/MOV, 100 MB). Poor lighting, blocked hands, or low confidence trigger `"Not sure"` for manager review rather than guessing.
