#!/usr/bin/env python3
"""12th HSC CBT Exam System - localhost, Python standard library only.
Run:  python server.py   (or double-click start.bat on Windows)
Then open http://localhost:8080
Students on other PCs (same Wi-Fi/lab): http://<this-PC-IP>:8080
"""
import json, os, random, re, secrets, socket, string, threading, time, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

PORT = 8080
BASE = os.path.dirname(os.path.abspath(__file__))
DB_FILE = os.path.join(BASE, "data.json")
STATIC = os.path.join(BASE, "static")
LOCK = threading.Lock()
SESSIONS = {}  # token -> {"role":..., "student_id":...}
DEFAULT_SETTINGS = {"school_name": "Demo School & Junior College",
                    "exam_name": "Information Technology Preliminary Examination - 1",
                    "exam_date": "2026-01-01"}

# No real student data is bundled. Add students from the admin panel.
FINAL_STUDENTS = []

def add_final_students(db):
    """Seed hook kept for compatibility. No students are bundled;
    the teacher adds students from the admin panel."""
    final_ids = {x["login_id"].lower() for x in FINAL_STUDENTS}
    attempt_student_ids = {a.get("student_id") for a in db.get("attempts", [])}
    # Purane seeded students jo final list mein nahi hain, hatao (attempt wala rakho)
    db["students"] = [x for x in db["students"]
                      if not (x.get("id", "").startswith(("s_sci_roll", "s_com_roll"))
                              and x.get("login_id", "").lower() not in final_ids
                              and x.get("id") not in attempt_student_ids)]
    for stu in FINAL_STUDENTS:
        existing = next((x for x in db["students"]
                         if x.get("login_id", "").lower() == stu["login_id"].lower()), None)
        if existing is None:
            existing = next((x for x in db["students"]
                             if x.get("name", "").strip().lower() == stu["name"].lower()
                             and x.get("stream") == stu["stream"]
                             and not x.get("sample")), None)
        if existing:
            # Naam/roll final list ke hisaab se update; password teacher ne badla ho to wahi rakho
            existing.update({"name": stu["name"], "stream": stu["stream"],
                             "roll_no": stu["roll_no"], "subject_class": stu["subject_class"],
                             "login_id": stu["login_id"], "seeded_final": True})
            existing.setdefault("password", stu["password"])
        else:
            db["students"].append(dict(stu))
    db.setdefault("counters", {"SCI": 1, "COM": 1})
    db["counters"]["SCI"] = max(db["counters"].get("SCI", 1), 1)
    db["counters"]["COM"] = max(db["counters"].get("COM", 1), 1)
    db["science_students_added"] = True
    db["final_students_added"] = True

def gen_password(n=6):
    return "".join(random.choices(string.ascii_uppercase + string.digits, k=n))

def seed():
    return {
        "students": [
            {"id": "s_demo_sci", "login_id": "SCI001", "password": "DEMO123",
             "name": "Demo Student (Science)", "stream": "Science", "subject_class": "12th Science - IT", "sample": True},
            {"id": "s_demo_com", "login_id": "COM001", "password": "DEMO123",
             "name": "Demo Student (Commerce)", "stream": "Commerce", "subject_class": "12th Commerce - IT", "sample": True},
        ],
        "papers": [{
            "id": "p_sample_it", "title": "SAMPLE - IT Prelims 1 (delete after testing)",
            "stream": "Both", "subject": "Information Technology (IT)",
            "duration_min": 30, "published": False, "sample": True,
            "instructions": "Sample paper for testing. All questions are compulsory. Each question carries 1 mark. No negative marking.",
            "questions": [
                {"section": "Section A - MCQ", "text": "Which of the following is an input device?",
                 "options": ["Monitor", "Keyboard", "Printer", "Speaker"], "correct": 1, "marks": 1},
                {"section": "Section A - MCQ", "text": "Full form of CPU is:",
                 "options": ["Central Processing Unit", "Computer Personal Unit", "Central Program Utility", "Control Processing Unit"], "correct": 0, "marks": 1},
                {"section": "Section A - MCQ", "text": "Which memory is volatile?",
                 "options": ["ROM", "Hard Disk", "RAM", "Pen Drive"], "correct": 2, "marks": 1},
                {"section": "Section A - MCQ", "text": "1 byte = ?",
                 "options": ["4 bits", "8 bits", "16 bits", "32 bits"], "correct": 1, "marks": 1},
                {"section": "Section A - MCQ", "text": "Which software is used for spreadsheets?",
                 "options": ["MS Word", "MS Excel", "MS Paint", "Notepad"], "correct": 1, "marks": 1},
                {"section": "Section B - MCQ", "text": "HTML is used for:",
                 "options": ["Creating web pages", "Editing photos", "Playing games", "Antivirus"], "correct": 0, "marks": 1},
                {"section": "Section B - MCQ", "text": "Which tag is used for a hyperlink in HTML?",
                 "options": ["<link>", "<a>", "<href>", "<url>"], "correct": 1, "marks": 1},
                {"section": "Section B - MCQ", "text": "WWW stands for:",
                 "options": ["World Wide Web", "World Web Window", "Wide World Web", "Web World Wide"], "correct": 0, "marks": 1},
                {"section": "Section B - MCQ", "text": "Which of these is an operating system?",
                 "options": ["Chrome", "Windows", "Google", "YouTube"], "correct": 1, "marks": 1},
                {"section": "Section B - MCQ", "text": "Shortcut key for Copy is:",
                 "options": ["Ctrl+V", "Ctrl+X", "Ctrl+C", "Ctrl+Z"], "correct": 2, "marks": 1},
            ],
        }],
        "attempts": [],
        "counters": {"SCI": 120, "COM": 109},
        "science_students_added": True,
        "final_students_added": True,
        "settings": dict(DEFAULT_SETTINGS),
    }

def model_papers():
    try:
        with open(os.path.join(BASE, "papers_model.json"), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return []

def load_db():
    if os.path.exists(DB_FILE):
        with open(DB_FILE, "r", encoding="utf-8") as f:
            db = json.load(f)
    else:
        db = seed()
    db.setdefault("settings", dict(DEFAULT_SETTINGS))
    for k, v in DEFAULT_SETTINGS.items():
        db["settings"].setdefault(k, v)
    # Sample paper students ko nahi dikhna chahiye
    for p in db["papers"]:
        if p.get("sample"):
            p["published"] = False
    # Board-pattern model papers add/update karo (purane data.json mein bhi)
    have = {x["id"]: x for x in db["papers"]}
    for mp in model_papers():
        if mp["id"] not in have:
            db["papers"].append(mp)
        elif not db.get("model_papers_v2"):
            # title/duration/instructions professional pattern par update
            for k in ("title", "duration_min", "instructions", "subject"):
                have[mp["id"]][k] = mp[k]
    if not db.get("final_students_added"):
        add_final_students(db)
    db["model_papers_added"] = True
    db["model_papers_v2"] = True
    # Purane manual_marks -> teacher_marks migration + auto marks recompute
    pmap = {p["id"]: p for p in db["papers"]}
    for att in db.get("attempts", []):
        if att.get("manual_marks") and not att.get("teacher_marks"):
            att["teacher_marks"] = dict(att["manual_marks"])
        if att.get("status") == "submitted" and att.get("paper_id") in pmap:
            recompute_attempt(att, pmap[att["paper_id"]])
    save_db(db)
    return db

def save_db(db):
    tmp = DB_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(db, f, indent=2, ensure_ascii=False)
    os.replace(tmp, DB_FILE)


def paper_total(p):
    """Effective total: choice wale groups mein sirf best N questions gine jate hain."""
    total, groups = 0, {}
    for q in p.get("questions", []):
        g = q.get("choice_group")
        if g:
            groups.setdefault(g, []).append(q)
        else:
            total += q.get("marks", 1)
    for qs in groups.values():
        limit = qs[0].get("choice_limit", len(qs))
        total += sum(sorted((q.get("marks", 1) for q in qs), reverse=True)[:limit])
    return total

def norm_text(v):
    v = str(v or "").strip().lower()
    v = v.replace("<", "").replace(">", "")
    v = re.sub(r"[^a-z0-9%$_]+", " ", v)
    return " ".join(v.split())

MANUAL_TYPES = ("brief", "program")

STOPWORDS = set("the a an and or of to in is are was were be been for with on at by from as it its this that these those any two three four five six state write explain describe define give list mention name what which who whom when where why how do does did can could should would may might must shall will not no yes if then than so such into about between through after before under over per each other more most also very".split())

def keywords(text):
    words = norm_text(text).split()
    out = []
    for w in words:
        if len(w) >= 3 and w not in STOPWORDS and w not in out:
            out.append(w)
    return out

def auto_question_mark(q, a):
    """Ek question ke computer (auto) marks."""
    t = q.get("type", "mcq")
    marks = float(q.get("marks", 1))
    if a is None or (isinstance(a, str) and not a.strip()):
        return 0.0
    if t == "fill":
        accepted = [norm_text(x) for x in str(q.get("answer_text", "")).split("|")]
        return marks if norm_text(a) and norm_text(a) in accepted else 0.0
    if t == "multi":
        correct = set(q.get("correct") or [])
        picked = set(a) if isinstance(a, list) else set()
        return float(min(len(correct & picked), marks))
    if t == "match":
        correct = q.get("correct") or []
        picked = a if isinstance(a, list) else []
        if not correct:
            return 0.0
        per = marks / len(correct)
        return per * sum(1 for j, c in enumerate(correct)
                         if j < len(picked) and picked[j] == c)
    if t in MANUAL_TYPES:
        # Keyword-based auto-check model answer ke against
        model_kw = keywords(q.get("model_answer", ""))
        if not model_kw:
            return 0.0
        given = set(norm_text(a).split())
        hits = sum(1 for w in model_kw if w in given)
        ratio = hits / len(model_kw)
        # nearest 0.5 par round, full marks tabhi jab lagbhag saare keywords hon
        return min(marks, round(ratio * marks * 2) / 2)
    return marks if str(a) == str(q.get("correct")) else 0.0

def total_with_groups(p, marks_by_q):
    total, groups = 0.0, {}
    for i, q in enumerate(p.get("questions", [])):
        m = float(marks_by_q.get(str(i), 0) or 0)
        g = q.get("choice_group")
        if g:
            groups.setdefault(g, []).append((m, q.get("choice_limit", 99)))
        else:
            total += m
    for vals in groups.values():
        limit = vals[0][1]
        total += sum(sorted((m for m, _ in vals), reverse=True)[:limit])
    return total

def objective_score(p, answers):
    marks = {str(i): auto_question_mark(q, answers.get(str(i)))
             for i, q in enumerate(p.get("questions", []))
             if q.get("type", "mcq") not in MANUAL_TYPES}
    return total_with_groups(p, marks)

def recompute_attempt(att, p):
    """Auto (computer) marks har question ke + teacher ke diye final marks."""
    answers = att.get("answers", {})
    auto = {str(i): auto_question_mark(q, answers.get(str(i)))
            for i, q in enumerate(p.get("questions", []))}
    teacher = {}
    for k, v in (att.get("teacher_marks") or att.get("manual_marks") or {}).items():
        try:
            i = int(k)
            teacher[str(i)] = max(0.0, min(float(v), float(p["questions"][i].get("marks", 1))))
        except (TypeError, ValueError, IndexError):
            pass
    final = {k: teacher.get(k, auto[k]) for k in auto}
    att["auto_marks"] = auto
    att["teacher_marks"] = teacher
    att["manual_marks"] = teacher  # purani compatibility
    att["final_marks"] = final
    att["auto_score"] = total_with_groups(p, auto)
    att["objective_score"] = objective_score(p, answers)
    att["manual_score"] = total_with_groups(p, {
        k: v for k, v in final.items()
        if p["questions"][int(k)].get("type", "mcq") in MANUAL_TYPES})
    att["score"] = total_with_groups(p, final)
    att["total"] = paper_total(p)
    att["teacher_changed"] = sum(1 for k in teacher if teacher[k] != auto.get(k))
    att["pending_manual"] = (not att.get("teacher_reviewed")) and any(
        q.get("type", "mcq") in MANUAL_TYPES
        and str(answers.get(str(i), "")).strip()
        and str(i) not in teacher
        for i, q in enumerate(p.get("questions", [])))
    return att

def public_paper(p, with_questions=False):
    out = {k: p.get(k) for k in ("id", "title", "stream", "subject", "duration_min",
                                  "published", "instructions", "sample")}
    out["total_marks"] = paper_total(p)
    out["question_count"] = len(p.get("questions", []))
    if with_questions:
        out["questions"] = [{"section": q.get("section", ""), "text": q["text"],
                             "type": q.get("type", "mcq"),
                             "options": q.get("options", []),
                             "pairs_left": q.get("pairs_left", []),
                             "choice_group": q.get("choice_group"),
                             "choice_limit": q.get("choice_limit"),
                             "marks": q.get("marks", 1)}
                            for q in p.get("questions", [])]
    return out

DB = load_db()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def session(self):
        tok = self.headers.get("X-Token", "")
        return SESSIONS.get(tok)

    def require(self, role):
        s = self.session()
        if not s or s["role"] != role:
            self.send_json({"error": "Login required"}, 401)
            return None
        return s

    # ---------- GET ----------
    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/" or path == "/index.html":
            return self.serve_file(os.path.join(STATIC, "index.html"), "text/html; charset=utf-8")
        if path.startswith("/static/"):
            name = os.path.basename(path)
            ctype = ("text/css" if name.endswith(".css") else
                     "image/jpeg" if name.endswith((".jpg", ".jpeg")) else
                     "image/png" if name.endswith(".png") else "application/javascript")
            return self.serve_file(os.path.join(STATIC, name), ctype)
        if path == "/api/settings":
            return self.send_json({"settings": DB.get("settings", DEFAULT_SETTINGS)})
        if path == "/api/admin/overview":
            if not self.require("admin"): return
            with LOCK:
                attempts = []
                smap = {s["id"]: s for s in DB["students"]}
                pmap = {p["id"]: p for p in DB["papers"]}
                for a in DB["attempts"]:
                    st, pp = smap.get(a["student_id"], {}), pmap.get(a["paper_id"], {})
                    attempts.append({**a, "student_name": st.get("name", "?"),
                                     "login_id": st.get("login_id", "?"), "roll_no": st.get("roll_no"),
                                     "stream": st.get("stream", "?"),
                                     "paper_title": pp.get("title", "?")})
                return self.send_json({
                    "settings": DB.get("settings", DEFAULT_SETTINGS),
                    "students": DB["students"],
                    "papers": [{**public_paper(p), "questions": p.get("questions", [])} for p in DB["papers"]],
                    "attempts": attempts,
                })
        if path == "/api/admin/attempt":
            if not self.require("admin"): return
            aid = (parse_qs(urlparse(self.path).query).get("id") or [""])[0]
            with LOCK:
                att = next((a for a in DB["attempts"] if a["id"] == aid), None)
                if not att: return self.send_json({"error": "Attempt not found"}, 404)
                p = next((x for x in DB["papers"] if x["id"] == att["paper_id"]), {})
                if p and att["status"] == "submitted":
                    recompute_attempt(att, p); save_db(DB)
                stu = next((x for x in DB["students"] if x["id"] == att["student_id"]), {})
                return self.send_json({"attempt": att, "paper": p,
                                       "student_name": stu.get("name", "?"),
                                       "login_id": stu.get("login_id", "?"), "roll_no": stu.get("roll_no")})
        if path == "/api/student/papers":
            s = self.require("student")
            if not s: return
            with LOCK:
                stu = next((x for x in DB["students"] if x["id"] == s["student_id"]), None)
                if not stu: return self.send_json({"error": "Student not found"}, 404)
                out = []
                for p in DB["papers"]:
                    if p.get("published") and p["stream"] in ("Both", stu["stream"]):
                        att = next((a for a in DB["attempts"]
                                    if a["student_id"] == stu["id"] and a["paper_id"] == p["id"]), None)
                        item = public_paper(p)
                        item["attempt_status"] = att["status"] if att else "not_started"
                        out.append(item)
                return self.send_json({"settings": DB.get("settings", DEFAULT_SETTINGS),
                    "student": {k: stu.get(k) for k in
                    ("name", "login_id", "stream", "subject_class", "roll_no")}, "papers": out})
        return self.send_json({"error": "Not found"}, 404)

    def serve_file(self, fp, ctype):
        if not os.path.exists(fp):
            return self.send_json({"error": "Not found"}, 404)
        with open(fp, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ---------- POST ----------
    def do_POST(self):
        path = urlparse(self.path).path
        data = self.read_json()

        if path == "/api/login":
            role = data.get("role")
            user = (data.get("username") or "").strip()
            pw = data.get("password") or ""
            if role == "admin":
                if user == "admin" and pw == "admin":
                    tok = secrets.token_hex(16)
                    SESSIONS[tok] = {"role": "admin"}
                    return self.send_json({"token": tok, "role": "admin"})
                return self.send_json({"error": "Wrong admin ID or password"}, 401)
            with LOCK:
                stu = next((x for x in DB["students"]
                            if x["login_id"].lower() == user.lower() and x["password"] == pw), None)
            if not stu:
                return self.send_json({"error": "Wrong Student ID or password"}, 401)
            tok = secrets.token_hex(16)
            SESSIONS[tok] = {"role": "student", "student_id": stu["id"]}
            return self.send_json({"token": tok, "role": "student", "name": stu["name"]})

        if path == "/api/logout":
            SESSIONS.pop(self.headers.get("X-Token", ""), None)
            return self.send_json({"ok": True})

        # ---- Admin ----
        if path.startswith("/api/admin/"):
            if not self.require("admin"): return
            with LOCK:
                return self.admin_action(path, data)

        # ---- Student exam ----
        if path == "/api/student/start":
            s = self.require("student")
            if not s: return
            with LOCK:
                stu = next((x for x in DB["students"] if x["id"] == s["student_id"]), None)
                p = next((x for x in DB["papers"] if x["id"] == data.get("paper_id")), None)
                if not stu or not p or not p.get("published") or p["stream"] not in ("Both", stu["stream"]):
                    return self.send_json({"error": "Paper not available"}, 404)
                att = next((a for a in DB["attempts"]
                            if a["student_id"] == stu["id"] and a["paper_id"] == p["id"]), None)
                if att and att["status"] == "submitted":
                    return self.send_json({"error": "You have already submitted this paper. Ask admin to reset if needed."}, 400)
                if not att:
                    att = {"id": "a_" + secrets.token_hex(6), "student_id": stu["id"],
                           "paper_id": p["id"], "answers": {}, "marked": [],
                           "status": "in_progress", "started_at": int(time.time()),
                           "submitted_at": None, "score": None, "total": paper_total(p)}
                    DB["attempts"].append(att)
                    save_db(DB)
                elapsed = int(time.time()) - att["started_at"]
                remaining = max(0, p["duration_min"] * 60 - elapsed)
                return self.send_json({"attempt_id": att["id"], "remaining_sec": remaining,
                                       "answers": att["answers"], "marked": att["marked"],
                                       "paper": public_paper(p, with_questions=True)})

        if path == "/api/student/save":
            s = self.require("student")
            if not s: return
            with LOCK:
                att = next((a for a in DB["attempts"] if a["id"] == data.get("attempt_id")
                            and a["student_id"] == s["student_id"]), None)
                if not att or att["status"] != "in_progress":
                    return self.send_json({"error": "Attempt not active"}, 400)
                att["answers"] = data.get("answers", {})
                att["marked"] = data.get("marked", [])
                save_db(DB)
                return self.send_json({"ok": True})

        if path == "/api/student/submit":
            s = self.require("student")
            if not s: return
            with LOCK:
                att = next((a for a in DB["attempts"] if a["id"] == data.get("attempt_id")
                            and a["student_id"] == s["student_id"]), None)
                if not att:
                    return self.send_json({"error": "Attempt not found"}, 404)
                p = next((x for x in DB["papers"] if x["id"] == att["paper_id"]), None)
                if att["status"] == "submitted":
                    return self.send_json({"ok": True, "submitted": True})
                att["answers"] = data.get("answers", att["answers"])
                att["marked"] = data.get("marked", att["marked"])
                att["status"] = "submitted"
                att["submitted_at"] = int(time.time())
                recompute_attempt(att, p)
                save_db(DB)
                return self.send_json({"ok": True, "submitted": True})

        return self.send_json({"error": "Not found"}, 404)

    def admin_action(self, path, data):
        if path == "/api/admin/add-student":
            name = (data.get("name") or "").strip()
            stream = data.get("stream") if data.get("stream") in ("Science", "Commerce") else "Science"
            if not name:
                return self.send_json({"error": "Student name required"}, 400)
            prefix = "SCI" if stream == "Science" else "COM"
            DB["counters"][prefix] = DB["counters"].get(prefix, 0) + 1
            login_id = f"{prefix}{DB['counters'][prefix]:03d}"
            while any(s["login_id"] == login_id for s in DB["students"]):
                DB["counters"][prefix] += 1
                login_id = f"{prefix}{DB['counters'][prefix]:03d}"
            stu = {"id": "s_" + secrets.token_hex(6), "login_id": login_id,
                   "password": gen_password(), "name": name, "stream": stream,
                   "subject_class": (data.get("subject_class") or f"12th {stream}").strip(),
                   "roll_no": data.get("roll_no") or None}
            DB["students"].append(stu)
            save_db(DB)
            return self.send_json({"student": stu})

        if path == "/api/admin/add-students-bulk":
            # one per line: Name | Science/Commerce | Class(optional)
            added = []
            for line in (data.get("text") or "").splitlines():
                parts = [x.strip() for x in line.split("|")]
                if not parts or not parts[0]:
                    continue
                stream = parts[1].title() if len(parts) > 1 and parts[1].title() in ("Science", "Commerce") else "Science"
                prefix = "SCI" if stream == "Science" else "COM"
                DB["counters"][prefix] = DB["counters"].get(prefix, 0) + 1
                login_id = f"{prefix}{DB['counters'][prefix]:03d}"
                while any(s["login_id"] == login_id for s in DB["students"]):
                    DB["counters"][prefix] += 1
                    login_id = f"{prefix}{DB['counters'][prefix]:03d}"
                stu = {"id": "s_" + secrets.token_hex(6), "login_id": login_id,
                       "password": gen_password(), "name": parts[0], "stream": stream,
                       "subject_class": parts[2] if len(parts) > 2 and parts[2] else f"12th {stream}"}
                DB["students"].append(stu)
                added.append(stu)
            save_db(DB)
            return self.send_json({"added": added})

        if path == "/api/admin/delete-student":
            DB["students"] = [s for s in DB["students"] if s["id"] != data.get("student_id")]
            DB["attempts"] = [a for a in DB["attempts"] if a["student_id"] != data.get("student_id")]
            save_db(DB)
            return self.send_json({"ok": True})

        if path == "/api/admin/reset-password":
            stu = next((s for s in DB["students"] if s["id"] == data.get("student_id")), None)
            if not stu: return self.send_json({"error": "Student not found"}, 404)
            stu["password"] = gen_password()
            save_db(DB)
            return self.send_json({"student": stu})

        if path == "/api/admin/save-paper":
            p = data.get("paper") or {}
            title = (p.get("title") or "").strip()
            if not title:
                return self.send_json({"error": "Paper title required"}, 400)
            questions = []
            for q in p.get("questions", []):
                if not (q.get("text") or "").strip():
                    continue
                qtype = q.get("type") if q.get("type") in \
                    ("mcq", "truefalse", "multi", "fill", "match", "brief", "program") else "mcq"
                opts = [str(o).strip() for o in q.get("options", [])]
                if qtype in ("mcq", "truefalse", "multi", "match"):
                    opts = [o for o in opts if o]
                    if len(opts) < 2:
                        continue
                else:
                    opts = []
                correct = q.get("correct", 0)
                if qtype in ("multi", "match"):
                    correct = [int(c) for c in (correct or [])]
                elif qtype in ("mcq", "truefalse"):
                    correct = max(0, min(int(correct or 0), len(opts) - 1))
                else:
                    correct = 0
                nq = {"section": (q.get("section") or "Section A - MCQ").strip(),
                      "text": q["text"].strip(), "type": qtype, "options": opts,
                      "correct": correct, "marks": float(q.get("marks", 1) or 1)}
                for k in ("answer_text", "model_answer", "pairs_left",
                          "choice_group", "choice_limit"):
                    if q.get(k) not in (None, "", []):
                        nq[k] = q[k]
                questions.append(nq)
            existing = next((x for x in DB["papers"] if x["id"] == p.get("id")), None)
            paper = {"id": p.get("id") or "p_" + secrets.token_hex(6), "title": title,
                     "stream": p.get("stream") if p.get("stream") in ("Science", "Commerce", "Both") else "Both",
                     "subject": (p.get("subject") or "").strip(),
                     "duration_min": int(p.get("duration_min") or 60),
                     "published": bool(p.get("published")),
                     "instructions": (p.get("instructions") or "").strip(),
                     "questions": questions}
            if existing:
                existing.update(paper)
            else:
                DB["papers"].append(paper)
            save_db(DB)
            return self.send_json({"paper": public_paper(paper)})

        if path == "/api/admin/settings":
            st = DB.setdefault("settings", dict(DEFAULT_SETTINGS))
            for k in ("school_name", "exam_name", "exam_date"):
                v = (data.get(k) or "").strip()
                if v:
                    st[k] = v
            save_db(DB)
            return self.send_json({"settings": st})

        if path in ("/api/admin/marks", "/api/admin/manual-marks"):
            att = next((a for a in DB["attempts"] if a["id"] == data.get("attempt_id")), None)
            if not att: return self.send_json({"error": "Attempt not found"}, 404)
            p = next((x for x in DB["papers"] if x["id"] == att["paper_id"]), None)
            recompute_attempt(att, p)
            teacher = dict(att.get("teacher_marks") or {})
            audit = att.setdefault("marks_audit", [])
            for k, v in (data.get("marks") or {}).items():
                k = str(k)
                old = teacher.get(k, att["auto_marks"].get(k))
                if v is None or v == "":
                    teacher.pop(k, None)
                    new = att["auto_marks"].get(k)
                else:
                    try:
                        new = max(0.0, min(float(v), float(p["questions"][int(k)].get("marks", 1))))
                    except (TypeError, ValueError, IndexError):
                        continue
                    teacher[k] = new
                if old != new:
                    audit.append({"question": int(k) + 1, "auto": att["auto_marks"].get(k),
                                  "old": old, "new": new, "at": int(time.time())})
            att["teacher_marks"] = teacher
            if data.get("reviewed"):
                att["teacher_reviewed"] = True
            recompute_attempt(att, p)
            save_db(DB)
            return self.send_json({"score": att["score"], "total": att["total"],
                                   "auto_score": att["auto_score"],
                                   "objective_score": att["objective_score"],
                                   "manual_score": att["manual_score"],
                                   "teacher_changed": att["teacher_changed"],
                                   "pending_manual": att["pending_manual"]})

        if path == "/api/admin/delete-paper":
            DB["papers"] = [p for p in DB["papers"] if p["id"] != data.get("paper_id")]
            DB["attempts"] = [a for a in DB["attempts"] if a["paper_id"] != data.get("paper_id")]
            save_db(DB)
            return self.send_json({"ok": True})

        if path == "/api/admin/toggle-publish":
            p = next((x for x in DB["papers"] if x["id"] == data.get("paper_id")), None)
            if not p: return self.send_json({"error": "Paper not found"}, 404)
            p["published"] = not p.get("published")
            save_db(DB)
            return self.send_json({"published": p["published"]})

        if path == "/api/admin/reset-attempt":
            DB["attempts"] = [a for a in DB["attempts"] if a["id"] != data.get("attempt_id")]
            save_db(DB)
            return self.send_json({"ok": True})

        if path == "/api/admin/delete-sample":
            DB["students"] = [s for s in DB["students"] if not s.get("sample")]
            DB["papers"] = [p for p in DB["papers"] if not p.get("sample")]
            sids = {s["id"] for s in DB["students"]}
            pids = {p["id"] for p in DB["papers"]}
            DB["attempts"] = [a for a in DB["attempts"]
                              if a["student_id"] in sids and a["paper_id"] in pids]
            save_db(DB)
            return self.send_json({"ok": True})

        return self.send_json({"error": "Not found"}, 404)

def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

if __name__ == "__main__":
    print("=" * 60)
    print("  12th HSC CBT Exam System chal raha hai")
    print(f"  Is PC par kholo:      http://localhost:{PORT}")
    print(f"  Dusre PC (same Wi-Fi/lab) par kholo:  http://{lan_ip()}:{PORT}")
    print("  Admin login:  admin / admin")
    print("  Band karne ke liye is window mein Ctrl+C dabao")
    print("=" * 60)
    try:
        webbrowser.open(f"http://localhost:{PORT}")
    except Exception:
        pass
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
