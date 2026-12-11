package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.*;
import static edu.studentdashboard.GradeCalculator.*;
import java.util.*;

/** CIA (internal assessment) marks, required marks, and what-if scenarios. */
public class CiaCalculator {

    /** Calculates a CIA result for every subject that has a formula assigned. */
    static List<Map<String, Object>> results(List<Map<String, Object>> subjects,
            List<Map<String, Object>> formulas, List<Map<String, Object>> exams, List<Map<String, Object>> grades) {
        List<Map<String, Object>> ciaResults = new ArrayList<>();
        for (Map<String, Object> subject : subjects) {
            Map<String, Object> formula = null;
            for (Map<String, Object> item : formulas) {
                if (text(item.get("id")).equals(text(subject.get("formulaId")))) {
                    formula = item;
                    break;
                }
            }
            if (formula != null)
                ciaResults.add(calculateCia(subject, formula, exams, grades));
        }
        return ciaResults;
    }

    static Map<String, Object> calculateCia(Map<String, Object> subject, Map<String, Object> formula,
            List<Map<String, Object>> exams, List<Map<String, Object>> grades) {
        Map<String, Object> marks = objectMap(subject.get("marks"));
        Set<String> included = new HashSet<>();
        Object rawIds = subject.get("examIds");
        if (rawIds instanceof List<?> ids)
            for (Object id : ids)
                included.add(text(id));
        else
            for (Map<String, Object> exam : exams)
                included.add(text(exam.get("id")));
        Map<String, Map<String, Object>> examsById = new HashMap<>();
        for (Map<String, Object> exam : exams)
            examsById.put(text(exam.get("id")), exam);
        double totalWeight = 0, knownContribution = 0, knownWeight = 0, missingWeight = 0;
        List<Map<String, Object>> missingExams = new ArrayList<>();
        List<Map<String, Object>> formulaExams = new ArrayList<>();
        for (Map<String, Object> part : mapList(formula.get("components"))) {
            String examId = text(part.get("examId"));
            if (!included.contains(examId))
                continue;
            Map<String, Object> exam = examsById.get(examId);
            if (exam == null)
                continue;
            double weight = number(part.get("weight"), 0), max = number(exam.get("maxMarks"), 0);
            if (weight <= 0 || max <= 0)
                continue;
            totalWeight += weight;
            Object mark = marks.get(examId);
            Map<String, Object> formulaExam = new LinkedHashMap<>();
            formulaExam.put("examId", examId);
            formulaExam.put("examName", text(exam.get("name")));
            formulaExam.put("weight", weight);
            formulaExam.put("maxMarks", max);
            if (mark instanceof Number value) {
                double scorePercent = value.doubleValue() / max * 100;
                formulaExam.put("scorePercent", scorePercent);
                knownContribution += weight * scorePercent / 100;
                knownWeight += weight;
            } else {
                formulaExam.put("scorePercent", null);
                missingWeight += weight;
                missingExams.add(Map.of("examId", examId, "examName", text(exam.get("name")), "weight", weight,
                        "maxMarks", max));
            }
            formulaExams.add(formulaExam);
        }
        double finalMax = number(formula.get("finalMax"), 0);
        Double currentMark = totalWeight == 0 || missingWeight > 0 ? null : knownContribution / totalWeight * finalMax;
        Double requiredPercent = null;
        List<Map<String, Object>> predictions = new ArrayList<>();
        List<Map<String, Object>> scenarios = new ArrayList<>();
        Object desiredValue = subject.get("desiredScore");
        if (desiredValue instanceof Number target && missingWeight > 0 && totalWeight > 0) {
            requiredPercent = (target.doubleValue() / 100 * totalWeight - knownContribution) / missingWeight * 100;
            for (Map<String, Object> missing : missingExams) {
                double marksRequired = requiredPercent <= 0 ? 0
                        : requiredPercent / 100 * number(missing.get("maxMarks"), 0);
                predictions.add(Map.of("examName", text(missing.get("examName")), "maxMarks",
                        number(missing.get("maxMarks"), 0), "marksRequired",
                        Math.round(marksRequired * 100.0) / 100.0));
            }
            List<Map<String, Object>> unscoredNonFinal = new ArrayList<>();
            Map<String, Object> finalExam = null;
            for (Map<String, Object> item : formulaExams) {
                String examName = text(item.get("examName")).toLowerCase(Locale.ROOT);
                if (examName.contains("final")) {
                    if (finalExam == null) {
                        finalExam = item;
                    }
                } else if (item.get("scorePercent") == null) {
                    unscoredNonFinal.add(item);
                }
            }
            if (finalExam == null && formulaExams.size() > 1)
                finalExam = formulaExams.get(formulaExams.size() - 1);
            if (finalExam != null && finalExam.get("scorePercent") == null && !unscoredNonFinal.isEmpty()) {
                double desiredGradePercent = minimumPercentForGrade(target.doubleValue(), grades);
                double otherMissingWeight = 0;
                for (Map<String, Object> item : unscoredNonFinal) {
                    otherMissingWeight += number(item.get("weight"), 0);
                }
                double targetExamMax = number(unscoredNonFinal.get(0).get("maxMarks"), 0);
                for (double finalPercent : new double[] { 100, 90, 80, 70, 60 }) {
                    double neededPercent = (desiredGradePercent / 100 * totalWeight - knownContribution
                            - number(finalExam.get("weight"), 0) * finalPercent / 100) / otherMissingWeight * 100;
                    double rawMarks = neededPercent <= 0 ? 0 : neededPercent / 100 * targetExamMax;
                    double roundedMarks = Math.ceil(rawMarks - 1e-9);
                    Map<String, Object> scenario = new LinkedHashMap<>();
                    scenario.put("finalExamName", text(finalExam.get("examName")));
                    scenario.put("finalPercent", finalPercent);
                    scenario.put("targetExamName", text(unscoredNonFinal.get(0).get("examName")));
                    scenario.put("targetExamMax", targetExamMax);
                    scenario.put("possible", neededPercent <= 100);
                    scenario.put("marksRequired", Math.round(roundedMarks * 100.0) / 100.0);
                    scenarios.add(scenario);
                }
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("subjectId", text(subject.get("id")));
        result.put("subjectName", text(subject.get("name")));
        result.put("formulaName", text(formula.get("name")));
        result.put("finalMax", finalMax);
        result.put("currentMark", currentMark == null ? null : Math.round(currentMark * 100.0) / 100.0);
        result.put("currentPercent",
                knownWeight == 0 ? null : Math.round(knownContribution / knownWeight * 10000.0) / 100.0);
        result.put("requiredPercent", requiredPercent == null ? null : Math.round(requiredPercent * 100.0) / 100.0);
        result.put("desiredGradeName", desiredValue instanceof Number target ? gradeName(target.doubleValue(), grades) : "");
        result.put("desiredGradePoint", desiredValue instanceof Number target ? gradePoint(target.doubleValue(), grades) : 0);
        result.put("possible", requiredPercent != null && requiredPercent <= 100);
        result.put("predictions", predictions);
        result.put("scenarios", scenarios);
        return result;
    }
}
