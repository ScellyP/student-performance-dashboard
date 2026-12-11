# Student Performance Dashboard

Java (Javalin) backend + a plain HTML/CSS/JS frontend. Track marks, GPA, CIA predictions and attendance per study period.

## Run

```
mvn compile exec:java
```

Open http://localhost:7070. Use another port with `mvn compile exec:java -Ddashboard.port=8080`.
(`compile` matters: it copies the updated frontend files into `target/classes`.)

## Multiple users

Many people can use the dashboard at the same time. Each person creates an account (username + password) on the first screen and gets their own private data; nobody sees anyone else's marks.

- Accounts are stored in `data/users.txt` (passwords are salted PBKDF2 hashes, never plain text).
- Each user's dashboard is saved to `data/users/<id>.json`.
- The **first** account you create starts with a copy of your existing `data/student-dashboard.json`, so earlier data is kept. Pass a different old file as the first argument to import that one instead.
- Use another data folder with `-Ddashboard.dataDir=/path/to/folder`.
- Sign-ins last 7 days and are kept in memory, so restarting the server signs everyone out (their data stays).
- To let others on your network use it, share `http://<your-ip>:7070`. Over the internet, put it behind HTTPS (a reverse proxy) so passwords aren't sent in plain text.

## Test

```
mvn test
```

## Pages

- **Dashboard** – GPA vs target, per-subject scores, what to work on, predicted marks for upcoming exams.
- **Marks** – one grid for every subject and exam; saves as you type.
- **Attendance** – classes or percentage, against the 75% line, with how many classes you can miss or must attend.
- **Setup** – periods, subjects, exams, CIA formulas, VTU 2025 course list.
- **Grade scale** – cut-offs, grade points, minimum GPA.
