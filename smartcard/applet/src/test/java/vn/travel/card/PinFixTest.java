package vn.travel.card;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.IdentityHashMap;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;

/** Sửa lỗi PIN: verifier băm, PIN mới khác PIN cũ, tự khóa thẻ khi hết lượt PIN, GET_STATUS_PROOF. */
class PinFixTest {
    private static byte[] b(String s) {
        return CardHarness.ascii(s);
    }

    private static byte[] two(String a, String c) {
        return CardHarness.ascii(a + c);
    }

    private static final byte[] NONE = new byte[0];

    private static CardHarness active() {
        CardHarness c = CardHarness.fresh();
        c.activate();
        return c;
    }

    private static void exhaust(CardHarness c) {
        for (int i = 4; i >= 1; i--) {
            c.assertSw(0x63C0 | i, 0x20, 0, 0, b("000000"));
        }
        c.assertSw(0x63C0, 0x20, 0, 0, b("000000"));
    }

    private static byte[] encPin(String pin) throws Exception {
        Cipher ci = Cipher.getInstance("AES/ECB/NoPadding");
        ci.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(TestServer.escrowKey(CardHarness.CARD_ID), "AES"));
        return ci.doFinal(Arrays.copyOf(b(pin), 16));
    }

    // ---- A1: chỉ lưu verifier ----

    private static boolean contains(byte[] hay, byte[] needle) {
        for (int i = 0; i + needle.length <= hay.length; i++) {
            if (Arrays.equals(Arrays.copyOfRange(hay, i, i + needle.length), needle)) {
                return true;
            }
        }
        return false;
    }

    /** Duyệt đồ thị đối tượng của PinGuard, tìm mảng byte (hoặc int/short) chứa nguyên 6 chữ số PIN. */
    private static boolean graphHolds(Object root, byte[] digits, Map<Object, Boolean> seen, int depth)
            throws Exception {
        if (root == null || depth > 6 || seen.put(root, true) != null) {
            return false;
        }
        Class<?> k = root.getClass();
        if (k.isArray()) {
            if (root instanceof byte[]) {
                return contains((byte[]) root, digits);
            }
            if (k.getComponentType().isPrimitive()) {
                return false;
            }
            for (int i = 0; i < Array.getLength(root); i++) {
                if (graphHolds(Array.get(root, i), digits, seen, depth + 1)) {
                    return true;
                }
            }
            return false;
        }
        if (k.getName().startsWith("java.") || k.getName().startsWith("javax.")) {
            return false;
        }
        for (; k != null && k != Object.class; k = k.getSuperclass()) {
            for (Field f : k.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.getType().isPrimitive()) {
                    continue;
                }
                f.setAccessible(true);
                if (graphHolds(f.get(root), digits, seen, depth + 1)) {
                    return true;
                }
            }
        }
        return false;
    }

    @Test
    void ownerPinDoesNotHoldDigits() throws Exception {
        CardHarness c = CardHarness.fresh();
        c.personalize((byte) 1);
        Object guard = field(c.appletInstance(), "pin");
        Object owner = field(guard, "pin");
        assertNotNull(owner);
        assertFalse(graphHolds(owner, b(CardHarness.PIN), new IdentityHashMap<>(), 0));
        c.changePin(CardHarness.PIN, CardHarness.ACTIVE_PIN);
        assertFalse(graphHolds(owner, b(CardHarness.ACTIVE_PIN), new IdentityHashMap<>(), 0));
        // đối chứng: bộ dò thật sự tìm thấy chuỗi khi nó có mặt
        assertTrue(graphHolds(new byte[][] {b("xx" + CardHarness.ACTIVE_PIN)}, b(CardHarness.ACTIVE_PIN),
                new IdentityHashMap<>(), 0));
    }

    private static Object field(Object o, String name) throws Exception {
        for (Class<?> k = o.getClass(); k != null; k = k.getSuperclass()) {
            try {
                Field f = k.getDeclaredField(name);
                f.setAccessible(true);
                return f.get(o);
            } catch (NoSuchFieldException e) {
                // thử lớp cha
            }
        }
        throw new NoSuchFieldException(name);
    }

    @Test
    void verifyChangeResetStillWorkWithHashedPin() throws Exception {
        CardHarness c = CardHarness.fresh();
        c.personalize((byte) 1);
        c.assertSw(0x63C4, 0x20, 0, 0, b("482916"));
        c.ok(0x20, 0, 0, b(CardHarness.PIN));
        c.changePin(CardHarness.PIN, CardHarness.ACTIVE_PIN);
        c.assertSw(0x63C4, 0x20, 0, 0, b(CardHarness.PIN));
        c.ok(0x20, 0, 0, b(CardHarness.ACTIVE_PIN));
        assertEquals(0x9000, c.signed(0x22, 0, 0, encPin("903172")).getSW());
        c.assertSw(0x63C4, 0x20, 0, 0, b(CardHarness.ACTIVE_PIN));
        c.ok(0x20, 0, 0, b("903172"));
    }

    // ---- A2: PIN mới phải khác PIN cũ ----

    @Test
    void samePinRefusedWithoutConsumingTry() {
        CardHarness c = CardHarness.fresh();
        c.personalize((byte) 1);
        c.assertSw(0x6A80, 0x21, 0, 0, two(CardHarness.PIN, CardHarness.PIN));
        assertEquals(5, c.ok(0x10, 0, 0, null)[19]);
        // ngay cả khi PIN cũ sai thì vẫn 6A80 và không trừ lượt
        c.assertSw(0x6A80, 0x21, 0, 0, two("000000", "000000"));
        assertEquals(5, c.ok(0x10, 0, 0, null)[19]);
        assertEquals(1, c.ok(0x10, 0, 0, null)[18]);
    }

    // ---- A3: tự khóa thẻ ----

    @Test
    void fiveWrongPinsLockCard() {
        CardHarness c = active();
        exhaust(c);
        byte[] info = c.ok(0x10, 0, 0, null);
        assertEquals(3, info[17]);
        assertEquals(0, info[19]);
        c.assertSw(0x6985, 0x20, 0, 0, b(c.pin));
    }

    @Test
    void fiveWrongPinsViaChangePinLockCard() {
        CardHarness c = active();
        for (int i = 4; i >= 1; i--) {
            c.assertSw(0x63C0 | i, 0x21, 0, 0, two("000000", "111111"));
        }
        c.assertSw(0x63C0, 0x21, 0, 0, two("000000", "111111"));
        assertEquals(3, c.ok(0x10, 0, 0, null)[17]);
    }

    @Test
    void resetPinUnlocksPinLockedCard() throws Exception {
        CardHarness c = active();
        exhaust(c);
        assertEquals(0x9000, c.signed(0x22, 0, 0, encPin("903172")).getSW());
        byte[] info = c.ok(0x10, 0, 0, null);
        assertEquals(2, info[17]);
        assertEquals(1, info[18]);
        assertEquals(5, info[19]);
        c.ok(0x20, 0, 0, b("903172"));
        byte[] proof = proof(c, new byte[16]);
        assertEquals(0, proof[1]);
    }

    @Test
    void resetPinRefusedOnAdminLockedCard() throws Exception {
        CardHarness c = active();
        assertEquals(0x9000, c.signed(0x70, 0x03, 0, NONE).getSW());
        c.assertSw(0x6985, 0x22, 0, 0, new byte[144]);
        assertEquals(3, c.ok(0x10, 0, 0, null)[17]);
    }

    @Test
    void setStateClearsPinLocked() throws Exception {
        CardHarness c = active();
        exhaust(c);
        assertEquals(1, proof(c, new byte[16])[1]);
        assertEquals(0x9000, c.signed(0x70, 0x02, 0, NONE).getSW());
        assertEquals(2, c.ok(0x10, 0, 0, null)[17]);
        assertEquals(0, proof(c, new byte[16])[1]);
        // khóa lại do Admin: pinLocked vẫn 0, RESET_PIN bị từ chối
        assertEquals(0x9000, c.signed(0x70, 0x03, 0, NONE).getSW());
        assertEquals(0, proof(c, new byte[16])[1]);
        c.assertSw(0x6985, 0x22, 0, 0, new byte[144]);
    }

    @Test
    void verifyOnActiveCardWithZeroTriesLocksIt() throws Exception {
        CardHarness c = active();
        // thẻ ACTIVE nhưng bộ đếm đã về 0 (trạng thái kế thừa): VERIFY -> 6983 và khóa thẻ
        PinGuard g = (PinGuard) field(c.appletInstance(), "pin");
        for (int i = 0; i < 5; i++) {
            g.pin().check(new byte[16], (short) 0, (byte) 16);
        }
        assertEquals(0, g.triesRemaining());
        c.assertSw(0x6983, 0x20, 0, 0, b(c.pin));
        assertEquals(3, c.ok(0x10, 0, 0, null)[17]);
        assertEquals(1, proof(c, new byte[16])[1]);
    }

    // ---- A4: GET_STATUS_PROOF ----

    private static byte[] proof(CardHarness c, byte[] nonce) {
        byte[] r = c.ok(0x33, 0, 0, nonce);
        assertEquals(131, r.length);
        byte[] msg = new byte[36];
        msg[0] = 0x53;
        System.arraycopy(nonce, 0, msg, 1, 16);
        System.arraycopy(CardHarness.CARD_ID, 0, msg, 17, 16);
        msg[33] = r[0];
        msg[34] = r[1];
        msg[35] = r[2];
        assertTrue(c.verifyCardSig(msg, Arrays.copyOfRange(r, 3, 131)));
        return r;
    }

    @Test
    void statusProofSignedAndCoversStates() {
        CardHarness c = CardHarness.fresh();
        c.personalize((byte) 1);
        byte[] nonce = CardHarness.filled(16, (byte) 0x5A);
        byte[] r = proof(c, nonce);
        assertEquals(2, r[0]);
        assertEquals(0, r[1]);
        assertEquals(5, r[2]);
        c.assertSw(0x63C4, 0x20, 0, 0, b("000000"));
        assertEquals(4, proof(c, nonce)[2]);
        // sai nonce -> chữ ký không khớp
        byte[] other = CardHarness.filled(16, (byte) 0x5B);
        byte[] bad = c.ok(0x33, 0, 0, other);
        byte[] msg = new byte[36];
        msg[0] = 0x53;
        System.arraycopy(nonce, 0, msg, 1, 16);
        System.arraycopy(CardHarness.CARD_ID, 0, msg, 17, 16);
        msg[33] = bad[0];
        msg[34] = bad[1];
        msg[35] = bad[2];
        assertFalse(c.verifyCardSig(msg, Arrays.copyOfRange(bad, 3, 131)));
    }

    @Test
    void statusProofOnPinLockedCardAndLengths() {
        CardHarness c = active();
        exhaust(c);
        byte[] r = proof(c, CardHarness.filled(16, (byte) 1));
        assertEquals(3, r[0]);
        assertEquals(1, r[1]);
        assertEquals(0, r[2]);
        c.assertSw(0x6700, 0x33, 0, 0, new byte[15]);
        c.assertSw(0x6700, 0x33, 0, 0, null);
    }

    @Test
    void statusProofWorksOnStaffCardAndNotWhenCreated() {
        CardHarness c = CardHarness.fresh();
        c.assertSw(0x6985, 0x33, 0, 0, new byte[16]);
        c.personalize((byte) 2);
        proof(c, new byte[16]);
    }

    @Test
    void statusProofDomainTagDistinct() {
        assertTrue(CardConst.TAG_STATUS_PROOF != 0x41 && CardConst.TAG_STATUS_PROOF != 0x43
                && CardConst.TAG_STATUS_PROOF != Wallet.TAG_RCPT);
        assertArrayEquals(new byte[] {0x53}, new byte[] {CardConst.TAG_STATUS_PROOF});
    }
}
