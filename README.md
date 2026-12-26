# Offline LAN CBT Exam System

A computer-based test (CBT) system for schools that runs entirely on a
teacher's PC — **no internet, no installation, no cloud account needed**.
Students connect from lab PCs or phones on the same Wi-Fi/LAN and take the
exam in their browser.

> This system was built for and used live in a real school IT preliminary
> exam with **29 students** (Science + Commerce) taking board-pattern papers
> on a local network.

## Features

- **Student & admin login** — separate logins; credentials are never shown on
  the login page, and students never see their marks or correct answers.
- **Board-pattern question papers** — built around the Maharashtra HSC IT
  pattern (80 marks): fill in the blanks, true/false, single-correct MCQ,
  choose-TWO and choose-THREE MCQ, match the following, brief answers and
  program questions, with section-wise question palette.
- **Auto-checking with teacher control** — objective questions are checked
  automatically; brief/program answers get keyword-based auto marks that the
  teacher can review and override per question (auto marks and final marks
  are kept separately, with change history).
- **Live HTML output preview** — while writing HTML/JavaScript program
  answers, students see the rendered output update below the code box
  (sandboxed, so student code cannot break the exam page).
- **Exam experience** — countdown timer with auto-submit, mark-for-review,
  answered/remaining counters, progress bar, keyboard shortcuts, and a
  submit-confirmation summary.
- **Admin panel** — add students (auto-generated IDs/passwords, printable
  login slips), create/publish papers per stream, live attempt tracking,
  results with rank list and CSV export, and **question-wise attempt
  analysis** (attempted / not attempted per question).
- **Fully offline** — no CDN, no external fonts; all data is stored locally
  in `data.json` on the teacher's PC.

## Tech

- **Backend:** Python 3 standard library only (`server.py`) — or the
  equivalent Windows PowerShell version (`server.ps1`) that needs **no
  install at all** on Windows.
- **Frontend:** plain HTML, CSS and JavaScript (`static/`).

## How to run

### Windows (recommended, no install)

1. Double-click **`start.bat`** on the teacher's PC.
2. Approve the UAC prompt (**Yes**) and the Windows Firewall prompt
   (**Allow access**) so other PCs can connect.
3. The browser opens `http://localhost:8080`. Admin login: `admin` / `admin`
   (change it in Admin → Exam Settings before a real exam).
4. Students open the LAN address shown in the black window, e.g.
   `http://192.168.1.15:8080`, on the same Wi-Fi/LAN.
5. Keep the black window open during the exam; press `Ctrl+C` to stop.

### Python (any OS)

```bash
python3 server.py
```

Then open `http://localhost:8080`.

### Demo logins

Two demo students are seeded for trying the system:

| ID     | Password | Stream   |
|--------|----------|----------|
| SCI001 | DEMO123  | Science  |
| COM001 | DEMO123  | Commerce |

A small sample paper is included (`papers_model.json`). Add your own
students and papers from the admin panel, and replace `static/logo.svg`
with your school's logo.

## Notes

- One teacher PC runs the server; student PCs only need a browser.
- All devices must be on the same network. A wired connection for the
  teacher PC is recommended for a full lab.
- `data.json` (students, papers, attempts, results) is created on first run
  and is git-ignored — never commit real student data.
