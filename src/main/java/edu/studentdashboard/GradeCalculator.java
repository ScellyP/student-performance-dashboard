package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.*;
import java.util.*;

/** Grade-scale lookups: percent to grade points, grade name, and grade cutoffs. */
public class GradeCalculator {

    static String gradeName(double percent, List<Map<String, Object>> grades) {
        String bestName = "—";
        double bestCutoff = -1;
        for (Map<String, Object> grade : grades) {
            double cutoff = number(grade.get("minimumPercent"), 0);
            if (percent >= cutoff && cutoff > bestCutoff) {
                bestName = text(grade.get("name"));
                bestCutoff = cutoff;
            }
        }
        return bestName;
    }

    static double minimumPercentForGrade(double desiredPercent, List<Map<String, Object>> grades) {
        double bestCutoff = -1;
        for (Map<String, Object> grade : grades) {
            double cutoff = number(grade.get("minimumPercent"), 0);
            if (desiredPercent >= cutoff && cutoff > bestCutoff) {
                bestCutoff = cutoff;
            }
        }
        return bestCutoff < 0 ? desiredPercent : bestCutoff;
    }

    static double gradePoint(double percent, List<Map<String, Object>> grades) {
        double bestPoints = 0;
        double bestCutoff = -1;
        for (Map<String, Object> grade : grades) {
            double cutoff = number(grade.get("minimumPercent"), 0);
            if (percent >= cutoff && cutoff > bestCutoff) {
                bestCutoff = cutoff;
                bestPoints = number(grade.get("gradePoints"), 0);
            }
        }
        return bestPoints;
    }

    static double highestGradePoint(List<Map<String, Object>> gradeList) {
        double highest = 0;
        for (Map<String, Object> grade : gradeList) {
            double points = number(grade.get("gradePoints"), 0);
            if (points > highest) {
                highest = points;
            }
        }
        return highest;
    }
}
