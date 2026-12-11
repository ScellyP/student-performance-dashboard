package edu.studentdashboard;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.concurrent.ConcurrentHashMap;

/** Remembers which browser (random token in a cookie) belongs to which user. Sessions live in memory. */
public class SessionManager {
    public static final long LIFETIME_MILLIS = 7L * 24 * 60 * 60 * 1000;

    private record Session(String userId, long expires) {
    }

    private final ConcurrentHashMap<String, Session> sessions = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();

    public String create(String userId) {
        purgeExpired();
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        sessions.put(token, new Session(userId, System.currentTimeMillis() + LIFETIME_MILLIS));
        return token;
    }

    /** The user id for this token, or null if it is missing, unknown or expired. */
    public String userId(String token) {
        if (token == null) {
            return null;
        }
        Session s = sessions.get(token);
        if (s == null) {
            return null;
        }
        if (s.expires() < System.currentTimeMillis()) {
            sessions.remove(token);
            return null;
        }
        return s.userId();
    }

    public void end(String token) {
        if (token != null) {
            sessions.remove(token);
        }
    }

    private void purgeExpired() {
        long now = System.currentTimeMillis();
        sessions.values().removeIf(s -> s.expires() < now);
    }
}
