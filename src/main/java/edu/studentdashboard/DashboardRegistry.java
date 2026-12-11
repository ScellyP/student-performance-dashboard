package edu.studentdashboard;

import java.nio.file.*;
import java.util.concurrent.ConcurrentHashMap;

/** One {@link DashboardService} (and one data file) per user, created on first use. */
public class DashboardRegistry {
    private final Path usersFolder;
    private final ConcurrentHashMap<String, DashboardService> services = new ConcurrentHashMap<>();

    public DashboardRegistry(Path dataFolder) throws Exception {
        usersFolder = dataFolder.resolve("users");
        Files.createDirectories(usersFolder);
    }

    public DashboardService forUser(String userId) {
        return services.computeIfAbsent(userId, id -> {
            try {
                return new DashboardService(new DashboardStorage(fileFor(id)));
            } catch (Exception error) {
                throw new IllegalStateException("Could not open dashboard data: " + error.getMessage(), error);
            }
        });
    }

    /** Gives a brand-new user an existing single-user data file as their starting data. */
    public void importFile(String userId, Path source) throws Exception {
        Path target = fileFor(userId);
        if (!Files.exists(target)) {
            Files.copy(source, target);
        }
    }

    private Path fileFor(String userId) {
        // ids are UUIDs we generated; refuse anything else so a path can never escape the folder
        if (!userId.matches("[0-9a-fA-F-]{36}")) {
            throw new IllegalArgumentException("Bad user id");
        }
        return usersFolder.resolve(userId + ".json");
    }
}
