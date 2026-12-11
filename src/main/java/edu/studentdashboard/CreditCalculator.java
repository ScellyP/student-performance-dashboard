package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.number;

import java.util.*;

/** Adds up subject credits. */
public class CreditCalculator {

    static double total(List<Map<String, Object>> subjects) {
        double credits = 0;
        for (Map<String, Object> subject : subjects) {
            credits += number(subject.get("credits"), 0);
        }
        return credits;
    }
}
