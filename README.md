# DueWise

DueWise turns pasted text (messages, emails, syllabus lines, subscription receipts) into tracked deadlines using AI.

## Local Backend Setup

Run these commands from the `backend` directory:

### 1. Create and activate a virtual environment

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

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

### 3. Configure environment variables

Copy `.env.example` to `.env` in the project root (or `backend/.env`) and set a strong `SECRET_KEY`:

```bash
cp .env.example .env
```

`SECRET_KEY` is required; the server will refuse to start if it is missing.

### 4. Run the development server

```bash
uvicorn app.main:app --reload
```

### 5. Run tests

```bash
pytest -v
```

## Accuracy Evaluation

Rule: tune the extraction prompt only on the `dev` split, and run the `test` split only at the end with `--final` after all real `test` slots are labeled.

```bash
python eval/run_eval.py --split dev
python eval/run_eval.py --split test --final
```
