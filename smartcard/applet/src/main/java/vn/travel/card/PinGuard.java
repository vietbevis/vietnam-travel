package vn.travel.card;

import javacard.framework.ISOException;
import javacard.framework.JCSystem;
import javacard.framework.OwnerPIN;
import javacard.framework.Util;
import javacard.security.AESKey;
import javacard.security.KeyBuilder;
import javacard.security.MessageDigest;
import javacard.security.RandomData;
import javacardx.crypto.Cipher;

/**
 * PIN, đóng gói DEK (KEK sinh từ PIN và khóa escrow) và DEK của phiên.
 *
 * Sơ đồ khóa:
 *   DEK (AES-128 ngẫu nhiên, mã hóa hồ sơ/ảnh trong SecureStore)
 *     ├─ AES-128-ECB(KEK, DEK)     -> encDekPin    (KEK = H[0..15], mở bằng PIN)
 *     └─ AES-128-ECB(kEscrow, DEK) -> encDekEscrow (mở bằng khóa escrow khi Admin reset PIN)
 * với H = SHA-256(salt16 ‖ PIN6): nửa đầu H[0..15] là KEK, nửa sau H[16..31] là "verifier" của PIN.
 * OwnerPIN chỉ giữ verifier 16 byte này (so khớp + đếm số lần thử), không bao giờ giữ 6 chữ số PIN.
 * DEK dạng rõ không bao giờ nằm trong EEPROM; chỉ có trong RAM sau khi VERIFY_PIN đúng.
 */
final class PinGuard {
    /** tmp: [0..15] DEK, [16..47] kết quả SHA-256, [48..63] salt mới, [64..79] encDekPin mới, [80..95] encDekEscrow mới. */
    private static final short TMP_LEN = 96;
    // Vị trí bắt đầu các vùng con trong tmp (xem sơ đồ ở trên).
    private static final short NEW_SALT = 48;
    private static final short NEW_ENC_PIN = 64;
    private static final short NEW_ENC_ESC = 80;
    /** Vị trí và độ dài verifier PIN (nửa sau của SHA-256) trong tmp: tmp[32..47]. */
    private static final short VERIFIER_OFF = 32;
    private static final byte VERIFIER_LEN = 16;

    // ---- Persistent (EEPROM): còn nguyên khi rút thẻ / mất điện ----
    /** Verifier 16 byte của PIN (H[16..31]) và bộ đếm số lần thử; không lưu 6 chữ số PIN (lớp có sẵn của Java Card, không có hàm đọc ra). */
    private final OwnerPIN pin;
    /** Salt 16 byte trộn vào PIN khi sinh KEK; đổi mỗi lần đặt PIN mới. */
    private final byte[] salt;
    /** DEK đã được mã hóa bằng KEK (sinh từ PIN). */
    private final byte[] encDekPin;
    /** DEK đã được mã hóa bằng khóa escrow (dùng khi reset PIN). */
    private final byte[] encDekEscrow;
    /** mustChange[0] = 1: bắt buộc đổi PIN trước khi dùng các chức năng khác. */
    private final byte[] mustChange;
    /** Khóa escrow của thẻ, do server tính (HMAC từ CARD_ESCROW_MASTER) và gửi xuống lúc INIT. */
    private final AESKey escrowKey;

    // ---- Transient (RAM): tự xóa khi deselect / rút thẻ ----
    /** DEK dạng rõ của phiên; chỉ được nạp sau khi VERIFY_PIN đúng. */
    private final AESKey dekKey;
    /** KEK tạm, xóa ngay sau khi dùng. */
    private final AESKey kekKey;
    /** Vùng làm việc cho mọi phép tính mật mã (bố cục ở TMP_LEN). */
    private final byte[] tmp;

    // ---- Bộ xử lý mật mã (tạo một lần, dùng lại) ----
    private final MessageDigest sha;
    private final Cipher ecb;
    private final RandomData rnd;

    PinGuard() {
        // OwnerPIN(tryLimit = 5, maxPINSize = 16): chỉ giữ verifier 16 byte của PIN, sai 5 lần thì khóa PIN.
        pin = new OwnerPIN(CardConst.PIN_TRIES, VERIFIER_LEN);
        // Các mảng `new byte[]` trong constructor được cấp phát ở EEPROM.
        salt = new byte[16];
        encDekPin = new byte[16];
        encDekEscrow = new byte[16];
        mustChange = new byte[1];
        // Khóa escrow: AES-128 persistent (giữ qua các lần cắm thẻ).
        escrowKey = (AESKey) KeyBuilder.buildKey(KeyBuilder.TYPE_AES, KeyBuilder.LENGTH_AES_128, false);
        // DEK và KEK: AES-128 transient, chip tự xóa giá trị khi applet bị deselect.
        dekKey = (AESKey) KeyBuilder.buildKey(
                KeyBuilder.TYPE_AES_TRANSIENT_DESELECT, KeyBuilder.LENGTH_AES_128, false);
        kekKey = (AESKey) KeyBuilder.buildKey(
                KeyBuilder.TYPE_AES_TRANSIENT_DESELECT, KeyBuilder.LENGTH_AES_128, false);
        // Vùng tạm 96 byte trong RAM, tự xóa về 0 khi deselect.
        tmp = JCSystem.makeTransientByteArray(TMP_LEN, JCSystem.CLEAR_ON_DESELECT);
        // SHA-256 để sinh KEK từ salt ‖ PIN.
        sha = MessageDigest.getInstance(MessageDigest.ALG_SHA_256, false);
        // AES-128 ECB không padding: chỉ dùng để bọc/mở đúng một khối 16 byte (DEK hoặc PIN reset).
        ecb = Cipher.getInstance(Cipher.ALG_AES_BLOCK_128_ECB_NOPAD, false);
        // Bộ sinh số ngẫu nhiên an toàn của chip (DEK, salt).
        rnd = RandomData.getInstance(RandomData.ALG_SECURE_RANDOM);
    }

    /**
     * INIT (phát hành thẻ): tạo PIN ban đầu, sinh DEK và bọc DEK hai lần.
     * buf[pinOff..+6] = các chữ số PIN, buf[escrowOff..+16] = khóa escrow. Mọi kết quả mật mã đều ghi vào
     * tmp transient trước; các trường persistent chỉ được ghi bằng Util.arrayCopy (có journal).
     * Bên gọi (TravelCardApplet.init) bọc lời gọi này trong một transaction.
     */
    void init(byte[] buf, short pinOff, short escrowOff) {
        // Sinh DEK ngẫu nhiên 16 byte -> tmp[0..15].
        rnd.generateData(tmp, (short) 0, (short) 16);
        // Sinh salt ngẫu nhiên 16 byte -> tmp[48..63].
        rnd.generateData(tmp, NEW_SALT, (short) 16);
        // H = SHA-256(salt ‖ PIN): KEK = H[0..15] nạp vào kekKey, verifier = H[16..31] ở tmp[32..47].
        deriveKek(tmp, NEW_SALT, buf, pinOff);
        // encDekPin = AES-ECB(KEK, DEK) -> tmp[64..79].
        wrap(kekKey, NEW_ENC_PIN);
        // Đặt verifier PIN ban đầu (trước khi xóa tmp); update() cũng đưa bộ đếm về 5 và bỏ cờ "đã xác thực".
        pin.update(tmp, VERIFIER_OFF, VERIFIER_LEN);
        // Lưu khóa escrow server gửi xuống vào khóa persistent.
        escrowKey.setKey(buf, escrowOff);
        // encDekEscrow = AES-ECB(kEscrow, DEK) -> tmp[80..95].
        wrap(escrowKey, NEW_ENC_ESC);
        // Chép salt, encDekPin, encDekEscrow từ RAM sang EEPROM (có journal của transaction).
        Util.arrayCopy(tmp, NEW_SALT, salt, (short) 0, (short) 16);
        Util.arrayCopy(tmp, NEW_ENC_PIN, encDekPin, (short) 0, (short) 16);
        Util.arrayCopy(tmp, NEW_ENC_ESC, encDekEscrow, (short) 0, (short) 16);
        // Xóa sạch vùng tạm: DEK dạng rõ, hash, verifier, salt tạm không còn trong RAM.
        Util.arrayFillNonAtomic(tmp, (short) 0, TMP_LEN, (byte) 0);
        // PIN ban đầu do server sinh (gửi qua email) nên bắt chủ thẻ đổi ở lần dùng đầu.
        mustChange[0] = 1;
    }

    /** H = SHA-256(salt16 || pin6) -> tmp[16..47]; KEK = H[0..15] -> kekKey, verifier PIN = H[16..31] = tmp[32..47]. */
    private void deriveKek(byte[] saltBuf, short saltOff, byte[] buf, short pinOff) {
        // Bắt đầu phép băm mới (bỏ trạng thái của lần băm trước).
        sha.reset();
        // Đưa salt 16 byte vào hàm băm trước.
        sha.update(saltBuf, saltOff, (short) 16);
        // Đưa tiếp 6 byte PIN và lấy kết quả 32 byte vào tmp[16..47].
        sha.doFinal(buf, pinOff, CardConst.PIN_LEN, tmp, (short) 16);
        // Lấy 16 byte đầu của hash làm khóa AES-128 (KEK); 16 byte sau (tmp[32..47]) là verifier của PIN.
        kekKey.setKey(tmp, (short) 16);
    }

    /** Mã hóa tmp[0..15] (DEK) bằng key vào tmp[destOff..+16]. */
    private void wrap(AESKey key, short destOff) {
        // Khởi tạo AES-ECB ở chế độ mã hóa với khóa được truyền vào (KEK hoặc escrow).
        ecb.init(key, Cipher.MODE_ENCRYPT);
        // Mã hóa đúng một khối 16 byte DEK, ghi kết quả vào tmp[destOff..].
        ecb.doFinal(tmp, (short) 0, (short) 16, tmp, destOff);
    }

    /** Ném 63Cx / 6983 trừ khi PIN tại buf[off..+6] đúng (so verifier băm, không so chữ số). */
    private void checkPin(byte[] buf, short off) {
        // Hết lượt thử: PIN đã bị khóa, từ chối ngay (không so sánh nữa).
        if (pin.getTriesRemaining() == 0) {
            clearSession();
            ISOException.throwIt(CardConst.SW_PIN_BLOCKED); // 6983
        }
        // Băm PIN nhập vào với salt đã lưu: verifier nằm ở tmp[32..47].
        deriveKek(salt, (short) 0, buf, off);
        // check(): giảm bộ đếm trước khi so verifier; đúng thì bật cờ "đã xác thực" và đưa bộ đếm về 5.
        boolean ok = pin.check(tmp, VERIFIER_OFF, VERIFIER_LEN);
        // Xóa hash (KEK và verifier) khỏi vùng tạm và KEK khỏi khóa tạm ngay sau khi so.
        kekKey.clearKey();
        Util.arrayFillNonAtomic(tmp, (short) 16, (short) 32, (byte) 0);
        if (!ok) {
            // Sai PIN: hủy phiên hiện tại (DEK, cờ xác thực).
            clearSession();
            // Trả 63Cx, x = số lần thử còn lại để giao diện hiển thị.
            ISOException.throwIt((short) (CardConst.SW_PIN_FAILED_BASE | pin.getTriesRemaining()));
        }
    }

    /** Giải mã encDekPin bằng KEK sinh từ PIN tại buf[off..+6] vào tmp[0..15]. */
    private void unwrapDek(byte[] buf, short off) {
        // Tính lại KEK từ salt đã lưu và PIN vừa nhập.
        deriveKek(salt, (short) 0, buf, off);
        // Khởi tạo AES-ECB ở chế độ giải mã với KEK.
        ecb.init(kekKey, Cipher.MODE_DECRYPT);
        // Giải mã encDekPin -> DEK dạng rõ ở tmp[0..15].
        ecb.doFinal(encDekPin, (short) 0, (short) 16, tmp, (short) 0);
        // KEK đã dùng xong: xóa ngay.
        kekKey.clearKey();
        // Xóa kết quả SHA-256 ở tmp[16..47].
        Util.arrayFillNonAtomic(tmp, (short) 16, (short) 32, (byte) 0);
    }

    /** VERIFY_PIN: khi thành công, DEK được mở vào khóa transient. */
    void verify(byte[] buf, short off) {
        // Kiểm tra PIN (ném lỗi 63Cx/6983 nếu sai hoặc đã khóa).
        checkPin(buf, off);
        // PIN đúng: mở DEK vào tmp[0..15].
        unwrapDek(buf, off);
        // Nạp DEK vào khóa transient để SecureStore đọc/ghi hồ sơ, ảnh trong phiên này.
        dekKey.setKey(tmp, (short) 0);
        // Xóa bản DEK còn nằm trong vùng tạm.
        Util.arrayFillNonAtomic(tmp, (short) 0, TMP_LEN, (byte) 0);
    }

    /** CHANGE_PIN: đóng gói lại DEK bằng KEK sinh từ PIN mới và salt mới. */
    void change(byte[] buf, short oldOff, short newOff) {
        // PIN mới phải khác PIN cũ: kiểm tra trước checkPin nên không tốn lượt thử.
        if (Util.arrayCompare(buf, oldOff, buf, newOff, CardConst.PIN_LEN) == 0) {
            ISOException.throwIt(CardConst.SW_BAD_DATA);
        }
        // Phải đúng PIN cũ mới được đổi.
        checkPin(buf, oldOff);
        // Mở DEK bằng PIN cũ (DEK giữ nguyên nên hồ sơ/ảnh không phải mã hóa lại).
        unwrapDek(buf, oldOff);
        // Đóng phiên DEK hiện tại; sau khi đổi PIN phải xác thực lại.
        dekKey.clearKey();
        // Sinh salt mới cho PIN mới -> tmp[48..63].
        rnd.generateData(tmp, NEW_SALT, (short) 16);
        // H mới = SHA-256(salt mới ‖ PIN mới): KEK mới = H[0..15], verifier mới = H[16..31].
        deriveKek(tmp, NEW_SALT, buf, newOff);
        // encDekPin mới = AES-ECB(KEK mới, DEK) -> tmp[64..79].
        wrap(kekKey, NEW_ENC_PIN);
        // Transaction: salt, encDekPin, PIN và cờ đổi PIN được ghi cùng nhau hoặc không ghi gì.
        JCSystem.beginTransaction();
        Util.arrayCopy(tmp, NEW_SALT, salt, (short) 0, (short) 16);
        Util.arrayCopy(tmp, NEW_ENC_PIN, encDekPin, (short) 0, (short) 16);
        // Đặt verifier của PIN mới (bộ đếm về 5).
        pin.update(tmp, VERIFIER_OFF, VERIFIER_LEN);
        // Đã đổi PIN: gỡ yêu cầu bắt buộc đổi.
        mustChange[0] = 0;
        JCSystem.commitTransaction();
        // Xóa toàn bộ dữ liệu phiên (DEK, KEK, tmp, cờ xác thực).
        clearSession();
    }

    /** true nếu PIN đã được nhập đúng trong phiên hiện tại. */
    boolean isValidated() {
        return pin.isValidated();
    }

    /** Chỉ hợp lệ khi PIN đã được xác thực trong phiên này. */
    AESKey dek() {
        return dekKey;
    }

    /** Kết thúc phiên PIN: xóa mọi khóa tạm và cờ "đã xác thực". */
    void clearSession() {
        // Xóa DEK dạng rõ khỏi RAM.
        dekKey.clearKey();
        // Xóa KEK (nếu còn).
        kekKey.clearKey();
        // Xóa toàn bộ vùng tạm.
        Util.arrayFillNonAtomic(tmp, (short) 0, TMP_LEN, (byte) 0);
        // Bỏ cờ "đã xác thực" (nếu đang bật thì đồng thời đưa bộ đếm về 5; không mở khóa PIN đã bị khóa).
        pin.reset();
    }

    /** Số lần nhập PIN còn lại (0..5), trả ra trong GET_PUBLIC_INFO. */
    byte triesRemaining() {
        return pin.getTriesRemaining();
    }

    /** true nếu chủ thẻ phải đổi PIN trước khi dùng các chức năng khác. */
    boolean mustChangePin() {
        return mustChange[0] != 0;
    }

    /** Trả về đối tượng OwnerPIN (cho applet kiểm tra trạng thái xác thực). */
    OwnerPIN pin() {
        return pin;
    }

    /**
     * RESET_PIN: buf[encPinOff..+16] = AES-128-ECB(kEscrow, newPin6 || 0x00*10). DEK được
     * đóng gói lại bằng KEK sinh từ PIN mới, PIN được thay và mở khóa, mustChange = 1.
     * 16 byte tại encPinOff bị ghi đè (PIN dạng rõ được xóa trước khi trả về).
     * Lệnh đã được applet kiểm chữ ký server trước khi gọi tới đây.
     */
    void resetWithEscrow(byte[] buf, short encPinOff) {
        // Giải mã PIN mới bằng khóa escrow, ghi đè tại chỗ trong buf.
        ecb.init(escrowKey, Cipher.MODE_DECRYPT);
        ecb.doFinal(buf, encPinOff, (short) 16, buf, encPinOff);
        // Kiểm tra 6 byte đầu đều là chữ số ASCII '0'..'9'.
        boolean digits = true;
        for (short i = 0; i < CardConst.PIN_LEN; i++) {
            byte d = buf[(short) (encPinOff + i)];
            if (d < 0x30 || d > 0x39) {
                digits = false;
            }
        }
        // Không phải PIN hợp lệ (sai khóa hoặc dữ liệu hỏng): xóa bản giải mã rồi báo lỗi.
        if (!digits) {
            Util.arrayFillNonAtomic(buf, encPinOff, (short) 16, (byte) 0);
            ISOException.throwIt(CardConst.SW_BAD_DATA);
        }
        // Mở DEK bằng khóa escrow (không cần PIN cũ) -> tmp[0..15].
        ecb.init(escrowKey, Cipher.MODE_DECRYPT);
        ecb.doFinal(encDekEscrow, (short) 0, (short) 16, tmp, (short) 0);
        // Sinh salt mới -> tmp[48..63].
        rnd.generateData(tmp, NEW_SALT, (short) 16);
        // H mới = SHA-256(salt mới ‖ PIN mới): KEK mới = H[0..15], verifier mới = H[16..31].
        deriveKek(tmp, NEW_SALT, buf, encPinOff);
        // encDekPin mới = AES-ECB(KEK mới, DEK) -> tmp[64..79].
        wrap(kekKey, NEW_ENC_PIN);
        // Transaction: ghi salt, encDekPin, PIN và cờ cùng nhau.
        JCSystem.beginTransaction();
        Util.arrayCopy(tmp, NEW_SALT, salt, (short) 0, (short) 16);
        Util.arrayCopy(tmp, NEW_ENC_PIN, encDekPin, (short) 0, (short) 16);
        // Đặt verifier của PIN mới.
        pin.update(tmp, VERIFIER_OFF, VERIFIER_LEN);
        // Mở khóa PIN (đưa bộ đếm về 5) nếu trước đó đã bị khóa do sai 5 lần.
        pin.resetAndUnblock();
        // PIN mới do server đặt nên bắt chủ thẻ đổi ở lần dùng tiếp theo.
        mustChange[0] = 1;
        JCSystem.commitTransaction();
        // Xóa PIN dạng rõ khỏi buffer lệnh.
        Util.arrayFillNonAtomic(buf, encPinOff, (short) 16, (byte) 0);
        // Xóa dữ liệu phiên (DEK, KEK, tmp).
        clearSession();
    }

    /** TERMINATE: hủy toàn bộ vật liệu khóa (idempotent, chạy ngoài mọi transaction; chạy lại đến khi cờ xóa được gỡ) và để verifier PIN ở trạng thái ngẫu nhiên và bị khóa (không bao giờ là PIN đã biết). */
    void wipe() {
        // Xóa khóa của phiên hiện tại.
        clearSession();
        // Xóa khóa escrow: không còn cách mở encDekEscrow.
        escrowKey.clearKey();
        // Xóa salt và hai bản DEK đã bọc: hồ sơ, ảnh không thể giải mã được nữa.
        Util.arrayFillNonAtomic(salt, (short) 0, (short) 16, (byte) 0);
        Util.arrayFillNonAtomic(encDekPin, (short) 0, (short) 16, (byte) 0);
        Util.arrayFillNonAtomic(encDekEscrow, (short) 0, (short) 16, (byte) 0);
        // Verifier ngẫu nhiên 16 byte (không ai biết PIN nào sinh ra nó).
        rnd.generateData(tmp, (short) 0, VERIFIER_LEN);
        // Thay verifier bằng giá trị ngẫu nhiên đó.
        pin.update(tmp, (short) 0, VERIFIER_LEN);
        // Xóa giá trị ngẫu nhiên khỏi vùng tạm.
        Util.arrayFillNonAtomic(tmp, (short) 0, VERIFIER_LEN, (byte) 0);
        // Làm cạn bộ đếm số lần thử: đoán toàn số 0 không bao giờ khớp verifier ngẫu nhiên ở trên.
        for (short i = 0; i < CardConst.PIN_TRIES; i++) {
            pin.check(tmp, (short) 0, VERIFIER_LEN);
        }
        // Bỏ cờ xác thực (cờ chưa bật nên bộ đếm vẫn là 0: PIN bị khóa vĩnh viễn).
        pin.reset();
        mustChange[0] = 1;
    }
}
