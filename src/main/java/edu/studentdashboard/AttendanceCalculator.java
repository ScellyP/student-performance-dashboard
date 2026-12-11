package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.number;
import static edu.studentdashboard.DataUtil.objectMap;
import static edu.studentdashboard.DataUtil.text;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Attendance percentages, from either a classes count or a typed-in percentage. */
public class AttendanceCalculator {

    /** Average attendance across subjects that have attendance data, or 0 when none do. */
    static double average(List<Map<String, Object>> subjects) {
        List<Double> percents = percents(subjects);
        double total = 0;
        for (double percent : percents) {
            total += percent;
        }
        return percents.isEmpty() ? 0 : total / percents.size();
    }

    /** True when at least one subject has attendance data. */
    static boolean hasData(List<Map<String, Object>> subjects) {
        return !percents(subjects).isEmpty();
    }

    private static List<Double> percents(List<Map<String, Object>> subjects) {
        List<Double> result = new ArrayList<>();
        for (Map<String, Object> subject : subjects) {
            Map<String, Object> attendance = objectMap(subject.get("attendance"));
            Double attendancePercent = "percent".equals(text(attendance.get("mode")))
                    ? attendance.get("percent") instanceof Number value ? value.doubleValue() : null
                    : number(attendance.get("total"), 0) > 0
                            ? number(attendance.get("attended"), 0) / number(attendance.get("total"), 0) * 100
                            : null;
            if (attendancePercent != null) {
                result.add(attendancePercent);
            }
        }
        return result;
    }
}
