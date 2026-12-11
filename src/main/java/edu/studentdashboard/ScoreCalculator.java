package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.*;
import java.util.*;

/** Works out a subject's overall percentage from the exam marks entered so far. */
public class ScoreCalculator {

    static Double scorePercent(Map<String, Object> subject, List<Map<String, Object>> exams) {
        Map<String, Object> marks = objectMap(subject.get("marks"));
        Set<String> included = new HashSet<>();
        Object rawExamIds = subject.get("examIds");
        if (rawExamIds instanceof List<?> ids)
            for (Object id : ids)
                included.add(text(id));
        else
            for (Map<String, Object> exam : exams)
                included.add(text(exam.get("id")));
        double earned = 0, possible = 0;
        for (Map<String, Object> exam : exams) {
            String examId = text(exam.get("id"));
            if (!included.contains(examId))
                continue;
            Object mark = marks.get(examId);
            if (mark != null) {
                earned += number(mark, 0);
                possible += number(exam.get("maxMarks"), 0);
            }
        }
        return possible == 0 ? null : earned / possible * 100;
    }
}
