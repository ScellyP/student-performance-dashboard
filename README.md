# Student Performance Dashboard

Java (Javalin) backend + a plain HTML/CSS/JS frontend. Track marks, GPA, CIA predictions and attendance per study period.

## Run

```
mvn compile exec:java
```

Open http://localhost:7070. Use another port with `mvn compile exec:java -Ddashboard.port=8080`.
(`compile` matters: it copies the updated frontend files into `target/classes`.)

Data is saved to `data/student-dashboard.json`. Pass a different file as the first argument to use it instead.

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
