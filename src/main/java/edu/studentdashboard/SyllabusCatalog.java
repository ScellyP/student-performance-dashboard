package edu.studentdashboard;

import static edu.studentdashboard.DataUtil.objectMap;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.util.Map;

/** Reads the checked VTU course list bundled with the application. */
public class SyllabusCatalog {
    private static final ObjectMapper JSON = new ObjectMapper();

    private SyllabusCatalog() {
    }

    public static Map<String, Object> getTemplate(String branch, String semester) {
        if (branch == null || semester == null) {
            throw new IllegalArgumentException("Choose a branch and semester.");
        }
        try (InputStream file = SyllabusCatalog.class.getResourceAsStream("/syllabus/vtu-2025.json")) {
            if (file == null) {
                throw new IllegalStateException("The VTU syllabus file is missing from the application.");
            }
            Map<String, Object> catalog = JSON.readValue(file, new TypeReference<Map<String, Object>>() {});
            Map<String, Object> branches = objectMap(catalog.get("branches"));
            Map<String, Object> selectedBranch = objectMap(branches.get(branch.toUpperCase()));
            if (selectedBranch.isEmpty()) {
                throw new IllegalArgumentException("Choose CSE, ECE, or AIML.");
            }
            Map<String, Object> semesters = objectMap(selectedBranch.get("semesters"));
            Map<String, Object> selectedSemester = objectMap(semesters.get(semester));
            if (selectedSemester.isEmpty()) {
                throw new IllegalArgumentException("Templates are currently available for semesters 3 and 4.");
            }
            return Map.of(
                    "branch", branch.toUpperCase(),
                    "semester", Integer.parseInt(semester),
                    "scheme", catalog.get("scheme"),
                    "effectiveFrom", catalog.get("effectiveFrom"),
                    "checkedOn", catalog.get("checkedOn"),
                    "sourceUrl", selectedBranch.get("sourceUrl"),
                    "courses", selectedSemester.get("courses"));
        } catch (IllegalArgumentException error) {
            throw error;
        } catch (Exception error) {
            throw new IllegalStateException("Could not read the VTU course list.", error);
        }
    }
}
