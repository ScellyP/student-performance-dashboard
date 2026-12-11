package edu.studentdashboard;

import java.util.*;

/** Small helpers for safely reading values out of the flexible JSON data. */
public class DataUtil {

    static List<Map<String, Object>> mapList(Object value) {
        List<Map<String, Object>> result = new ArrayList<>();
        if (value instanceof List<?> list)
            for (Object item : list)
                if (item instanceof Map<?, ?> map)
                    result.add(objectMap(map));
        return result;
    }

    static Map<String, Object> objectMap(Object value) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (value instanceof Map<?, ?> map)
            map.forEach((key, item) -> result.put(String.valueOf(key), item));
        return result;
    }

    static String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    static double number(Object value, double fallback) {
        return value instanceof Number number ? number.doubleValue() : fallback;
    }
}
