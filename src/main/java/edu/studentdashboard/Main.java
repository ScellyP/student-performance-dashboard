package edu.studentdashboard;

import io.javalin.Javalin;
import io.javalin.http.Context;
import static io.javalin.apibuilder.ApiBuilder.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.*;
import java.util.*;

/** Starts the web application: accounts, sessions, and one dashboard per signed-in user. */
public class Main {
    private static final String COOKIE = "sid";
    private static final ObjectMapper JSON = new ObjectMapper();

    public static void main(String[] args) throws Exception {
        Path dataFolder = Path.of(System.getProperty("dashboard.dataDir", "data"));

        // Optional first argument: an older single-user data file. The first account created
        // starts with a copy of it, so nothing saved before accounts existed is lost.
        Path legacyFile = args.length > 0 ? Path.of(args[0]) : dataFolder.resolve("student-dashboard.json");
        if (args.length > 0 && !Files.exists(legacyFile)) {
            System.out.println("File not found: " + legacyFile);
            return;
        }

        UserStore users = new UserStore(dataFolder.resolve("users.txt"));
        DashboardRegistry dashboards = new DashboardRegistry(dataFolder);
        SessionManager sessions = new SessionManager();

        int port = Integer.getInteger("dashboard.port", 7070);
        Javalin app = Javalin.create(config -> {
            config.staticFiles.add("/public");
            config.routes.apiBuilder(() -> {
                post("/api/auth/register", context -> {
                    try {
                        Map<?, ?> in = readBody(context);
                        boolean first = users.isEmpty();
                        UserStore.User user = users.register(str(in.get("username")), str(in.get("password")));
                        if (first && Files.exists(legacyFile)) {
                            dashboards.importFile(user.id(), legacyFile);
                        }
                        startSession(context, sessions, user);
                    } catch (IllegalArgumentException error) {
                        context.status(400).json(Map.of("error", error.getMessage()));
                    }
                });
                post("/api/auth/login", context -> {
                    try {
                        Map<?, ?> in = readBody(context);
                        UserStore.User user = users.login(str(in.get("username")), str(in.get("password")));
                        startSession(context, sessions, user);
                    } catch (IllegalArgumentException error) {
                        context.status(401).json(Map.of("error", error.getMessage()));
                    }
                });
                post("/api/auth/logout", context -> {
                    sessions.end(context.cookie(COOKIE));
                    context.header("Set-Cookie", COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
                    context.json(Map.of("ok", true));
                });
                get("/api/auth/me", context -> {
                    UserStore.User user = currentUser(context, sessions, users);
                    context.json(user == null ? Map.of("user", false) : Map.of("user", user.username()));
                });

                get("/api/state", context -> withDashboard(context, sessions, users, dashboards, dashboard ->
                        context.json(dashboard.getState())));
                put("/api/state", context -> withDashboard(context, sessions, users, dashboards, dashboard -> {
                    try {
                        context.json(dashboard.updateState(context.body()));
                    } catch (IllegalArgumentException error) {
                        context.status(400).json(Map.of("error", error.getMessage()));
                    }
                }));
                get("/api/summary", context -> withDashboard(context, sessions, users, dashboards, dashboard -> {
                    String periodId = context.queryParam("periodId");
                    context.json(dashboard.getSummary(periodId));
                }));
                get("/api/syllabus", context -> {
                    if (currentUser(context, sessions, users) == null) {
                        unauthorized(context);
                        return;
                    }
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
        System.out.println("Accounts and data are saved in: " + dataFolder.toAbsolutePath());
    }

    private interface DashboardAction {
        void run(DashboardService dashboard) throws Exception;
    }

    private static void withDashboard(Context context, SessionManager sessions, UserStore users,
            DashboardRegistry dashboards, DashboardAction action) throws Exception {
        UserStore.User user = currentUser(context, sessions, users);
        if (user == null) {
            unauthorized(context);
            return;
        }
        action.run(dashboards.forUser(user.id()));
    }

    private static UserStore.User currentUser(Context context, SessionManager sessions, UserStore users) {
        String userId = sessions.userId(context.cookie(COOKIE));
        return userId == null ? null : users.findById(userId).orElse(null);
    }

    private static void startSession(Context context, SessionManager sessions, UserStore.User user) {
        String token = sessions.create(user.id());
        boolean secure = "https".equals(context.scheme()) || "https".equals(context.header("X-Forwarded-Proto"));
        context.header("Set-Cookie", COOKIE + "=" + token + "; Path=/; Max-Age="
                + SessionManager.LIFETIME_MILLIS / 1000 + "; HttpOnly; SameSite=Lax" + (secure ? "; Secure" : ""));
        context.json(Map.of("user", user.username()));
    }

    private static void unauthorized(Context context) {
        context.status(401).json(Map.of("error", "Please sign in."));
    }

    private static Map<?, ?> readBody(Context context) {
        try {
            Map<?, ?> body = JSON.readValue(context.body(), Map.class);
            return body == null ? Map.of() : body;
        } catch (Exception error) {
            throw new IllegalArgumentException("Send a username and password.");
        }
    }

    private static String str(Object value) {
        return value == null ? "" : value.toString();
    }
}
