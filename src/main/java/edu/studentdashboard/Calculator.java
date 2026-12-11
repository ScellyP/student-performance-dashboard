package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.*;
import static edu.studentdashboard.GradeCalculator.*;
import java.util.*;

/** Builds the dashboard summary by combining the individual calculators. */
public class Calculator {

    public static Map<String, Object> summary(Map<String, Object> state, String requestedPeriod) {
        List<Map<String, Object>> grades = mapList(state.get("grades"));
        String periodId = requestedPeriod == null || requestedPeriod.isBlank() ? text(state.get("selectedPeriod"))
                : requestedPeriod;
        Map<String, Object> period = null;
        for (Map<String, Object> item : mapList(state.get("periods"))) {
            if (periodId.equals(item.get("id"))) {
                period = item;
                break;
            }
        }
        double maxGpa = highestGradePoint(grades);
        if (period == null) {
            Map<String, Object> emptySummary = new LinkedHashMap<>();
            emptySummary.put("currentGpa", 0);
            emptySummary.put("desiredGpa", 0);
            emptySummary.put("maxGpa", maxGpa);
            emptySummary.put("credits", 0);
            emptySummary.put("maxCredits", 0);
            emptySummary.put("subjectCount", 0);
            emptySummary.put("examCount", 0);
            emptySummary.put("attendanceAverage", 0);
            emptySummary.put("attendanceSet", false);
            emptySummary.put("minimumGpa", number(state.get("minGpa"), 0));
            emptySummary.put("minimumSet", number(state.get("minGpa"), 0) > 0);
            emptySummary.put("ciaResults", List.of());
            return emptySummary;
        }

        List<Map<String, Object>> subjects = mapList(period.get("subjects")), exams = mapList(period.get("exams"));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("currentGpa", GpaCalculator.current(subjects, exams, grades));
        result.put("desiredGpa", GpaCalculator.desired(subjects, grades));
        result.put("maxGpa", maxGpa);
        result.put("credits", CreditCalculator.total(subjects));
        result.put("maxCredits", number(period.get("maxCredits"), 0));
        result.put("subjectCount", subjects.size());
        result.put("examCount", exams.size());
        result.put("attendanceAverage", AttendanceCalculator.average(subjects));
        result.put("attendanceSet", AttendanceCalculator.hasData(subjects));
        result.put("minimumGpa", number(state.get("minGpa"), 0));
        result.put("minimumSet", number(state.get("minGpa"), 0) > 0);
        result.put("ciaResults",
                CiaCalculator.results(subjects, mapList(period.get("formulas")), exams, grades));
        return result;
    }
}
