![DueWise AI deadline tracker header](docs/header.svg)

# DueWise

DueWise is an AI deadline tracker that turns pasted messages, emails and receipts into tracked deadlines.

Live app: https://keerthana205.github.io/DueWise/

## Screenshots

| Deadlines | Add from text |
| --- | --- |
| ![Deadlines](docs/screens/deadlines.png) | ![Add from text](docs/screens/add-text.png) |

| Review | Mobile |
| --- | --- |
| ![Review](docs/screens/review.png) | ![Mobile](docs/screens/mobile.png) |

## What it does

Paste any message, email or receipt and DueWise extracts the deadlines for you to review and edit before saving.
You can also add deadlines manually (up to 10 at once), group and filter open items, and export them as an `.ics` calendar file.
When you need to decide where to start, "Do first" ranks your open deadlines using only their titles, dates and categories.

## Architecture

![DueWise Architecture](docs/architecture.svg)

The frontend is built with vanilla HTML, CSS and JavaScript hosted on GitHub Pages, talking to a FastAPI, SQLAlchemy and Pydantic backend deployed on Vercel. Data is stored in Postgres on Neon (with SQLite for local development), and extraction runs on Gemini 3.5 Flash Lite. Authentication uses JWT with bcrypt password hashing, and GitHub Actions runs CI. Total running cost is zero.

## Privacy and safety

- Pasted text is sent to a third-party AI provider (Google Gemini API) for extraction, is never stored or logged by DueWise, and never goes into browser storage.
- Unsaved form drafts stay in memory only; the auth token is kept in `sessionStorage` only.
- Strict Content Security Policy with no inline scripts, and no API keys in the frontend.
- DueWise is for users aged 18 and over only.
- Deleting an account removes all user data and personal records.

## Limits and rate control

- 30 AI requests per user per day (counted in `Asia/Kolkata` days).
- Global daily cap of 300 AI requests and 50 new users per day.
- All-day deadlines are stored as 23:59 IST; all datetimes are stored in UTC.

## Accuracy

![DueWise held-out test accuracy: deadlines found 33 of 33, fully correct 28 of 33 (84.9%), no-deadline messages 3 of 3](docs/results.svg)

Evaluation was run on a held-out `test` split (30 messages: 20 synthetic, 10 hand-written or real) and a `dev` split. The prompt was tuned only on `dev`, and the `test` split was run once with `--final`. Because the sample is small, treat these numbers as indicative.

| Metric | Test (30 messages) | Dev |
| --- | --- | --- |
| Deadlines found | 33 of 33 | - |
| Precision | 100% | 100% |
| Recall | 100% | 96.3% |
| Fully correct (title, date, time, category) | 28 of 33 (84.9%) | 25 of 27 (92.6%) |
| Date accuracy | 97.0% | - |
| Time accuracy | 93.9% | - |
| Category accuracy | 93.9% | - |
| No-deadline messages | 3 of 3 | - |
| Injection attempts | 2 of 2 | - |
| Provider errors | 0 | - |

## Known failures

| Case | Observation | IDs | Kind |
| --- | --- | --- | --- |
| Vague end-of-day phrases | Turns "EOD" or "end of day" into clock times instead of all-day | `test-s04`, `test-13`, `dev-19` | Model error |
| Internship context | Labels an internship presentation as `student` instead of `work` | `test-15` | Model error |
| Student subscription | Ambiguous category for a student subscription | `test-s10` | Label ambiguity |
| Week-end phrasing | Ambiguous Friday vs Saturday for "end of this week" | `test-17` | Label ambiguity |
| Compound sentences | Sometimes merges two deadlines in one sentence | `dev-15` | Model error |

## Local setup, tests and evaluation

### Local Backend Setup

Run these commands from the `backend` directory:

1. Create and activate a virtual environment.

   Windows (PowerShell):

   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

   macOS / Linux:

   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   ```

2. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

3. Configure environment variables. Copy `.env.example` to `.env` in the project root (or `backend/.env`) and set a strong `SECRET_KEY` (the server refuses to start without it):

   ```bash
   cp .env.example .env
   ```

4. Run the development server:

   ```bash
   uvicorn app.main:app --reload
   ```

5. Run backend tests:

   ```bash
   pytest -v
   ```

### Local Frontend Setup

Serve the static `frontend/` directory from the project root:

```bash
python -m http.server 5500 --directory frontend
```

Then open `http://127.0.0.1:5500` in your browser (with the FastAPI backend running on `http://127.0.0.1:8000` and `CORS_ORIGINS` allowing `http://127.0.0.1:5500`).

Run frontend unit tests with Node:

```bash
node --test frontend/tests/format.test.mjs
```

### Accuracy Evaluation

Rule: tune the extraction prompt only on the `dev` split, and run the `test` split only at the end with `--final` after all real `test` slots are labeled.

```bash
python scripts/label_real_message.py
python eval/run_eval.py --split dev
python eval/run_eval.py --split test --final
```

Use `python scripts/label_real_message.py` (from `backend/`) to interactively fill the next `needs_label: true` slot in `eval/data/real_messages.jsonl`.

### Font License

The self-hosted Switzer variable font file in `frontend/fonts/` is licensed under the ITF Free Font License (FFL) (`frontend/fonts/FFL.txt`).

### Deployment

See [docs/DEPLOY.md](docs/DEPLOY.md) for Vercel, Neon Postgres and GitHub Pages deployment steps.
