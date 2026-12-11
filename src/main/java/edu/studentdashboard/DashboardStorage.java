package edu.studentdashboard;

import java.nio.file.*;

/** Reads and writes values from the dashboard and computes the data and later saves it as a text */
public class DashboardStorage {
    private final Path stateFile;

    public DashboardStorage() throws Exception {
        this(Path.of("data", "student-dashboard.json"));
    }

    public DashboardStorage(Path file) throws Exception {
        Path folder = file.getParent();
        if (folder != null) {
            Files.createDirectories(folder);
        }
        stateFile = file;
    }

    public String read() throws Exception {
        if (!Files.exists(stateFile)) {
            System.out.println("No saved dashboard file found: " + stateFile);
            return null;
        }
        System.out.println("Reading dashboard data from: " + stateFile);
        return Files.readString(stateFile);
    }

    public void save(String rawJson) throws Exception {
        Files.writeString(stateFile, rawJson);
        System.out.println("Saved dashboard data to: " + stateFile);
    }

    public void backup(String fileName, String rawText) throws Exception {
        Path backupFile = stateFile.getParent().resolve(fileName);
        if (!Files.exists(backupFile)) {
            Files.writeString(backupFile, rawText);
        }
    }
}
