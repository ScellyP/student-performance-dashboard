# Student Performance Dashboard

A self-hosted web application for organizing and tracking academic performance across study periods and semesters. Built with Java, Javalin, and a vanilla HTML/CSS/JavaScript single-page interface, it brings marks, credit-weighted GPA, attendance, configurable examinations, weighted CIA formulas, grade scales, and VTU 2025 course templates together in one place.

> **Repository:** [ScellyP/student-performance-dashboard](https://github.com/ScellyP/student-performance-dashboard)

---

## Screenshots

### Sign in
Create an account or sign in to load your personal dashboard data.

![Student Performance Dashboard sign-in screen](screenshots/sign-in.webp)

### Dashboard
Review the selected study period's Current GPA, Desired GPA, Minimum GPA status, enrolled credits, attendance average, subject score bars, actionable suggestions, predicted exam targets, and subject progress cards.

![Dashboard overview](screenshots/dashboard.webp)

### Marks
Enter assessment marks in a spreadsheet-style grid with instant overall percentage and grade updates, automatic saving as you type, and `Enter`-key column navigation.

![Marks page](screenshots/marks.webp)

### Attendance
Track subject attendance by classes attended out of total classes held or by direct percentage, plotted against the 75% minimum attendance threshold.

![Attendance page](screenshots/attendance.webp)

### Setup — Subjects
Manage study periods and subjects with credits, target percentages, assigned CIA formulas, and per-exam inclusion toggles.

![Subject setup](screenshots/setup-subjects.webp)

### Setup — Examinations
Define examination names, maximum marks, and dates for each study period. Updating an exam's maximum rescales marks already entered for that exam.

![Examination setup](screenshots/setup-exams.webp)

### Grade scale
Customize grade bands, minimum score cutoffs, grade points, and an optional minimum required GPA on an interactive score-band strip.

![Grade scale](screenshots/grade-scale.webp)

### VTU course list
Browse the bundled VTU B.E. Scheme 2025 syllabus for **CSE**, **ECE**, and **AIML** (Semesters 3 and 4) and import individual courses or full semesters with their official credits.

![VTU course list](screenshots/vtu-course-list.webp)

---

## Features

- **Multi-user accounts and sessions** — Register and sign in with per-user salted PBKDF2-HMAC-SHA256 password hashing (210,000 iterations), automatic brute-force lockout after 5 failed login attempts, and 7-day HTTP-only session cookies.
- **Study-period management** — Organize subjects, exams, and formulas by semester or term with optional maximum credit limits.
- **Credit-weighted GPA & score tracking** — Automatically computes Current GPA from entered marks, Desired GPA from subject targets, and subject-level overall percentages.
- **Marks grid with auto-save** — Enter marks across configured assessments with live validation, auto-saving, and automatic rescaling when maximum marks are edited.
- **Attendance monitoring** — Record attendance either as `attended / total` classes or as a direct percentage, compared against the 75% VTU minimum threshold.
- **Weighted CIA formulas & what-if predictions** — Build weighted internal-assessment formulas scaled to a custom final maximum, calculate the score needed in remaining assessments to hit a target, and preview what-if scenarios across possible final exam scores (`100%`, `90%`, `80%`, `70%`, `60%`).
- **Custom grade scale** — Starts with a standard 10-point scale (`O` through `F`) that can be freely edited, alongside an optional minimum GPA benchmark.
- **Bundled VTU 2025 course catalog** — Preloaded course templates for VTU B.E. Scheme 2025 (Semesters 3 and 4 across CSE, ECE, and AIML) with course codes and credits.
- **Crash-safe file persistence** — Stores per-user dashboard state as formatted JSON using atomic temp-file replacement, with automatic migration and backup support for legacy single-user data files.

---

## Technology stack

- **Language & Build:** Java 17, Apache Maven (`pom.xml`)
- **Backend:** Javalin 7.3.0, Jackson Databind 2.20.1, SLF4J Simple 2.0.17
- **Frontend:** Vanilla HTML5, CSS3, and ES6+ JavaScript (served statically from `/public` with no build step)
- **Storage & Auth:** Local file storage (`data/users.txt` and `data/users/<user-id>.json`), PBKDF2-HMAC-SHA256 password hashing, and in-memory session tokens
- **Testing:** JUnit Jupiter 5.14.1

---

## Getting started

### Prerequisites

- **Java 17** or newer
- **Apache Maven 3.x**

### Run locally

1. Clone the repository:

   ```bash
   git clone https://github.com/ScellyP/student-performance-dashboard.git
   cd student-performance-dashboard
   ```

2. Start the application with Maven:

   ```bash
   mvn exec:java
   ```

3. Open your browser to [http://localhost:7070](http://localhost:7070).

### Configuration options

You can override the default port (`7070`), data directory (`data`), or pass a legacy single-user JSON file to import when the first account is registered:

```bash
mvn exec:java -Ddashboard.port=8080 -Ddashboard.dataDir=./my-data -Dexec.args="path/to/student-dashboard.json"
```

- `dashboard.port` — HTTP port to listen on (default: `7070`).
- `dashboard.dataDir` — Directory where `users.txt` and `users/<uuid>.json` are saved (default: `data`).
- First CLI argument (`-Dexec.args`) — Optional path to an existing single-user dashboard JSON file (defaults to `<dataDir>/student-dashboard.json`); imported automatically for the first registered user.

### Run tests

```bash
mvn test
```

---

## Project structure

```text
student-performance-dashboard/
├── pom.xml                                      # Maven configuration, dependencies, and plugins
├── screenshots/                                 # UI screenshots displayed in this README
└── src/
    ├── main/
    │   ├── java/edu/studentdashboard/
    │   │   ├── Main.java                        # Javalin server, static files, and /api/* routes
    │   │   ├── UserStore.java                   # Account registration, PBKDF2 hashing, and login lockout
    │   │   ├── SessionManager.java              # In-memory cookie session management
    │   │   ├── DashboardRegistry.java           # Per-user DashboardService instances and data isolation
    │   │   ├── DashboardService.java            # State loading, validation, schema migration, and saving
    │   │   ├── DashboardStorage.java            # Atomic JSON file reads, writes, and backups
    │   │   ├── Calculator.java                  # Aggregates dashboard summary metrics for a study period
    │   │   ├── ScoreCalculator.java             # Subject overall percentage calculations
    │   │   ├── GradeCalculator.java             # Grade band, grade name, and grade point lookups
    │   │   ├── GpaCalculator.java               # Credit-weighted current and desired GPA
    │   │   ├── CreditCalculator.java            # Total enrolled credit calculation
    │   │   ├── AttendanceCalculator.java        # Average attendance across class/percent modes
    │   │   ├── CiaCalculator.java               # Weighted CIA marks, targets, and what-if scenarios
    │   │   ├── SyllabusCatalog.java             # Loads bundled VTU 2025 branch/semester templates
    │   │   └── DataUtil.java                    # Null-safe JSON map/list/number helpers
    │   └── resources/
    │       ├── public/
    │       │   ├── index.html                   # Single-page application shell
    │       │   ├── app.js                       # Client state, live calculations, and UI views
    │       │   └── style.css                    # Dark-theme dashboard styling
    │       └── syllabus/
    │           └── vtu-2025.json                # VTU B.E. 2025 course catalog (CSE, ECE, AIML; Sem 3–4)
    └── test/
        └── java/edu/studentdashboard/
            ├── CalculatorTest.java              # Unit tests for GPA, CIA, grade, and attendance calculators
            └── UserStoreTest.java               # Unit tests for account persistence, lockout, and sessions
```

---

## API overview

All `/api/state`, `/api/summary`, and `/api/syllabus` endpoints require an authenticated `sid` session cookie.

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create a user account and start a session |
| `POST` | `/api/auth/login` | Authenticate an existing user and set session cookie |
| `POST` | `/api/auth/logout` | Invalidate the current session |
| `GET` | `/api/auth/me` | Return the signed-in username (or `false`) |
| `GET` | `/api/state` | Retrieve the signed-in user's saved dashboard state |
| `PUT` | `/api/state` | Validate and persist updated dashboard state |
| `GET` | `/api/summary?periodId=...` | Compute GPA, credits, attendance, and CIA summary |
| `GET` | `/api/syllabus?branch=...&semester=...` | Retrieve bundled VTU 2025 courses (`CSE`, `ECE`, `AIML`; semesters `3`, `4`) |

---

## Usage workflow

1. Start the server and create an account on the **Sign in** screen.
2. On first launch, either import courses from the **VTU 2025 course list** (`CSE`, `ECE`, or `AIML`, Semester `3` or `4`) or create a custom study period.
3. In **Setup**, add or edit subjects (credits, target percentage, exam applicability) and configure your examinations and optional CIA formulas.
4. In **Grade scale**, verify or customize grade cutoffs, grade points, and any minimum required GPA.
5. Enter scores in **Marks** and class counts or percentages in **Attendance**.
6. Use **Dashboard** to monitor GPA, credit progress, attendance warnings, required upcoming marks, and subject-by-subject status.

---

## Contributing

Contributions, suggestions, and bug reports are welcome. For larger changes, feel free to open an issue first to discuss the proposed change.
