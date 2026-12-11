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

    /** Writes to a temp file first, then swaps it in, so a crash never leaves a half-written file. */
    public void save(String rawJson) throws Exception {
        Path tmp = stateFile.resolveSibling(stateFile.getFileName() + ".tmp");
        Files.writeString(tmp, rawJson);
        try {
            Files.move(tmp, stateFile, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(tmp, stateFile, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    public void backup(String fileName, String rawText) throws Exception {
        Path backupFile = stateFile.getParent().resolve(fileName);
        if (!Files.exists(backupFile)) {
            Files.writeString(backupFile, rawText);
        }
    }
}
