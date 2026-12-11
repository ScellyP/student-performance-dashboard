package edu.studentdashboard;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import java.util.regex.Pattern;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/**
 * Keeps the list of accounts (username, id, salted password hash) in a small text file.
 * Passwords are never stored: only a PBKDF2 hash with a per-user salt.
 */
public class UserStore {
    public record User(String id, String username) {
    }

    private record Entry(String id, String username, byte[] salt, byte[] hash) {
    }

    private static final Pattern USERNAME = Pattern.compile("[A-Za-z0-9_.-]{3,32}");
    private static final int ITERATIONS = 210_000;
    private static final int MIN_PASSWORD = 8;
    private static final int MAX_PASSWORD = 200;
    private static final long LOCK_MILLIS = 60_000;
    private static final int MAX_FAILURES = 5;

    private final Path file;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Entry> byName = new LinkedHashMap<>(); // key = lower-case username
    private final Map<String, long[]> failures = new HashMap<>(); // key -> {count, lockedUntil}
    private final byte[] dummySalt = new byte[16];

    public UserStore(Path file) throws Exception {
        this.file = file;
        if (file.getParent() != null) {
            Files.createDirectories(file.getParent());
        }
        random.nextBytes(dummySalt);
        if (Files.exists(file)) {
            for (String line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
                String[] p = line.split("\t");
                if (p.length != 4) {
                    continue;
                }
                Base64.Decoder dec = Base64.getDecoder();
                byName.put(p[1].toLowerCase(Locale.ROOT), new Entry(p[0], p[1], dec.decode(p[2]), dec.decode(p[3])));
            }
        }
    }

    public synchronized boolean isEmpty() {
        return byName.isEmpty();
    }

    public synchronized User register(String username, String password) throws Exception {
        username = username == null ? "" : username.trim();
        if (!USERNAME.matcher(username).matches()) {
            throw new IllegalArgumentException("Username must be 3–32 characters: letters, numbers, dot, dash or underscore.");
        }
        checkPassword(password);
        String key = username.toLowerCase(Locale.ROOT);
        if (byName.containsKey(key)) {
            throw new IllegalArgumentException("That username is already taken.");
        }
        byte[] salt = new byte[16];
        random.nextBytes(salt);
        Entry entry = new Entry(UUID.randomUUID().toString(), username, salt, hash(password, salt));
        byName.put(key, entry);
        try {
            persist();
        } catch (Exception error) {
            byName.remove(key);
            throw error;
        }
        return new User(entry.id(), entry.username());
    }

    /** Returns the user, or throws IllegalArgumentException with one generic message for any failure. */
    public User login(String username, String password) throws Exception {
        String key = username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
        Entry entry;
        synchronized (this) {
            long[] fail = failures.get(key);
            if (fail != null && fail[1] > System.currentTimeMillis()) {
                throw new IllegalArgumentException("Too many attempts. Try again in a minute.");
            }
            entry = byName.get(key);
        }
        byte[] salt = entry != null ? entry.salt() : dummySalt;
        byte[] actual = hash(password == null ? "" : password, salt); // slow work happens outside the lock
        boolean ok = entry != null && MessageDigest.isEqual(actual, entry.hash());
        synchronized (this) {
            if (ok) {
                failures.remove(key);
                return new User(entry.id(), entry.username());
            }
            long[] fail = failures.computeIfAbsent(key, k -> new long[2]);
            if (fail[1] != 0 && fail[1] <= System.currentTimeMillis()) {
                fail[0] = 0;
                fail[1] = 0;
            }
            if (++fail[0] >= MAX_FAILURES) {
                fail[0] = 0;
                fail[1] = System.currentTimeMillis() + LOCK_MILLIS;
            }
        }
        throw new IllegalArgumentException("Wrong username or password.");
    }

    public synchronized Optional<User> findById(String id) {
        for (Entry e : byName.values()) {
            if (e.id().equals(id)) {
                return Optional.of(new User(e.id(), e.username()));
            }
        }
        return Optional.empty();
    }

    private static void checkPassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD) {
            throw new IllegalArgumentException("Password must be at least " + MIN_PASSWORD + " characters.");
        }
        if (password.length() > MAX_PASSWORD) {
            throw new IllegalArgumentException("Password is too long.");
        }
    }

    private static byte[] hash(String password, byte[] salt) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, ITERATIONS, 256);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }

    private void persist() throws Exception {
        Base64.Encoder enc = Base64.getEncoder();
        List<String> lines = new ArrayList<>();
        for (Entry e : byName.values()) {
            lines.add(e.id() + "\t" + e.username() + "\t" + enc.encodeToString(e.salt()) + "\t" + enc.encodeToString(e.hash()));
        }
        Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
        Files.write(tmp, lines, StandardCharsets.UTF_8);
        try {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
