package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.*;
import static edu.studentdashboard.GradeCalculator.highestGradePoint;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.util.*;

/** Handles dashboard data, loading, saving, and validation. Calculations live in {@link Calculator}. */
public class DashboardService {
    private static final ObjectMapper JSON = new ObjectMapper();
    private final DashboardStorage storage;
    private Map<String, Object> state;

    public DashboardService(DashboardStorage fileStorage) throws Exception {
        storage = fileStorage;
        state = loadState();
    }

    public synchronized Map<String, Object> getState() {
        return state;
    }

    public synchronized Map<String, Object> updateState(String rawJson) throws Exception {
        Map<String, Object> incoming = JSON.readValue(rawJson, new TypeReference<Map<String, Object>>() {
        });
        state = validateState(incoming);
        saveState(state);
        return state;
    }

    public synchronized Map<String, Object> getSummary(String periodId) {
        return Calculator.summary(state, periodId);
    }

    private Map<String, Object> loadState() throws Exception {
        String savedJson = storage.read();
        if (savedJson == null || savedJson.isBlank()) {
            Map<String, Object> fresh = defaults();
            saveState(fresh);
            return fresh;
        }

        Map<String, Object> saved = JSON.readValue(savedJson, new TypeReference<Map<String, Object>>() {
        });
        if (!saved.containsKey("periods")) {
            storage.backup("previous-dashboard-backup.json", savedJson);
            Map<String, Object> fresh = defaults();
            List<Map<String, Object>> oldGrades = mapList(saved.get("grades"));
            if (!oldGrades.isEmpty()) {
                List<Map<String, Object>> converted = new ArrayList<>();
                for (Map<String, Object> old : oldGrades) {
                    Map<String, Object> grade = new LinkedHashMap<>();
                    grade.put("name", text(old.get("grade")));
                    grade.put("minimumPercent", number(old.get("min"), 0));
                    grade.put("gradePoints", number(old.get("gp"), 0));
                    converted.add(grade);
                }
                fresh.put("grades", converted);
            }
            saveState(fresh);
            return fresh;
        }

        if (mapList(saved.get("grades")).isEmpty()) {
            storage.backup("pre-dashboard-upgrade-backup.json", savedJson);
            saved = migratePrototypeState(saved);
        }

        Map<String, Object> cleanState = validateState(saved);
        saveState(cleanState);
        return cleanState;
    }

    private void saveState(Map<String, Object> data) throws Exception {
        String readableJson = JSON.writerWithDefaultPrettyPrinter().writeValueAsString(data);
        storage.save(readableJson);
    }

    private Map<String, Object> migratePrototypeState(Map<String, Object> saved) {
        Map<String, Object> migrated = defaults();
        migrated.put("periods", new ArrayList<Map<String, Object>>());
        migrated.put("minGpa", number(saved.get("minGpa"), 0));

        List<Map<String, Object>> periods = new ArrayList<>();
        for (Map<String, Object> oldPeriod : mapList(saved.get("periods"))) {
            Map<String, Object> period = new LinkedHashMap<>(oldPeriod);
            period.putIfAbsent("id", UUID.randomUUID().toString());
            if (!period.containsKey("maxCredits")) {
                period.put("maxCredits", number(period.get("maximumCredits"), 0));
            }

            List<Map<String, Object>> exams = mapList(period.get("exams"));
            period.put("exams", exams);
            period.putIfAbsent("formulas", new ArrayList<>());

            List<Map<String, Object>> subjects = new ArrayList<>();
            for (Map<String, Object> oldSubject : mapList(period.get("subjects"))) {
                Map<String, Object> subject = new LinkedHashMap<>(oldSubject);
                subject.putIfAbsent("id", UUID.randomUUID().toString());
                subject.putIfAbsent("marks", new LinkedHashMap<>());
                if (!subject.containsKey("attendance")) {
                    Map<String, Object> attendance = new LinkedHashMap<>();
                    attendance.put("mode", "classes");
                    attendance.put("attended", null);
                    attendance.put("total", null);
                    attendance.put("percent", null);
                    subject.put("attendance", attendance);
                }
                if (!subject.containsKey("examIds")) {
                    List<String> examIds = new ArrayList<>();
                    for (Map<String, Object> exam : exams)
                        examIds.add(text(exam.get("id")));
                    subject.put("examIds", examIds);
                }
                subjects.add(subject);
            }
            period.put("subjects", subjects);
            periods.add(period);
        }
        migrated.put("periods", periods);

        String selected = text(saved.get("selectedPeriod"));
        boolean selectedExists = false;
        for (Map<String, Object> period : periods) {
            if (selected.equals(period.get("id"))) {
                selectedExists = true;
                break;
            }
        }
        migrated.put("selectedPeriod",
                selectedExists ? selected : periods.isEmpty() ? "" : text(periods.get(0).get("id")));
        return migrated;
    }

    private Map<String, Object> defaults() {
        List<Map<String, Object>> grades = new ArrayList<>();
        String[][] standard = { { "O", "90", "10" }, { "A+", "80", "9" }, { "A", "70", "8" }, { "B+", "60", "7" },
                { "B", "55", "6" }, { "C", "50", "5" }, { "P", "40", "4" }, { "F", "0", "0" } };
        for (String[] row : standard) {
            Map<String, Object> grade = new LinkedHashMap<>();
            grade.put("name", row[0]);
            grade.put("minimumPercent", Double.valueOf(row[1]));
            grade.put("gradePoints", Double.valueOf(row[2]));
            grades.add(grade);
        }
        Map<String, Object> fresh = new LinkedHashMap<>();
        fresh.put("version", 2);
        fresh.put("periods", new ArrayList<>());
        fresh.put("selectedPeriod", "");
        fresh.put("minGpa", 0.0);
        fresh.put("grades", grades);
        return fresh;
    }

    private Map<String, Object> validateState(Map<String, Object> input) {
        Map<String, Object> result = defaults();
        List<Map<String, Object>> incomingGrades = mapList(input.get("grades"));
        if (incomingGrades.isEmpty())
            throw new IllegalArgumentException("Keep at least one grade rule.");
        List<Map<String, Object>> cleanGrades = new ArrayList<>();
        for (Map<String, Object> grade : incomingGrades) {
            String name = text(grade.get("name"));
            double cutoff = number(grade.get("minimumPercent"), -1), points = number(grade.get("gradePoints"), -1);
            if (name.isBlank() || cutoff < 0 || cutoff > 100 || points < 0 || points > 100)
                throw new IllegalArgumentException(
                        "Grade rules need a name, a 0 to 100 cutoff, and non-negative grade points.");
            cleanGrades.add(Map.of("name", name, "minimumPercent", cutoff, "gradePoints", points));
        }
        result.put("grades", cleanGrades);
        double minGpa = number(input.get("minGpa"), 0);
        if (minGpa < 0 || minGpa > highestGradePoint(cleanGrades))
            throw new IllegalArgumentException("Minimum GPA must fit within your grade scale.");
        result.put("minGpa", minGpa);

        List<Map<String, Object>> cleanPeriods = new ArrayList<>();
        for (Map<String, Object> period : mapList(input.get("periods"))) {
            String id = text(period.get("id")), name = text(period.get("name"));
            if (id.isBlank() || name.isBlank())
                throw new IllegalArgumentException("Give every year or semester a name.");
            double maxCredits = number(period.get("maxCredits"), 0);
            if (maxCredits < 0 || maxCredits > 1000)
                throw new IllegalArgumentException("Maximum credits must be 0 or more.");

            List<Map<String, Object>> cleanExams = new ArrayList<>();
            Set<String> examIds = new HashSet<>();
            for (Map<String, Object> exam : mapList(period.get("exams"))) {
                String examId = text(exam.get("id")), examName = text(exam.get("name")), date = text(exam.get("date"));
                double maxMarks = number(exam.get("maxMarks"), 0);
                if (examId.isBlank() || !examIds.add(examId) || examName.isBlank() || maxMarks <= 0
                        || maxMarks > 100000)
                    throw new IllegalArgumentException(
                            "Each exam needs a unique name and a maximum mark greater than zero.");
                if (!date.isBlank())
                    try {
                        LocalDate.parse(date);
                    } catch (Exception error) {
                        throw new IllegalArgumentException("Enter a valid exam date.");
                    }
                cleanExams.add(Map.of("id", examId, "name", examName, "maxMarks", maxMarks, "date", date));
            }

            List<Map<String, Object>> cleanFormulas = new ArrayList<>();
            Set<String> formulaIds = new HashSet<>();
            for (Map<String, Object> formula : mapList(period.get("formulas"))) {
                String formulaId = text(formula.get("id")), formulaName = text(formula.get("name"));
                double finalMax = number(formula.get("finalMax"), 0);
                if (formulaId.isBlank() || !formulaIds.add(formulaId) || formulaName.isBlank() || finalMax <= 0
                        || finalMax > 100000)
                    throw new IllegalArgumentException(
                            "Give every CIA formula a name and a final maximum greater than zero.");
                List<Map<String, Object>> components = new ArrayList<>();
                Set<String> componentIds = new HashSet<>();
                for (Map<String, Object> component : mapList(formula.get("components"))) {
                    String examId = text(component.get("examId"));
                    double weight = number(component.get("weight"), 0);
                    if (!examIds.contains(examId) || !componentIds.add(examId) || weight <= 0 || weight > 10000)
                        throw new IllegalArgumentException(
                                "CIA formula parts must use an existing exam and a positive weight.");
                    components.add(Map.of("examId", examId, "weight", weight));
                }
                if (components.isEmpty())
                    throw new IllegalArgumentException("Add at least one exam to each CIA formula.");
                cleanFormulas.add(
                        Map.of("id", formulaId, "name", formulaName, "finalMax", finalMax, "components", components));
            }

            List<Map<String, Object>> cleanSubjects = new ArrayList<>();
            Set<String> subjectIds = new HashSet<>();
            for (Map<String, Object> subject : mapList(period.get("subjects"))) {
                String subjectId = text(subject.get("id")), subjectName = text(subject.get("name"));
                double credits = number(subject.get("credits"), 0);
                Object desiredValue = subject.get("desiredScore");
                double desired = desiredValue == null || text(desiredValue).isBlank() ? -1 : number(desiredValue, -1);
                if (subjectId.isBlank() || !subjectIds.add(subjectId) || subjectName.isBlank() || credits <= 0
                        || credits > 100 || desired < -1 || desired > 100)
                    throw new IllegalArgumentException(
                            "Each subject needs a name, credits, and an optional desired score from 0 to 100.");
                List<String> includedExams = new ArrayList<>();
                Object selectedExams = subject.get("examIds");
                if (selectedExams instanceof List<?> ids) {
                    for (Object examId : ids) {
                        String value = text(examId);
                        if (examIds.contains(value) && !includedExams.contains(value))
                            includedExams.add(value);
                    }
                } else {
                    for (Map<String, Object> exam : cleanExams)
                        includedExams.add(text(exam.get("id")));
                }
                Map<String, Object> entered = objectMap(subject.get("marks"));
                Map<String, Object> cleanMarks = new LinkedHashMap<>();
                for (Map<String, Object> exam : cleanExams) {
                    String examId = text(exam.get("id"));
                    if (!includedExams.contains(examId))
                        continue;
                    Object raw = entered.get(examId);
                    if (raw == null || text(raw).isBlank())
                        continue;
                    double mark = number(raw, -1), maxMarks = number(exam.get("maxMarks"), 0);
                    if (mark < 0 || mark > maxMarks)
                        throw new IllegalArgumentException(
                                subjectName + " marks must be between 0 and " + maxMarks + ".");
                    cleanMarks.put(examId, mark);
                }
                Map<String, Object> attendance = objectMap(subject.get("attendance"));
                String attendanceMode = "percent".equals(text(attendance.get("mode"))) ? "percent" : "classes";
                Object attendedValue = attendance.get("attended"), totalValue = attendance.get("total"),
                        percentValue = attendance.get("percent");
                double attended = attendedValue == null ? -1 : number(attendedValue, -2);
                double total = totalValue == null ? -1 : number(totalValue, -2);
                double attendancePercent = percentValue == null ? -1 : number(percentValue, -2);
                if ((attended < 0 && attended != -1) || (total < 0 && total != -1)
                        || (attended >= 0 && attended != Math.floor(attended))
                        || (total >= 0 && total != Math.floor(total)) || (total > 0 && attended > total)
                        || (total == 0 && attended > 0))
                    throw new IllegalArgumentException(
                            "Attendance classes must be whole numbers, and attended classes cannot exceed the total.");
                if ((attendancePercent < 0 && attendancePercent != -1) || attendancePercent > 100)
                    throw new IllegalArgumentException("Attendance percentage must be between 0 and 100.");
                Map<String, Object> cleanAttendance = new LinkedHashMap<>();
                cleanAttendance.put("mode", attendanceMode);
                cleanAttendance.put("attended", attended < 0 ? null : attended);
                cleanAttendance.put("total", total < 0 ? null : total);
                cleanAttendance.put("percent", attendancePercent < 0 ? null : attendancePercent);
                Map<String, Object> cleanSubject = new LinkedHashMap<>();
                cleanSubject.put("id", subjectId);
                cleanSubject.put("name", subjectName);
                String courseCode = text(subject.get("courseCode"));
                String syllabusScheme = text(subject.get("syllabusScheme"));
                if (!courseCode.isBlank()) {
                    cleanSubject.put("courseCode", courseCode);
                    cleanSubject.put("syllabusScheme", syllabusScheme);
                }
                cleanSubject.put("credits", credits);
                cleanSubject.put("desiredScore", desired < 0 ? null : desired);
                cleanSubject.put("marks", cleanMarks);
                cleanSubject.put("attendance", cleanAttendance);
                cleanSubject.put("examIds", includedExams);
                String formulaId = text(subject.get("formulaId"));
                cleanSubject.put("formulaId", formulaIds.contains(formulaId) ? formulaId : "");
                cleanSubjects.add(cleanSubject);
            }
            cleanPeriods.add(Map.of("id", id, "name", name, "maxCredits", maxCredits, "subjects", cleanSubjects,
                    "exams", cleanExams, "formulas", cleanFormulas));
        }
        result.put("periods", cleanPeriods);
        String selected = text(input.get("selectedPeriod"));
        boolean found = false;
        for (Map<String, Object> period : cleanPeriods) {
            if (selected.equals(period.get("id"))) {
                found = true;
                break;
            }
        }
        result.put("selectedPeriod", found ? selected : cleanPeriods.isEmpty() ? "" : cleanPeriods.get(0).get("id"));
        return result;
    }
}
