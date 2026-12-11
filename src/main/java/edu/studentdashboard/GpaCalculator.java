package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.number;
import static edu.studentdashboard.GradeCalculator.gradePoint;
import java.util.*;

/** Credit-weighted GPA calculations. */
public class GpaCalculator {

    /** GPA from the marks entered so far. Only subjects that have marks count. */
    static double current(List<Map<String, Object>> subjects, List<Map<String, Object>> exams,
            List<Map<String, Object>> grades) {
        double markedCredits = 0, actualPoints = 0;
        for (Map<String, Object> subject : subjects) {
            double courseCredits = number(subject.get("credits"), 0);
            Double percent = ScoreCalculator.scorePercent(subject, exams);
            if (percent != null) {
                actualPoints += gradePoint(percent, grades) * courseCredits;
                markedCredits += courseCredits;
            }
        }
        return markedCredits == 0 ? 0 : actualPoints / markedCredits;
    }

    /** GPA if every subject reaches its desired score. Only subjects with a desired score count. */
    static double desired(List<Map<String, Object>> subjects, List<Map<String, Object>> grades) {
        double desiredCredits = 0, desiredPoints = 0;
        for (Map<String, Object> subject : subjects) {
            double courseCredits = number(subject.get("credits"), 0);
            if (subject.get("desiredScore") instanceof Number desired) {
                desiredPoints += gradePoint(desired.doubleValue(), grades) * courseCredits;
                desiredCredits += courseCredits;
            }
        }
        return desiredCredits == 0 ? 0 : desiredPoints / desiredCredits;
    }
}
