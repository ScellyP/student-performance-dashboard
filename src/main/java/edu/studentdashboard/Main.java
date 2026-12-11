package edu.studentdashboard;

import io.javalin.Javalin;
import static io.javalin.apibuilder.ApiBuilder.*;
import java.nio.file.*;
import java.util.*;

/** Starts the web application and connects the browser to the dashboard service. */
public class Main {
    public static void main(String[] args) throws Exception {
        boolean fileGiven = args.length > 0;
        Path dataFile = fileGiven ? Path.of(args[0]) : Path.of("data", "student-dashboard.json");

        if (fileGiven && !Files.exists(dataFile)) {
            System.out.println("File not found: " + dataFile);
            return;
        }

        DashboardStorage storage = new DashboardStorage(dataFile);
        DashboardService dashboard = new DashboardService(storage);

        int port = Integer.getInteger("dashboard.port", 7070);
        Javalin app = Javalin.create(config -> {
            config.staticFiles.add("/public");
            config.routes.apiBuilder(() -> {
                get("/api/state", context -> context.json(dashboard.getState()));
                put("/api/state", context -> {
                    try {
                        context.json(dashboard.updateState(context.body()));
                    } catch (IllegalArgumentException error) {
                        context.status(400).json(Map.of("error", error.getMessage()));
                    }
                });
                get("/api/summary", context -> {
                    String periodId = context.queryParam("periodId");
                    context.json(dashboard.getSummary(periodId));
                });
                get("/api/syllabus", context -> {
                    try {
                        String branch = context.queryParam("branch");
                        String semester = context.queryParam("semester");
                        context.json(SyllabusCatalog.getTemplate(branch, semester));
                    } catch (IllegalArgumentException error) {
                        context.status(400).json(Map.of("error", error.getMessage()));
                    }
                });
            });
        });

        app.start(port);
        System.out.println("Student Dashboard is running at http://localhost:" + port);
        System.out.println("Dashboard data is saved in: " + dataFile.toAbsolutePath());
    }

}
