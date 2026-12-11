package edu.studentdashboard;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;

/** Checks the GPA, CIA, grade and attendance calculators against hand-worked numbers. */
class CalculatorTest {

    private static Map<String, Object> grade(String name, double min, double points) {
        return Map.of("name", name, "minimumPercent", min, "gradePoints", points);
    }

    private static List<Map<String, Object>> scale() {
        return List.of(grade("O", 90, 10), grade("A+", 80, 9), grade("A", 70, 8), grade("B+", 60, 7),
                grade("B", 55, 6), grade("C", 50, 5), grade("P", 40, 4), grade("F", 0, 0));
    }

    private static Map<String, Object> exam(String id, String name, double max) {
        return Map.of("id", id, "name", name, "maxMarks", max, "date", "");
    }

    private static Map<String, Object> subject(String id, double credits, Double target, Map<String, Object> marks,
            List<String> examIds, String formulaId) {
        Map<String, Object> subject = new LinkedHashMap<>();
        subject.put("id", id);
        subject.put("name", id);
        subject.put("credits", credits);
        subject.put("desiredScore", target);
        subject.put("marks", marks);
        subject.put("examIds", examIds);
        subject.put("formulaId", formulaId);
        return subject;
    }

    @Test
    void gradeLookups() {
        assertEquals(9, GradeCalculator.gradePoint(85, scale()), 1e-9);
        assertEquals("A+", GradeCalculator.gradeName(85, scale()));
        assertEquals(80, GradeCalculator.minimumPercentForGrade(85, scale()), 1e-9);
        assertEquals(0, GradeCalculator.gradePoint(12, scale()), 1e-9);
        assertEquals(10, GradeCalculator.highestGradePoint(scale()), 1e-9);
    }

    @Test
    void gpaIsCreditWeighted() {
        List<Map<String, Object>> exams = List.of(exam("e1", "Finals", 100));
        var a = subject("a", 4, 80.0, Map.of("e1", 90.0), List.of("e1"), "");
        var b = subject("b", 2, 70.0, Map.of("e1", 55.0), List.of("e1"), "");
        var unmarked = subject("c", 3, null, Map.of(), List.of("e1"), "");
        // (10*4 + 6*2) / 6; the unmarked subject does not count.
        assertEquals(52.0 / 6, GpaCalculator.current(List.of(a, b, unmarked), exams, scale()), 1e-9);
        // (9*4 + 8*2) / 6; only subjects with a target count.
        assertEquals(52.0 / 6, GpaCalculator.desired(List.of(a, b, unmarked), scale()), 1e-9);
        assertEquals(0, GpaCalculator.current(List.of(unmarked), exams, scale()), 1e-9);
    }

    @Test
    void attendanceAveragesClassesAndPercentModes() {
        Map<String, Object> byClasses = new LinkedHashMap<>();
        byClasses.put("attendance", Map.of("mode", "classes", "attended", 18.0, "total", 20.0));
        Map<String, Object> byPercent = new LinkedHashMap<>();
        byPercent.put("attendance", Map.of("mode", "percent", "percent", 70.0));
        Map<String, Object> empty = new LinkedHashMap<>();
        assertEquals(80, AttendanceCalculator.average(List.of(byClasses, byPercent, empty)), 1e-9);
        assertTrue(AttendanceCalculator.hasData(List.of(byClasses)));
        assertFalse(AttendanceCalculator.hasData(List.of(empty)));
    }

    @Test
    void ciaRequiredMarksWhenOnlyTheFinalIsLeft() {
        List<Map<String, Object>> exams = List.of(exam("ia1", "IA 1", 50), exam("fin", "Finals", 100));
        Map<String, Object> formula = Map.of("id", "f", "name", "CIA", "finalMax", 50.0, "components",
                List.of(Map.of("examId", "ia1", "weight", 30.0), Map.of("examId", "fin", "weight", 70.0)));
        var s = subject("s", 4, 85.0, Map.of("ia1", 40.0), List.of("ia1", "fin"), "f");
        Map<String, Object> result = CiaCalculator.calculateCia(s, formula, exams, scale());
        // Known part: 30 * 80% = 24 of 100. To reach 85 the final must give (85 - 24) / 70 = 87.14%.
        assertEquals(87.14, (Double) result.get("requiredPercent"), 1e-9);
        assertEquals(Boolean.TRUE, result.get("possible"));
        assertNull(result.get("currentMark"));
        assertEquals("A+", result.get("desiredGradeName"));
        assertTrue(((List<?>) result.get("scenarios")).isEmpty());
    }

    @Test
    void ciaScenariosAssumeDifferentFinalScores() {
        List<Map<String, Object>> exams = List.of(exam("ia1", "IA 1", 50), exam("ia2", "IA 2", 50),
                exam("fin", "Finals", 100));
        Map<String, Object> formula = Map.of("id", "f", "name", "CIA", "finalMax", 50.0, "components",
                List.of(Map.of("examId", "ia1", "weight", 30.0), Map.of("examId", "ia2", "weight", 30.0),
                        Map.of("examId", "fin", "weight", 40.0)));
        var s = subject("s", 4, 85.0, Map.of("ia1", 40.0), List.of("ia1", "ia2", "fin"), "f");
        Map<String, Object> result = CiaCalculator.calculateCia(s, formula, exams, scale());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> scenarios = (List<Map<String, Object>>) result.get("scenarios");
        assertEquals(5, scenarios.size());
        // Grade A+ needs 80%. Finals at 100%: (80 - 24 - 40) / 30 = 53.33% of IA 2 (50) = 26.67, rounded up to 27.
        assertEquals(100.0, (Double) scenarios.get(0).get("finalPercent"), 1e-9);
        assertEquals(27.0, (Double) scenarios.get(0).get("marksRequired"), 1e-9);
        assertEquals(Boolean.TRUE, scenarios.get(0).get("possible"));
        // Finals at only 60% would need more than 100% in IA 2.
        assertEquals(60.0, (Double) scenarios.get(4).get("finalPercent"), 1e-9);
        assertEquals(Boolean.FALSE, scenarios.get(4).get("possible"));
    }

    @Test
    void ciaCurrentMarkWhenEveryPartIsScored() {
        List<Map<String, Object>> exams = List.of(exam("ia1", "IA 1", 50), exam("fin", "Finals", 100));
        Map<String, Object> formula = Map.of("id", "f", "name", "CIA", "finalMax", 50.0, "components",
                List.of(Map.of("examId", "ia1", "weight", 50.0), Map.of("examId", "fin", "weight", 50.0)));
        var s = subject("s", 4, 85.0, Map.of("ia1", 40.0, "fin", 60.0), List.of("ia1", "fin"), "f");
        Map<String, Object> result = CiaCalculator.calculateCia(s, formula, exams, scale());
        // (80% * 50 + 60% * 50) / 100 * 50 = 35.
        assertEquals(35.0, (Double) result.get("currentMark"), 1e-9);
        assertNull(result.get("requiredPercent"));
    }

    @Test
    void summaryCombinesTheCalculators() {
        List<Map<String, Object>> exams = List.of(exam("e1", "Finals", 100));
        var a = subject("a", 4, 80.0, Map.of("e1", 90.0), List.of("e1"), "");
        var b = subject("b", 2, null, Map.of(), List.of("e1"), "");
        Map<String, Object> period = Map.of("id", "p1", "name", "Sem 1", "maxCredits", 30.0, "subjects",
                List.of(a, b), "exams", exams, "formulas", List.of());
        Map<String, Object> state = Map.of("periods", List.of(period), "selectedPeriod", "p1", "minGpa", 7.5,
                "grades", scale());
        Map<String, Object> summary = Calculator.summary(state, null);
        assertEquals(10.0, (Double) summary.get("currentGpa"), 1e-9);
        assertEquals(9.0, (Double) summary.get("desiredGpa"), 1e-9);
        assertEquals(6.0, (Double) summary.get("credits"), 1e-9);
        assertEquals(30.0, (Double) summary.get("maxCredits"), 1e-9);
        assertEquals(2, summary.get("subjectCount"));
        assertEquals(Boolean.TRUE, summary.get("minimumSet"));
        assertEquals(Boolean.FALSE, summary.get("attendanceSet"));

        Map<String, Object> none = Calculator.summary(state, "does-not-exist");
        assertEquals(0, none.get("subjectCount"));
    }
}
