package edu.studentdashboard;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class UserStoreTest {
    @TempDir
    Path folder;

    @Test
    void registersAndLogsInCaseInsensitively() throws Exception {
        UserStore store = new UserStore(folder.resolve("users.txt"));
        UserStore.User alice = store.register("Alice", "password123");
        assertEquals(alice.id(), store.login("ALICE", "password123").id());
    }

    @Test
    void usersGetDifferentIdsAndDuplicatesAreRejected() throws Exception {
        UserStore store = new UserStore(folder.resolve("users.txt"));
        UserStore.User a = store.register("alice", "password123");
        UserStore.User b = store.register("bob", "password456");
        assertNotEquals(a.id(), b.id());
        assertThrows(IllegalArgumentException.class, () -> store.register("Alice", "password789"));
    }

    @Test
    void rejectsBadUsernamesAndShortPasswords() throws Exception {
        UserStore store = new UserStore(folder.resolve("users.txt"));
        assertThrows(IllegalArgumentException.class, () -> store.register("a b", "password123"));
        assertThrows(IllegalArgumentException.class, () -> store.register("carol", "short"));
    }

    @Test
    void wrongPasswordFailsAndRepeatedFailuresLockTheAccount() throws Exception {
        UserStore store = new UserStore(folder.resolve("users.txt"));
        store.register("alice", "password123");
        for (int i = 0; i < 5; i++) {
            assertThrows(IllegalArgumentException.class, () -> store.login("alice", "nope"));
        }
        assertThrows(IllegalArgumentException.class, () -> store.login("alice", "password123"));
    }

    @Test
    void accountsSurviveARestartWithoutStoringThePassword() throws Exception {
        Path file = folder.resolve("users.txt");
        new UserStore(file).register("alice", "password123");
        assertEquals("alice", new UserStore(file).login("alice", "password123").username());
        assertFalse(Files.readString(file).contains("password123"));
    }

    @Test
    void sessionsAreSeparatePerUserAndEndOnLogout() {
        SessionManager sessions = new SessionManager();
        String a = sessions.create("user-a");
        String b = sessions.create("user-b");
        assertEquals("user-a", sessions.userId(a));
        assertEquals("user-b", sessions.userId(b));
        assertNull(sessions.userId("unknown"));
        sessions.end(a);
        assertNull(sessions.userId(a));
        assertEquals("user-b", sessions.userId(b));
    }
}
