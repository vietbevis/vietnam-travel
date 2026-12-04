package vn.travel.card;

import javacard.framework.ISOException;
import javacard.framework.JCSystem;
import javacard.framework.Util;
import javacard.security.AESKey;
import javacard.security.MessageDigest;
import javacard.security.RandomData;
import javacardx.crypto.Cipher;

/**
 * Kho lưu trữ mã hóa theo chunk cho hai đích hồ sơ và ảnh (spec 3.2, 3.3 INS 40..43).
 * Dữ liệu được mã hóa AES-128-CBC bằng DEK của phiên; chunk i dùng IV có byte cuối IV[15] ^ i.
 * Một đích rỗng (độ dài 0) từ BEGIN_WRITE cho đến khi có COMMIT_WRITE hợp lệ.
 *
 * Quy trình ghi: BEGIN_WRITE (khai báo độ dài) -> WRITE_CHUNK x n (theo thứ tự 0, 1, 2...)
 * -> COMMIT_WRITE (server ký SHA-256 của bản rõ; chỉ khi khớp mới chốt độ dài).
 * Quy trình đọc: READ_DATA P2=FF lấy độ dài -> READ_DATA P2=i lấy từng chunk đã giải mã.
 * Mỗi chunk tối đa CHUNK = 224 byte (bội số 16, vừa một APDU).
 */
final class SecureStore {
    // Bố cục mảng sess (trạng thái phiên ghi, nằm trong RAM):
    /** sess[0]: đích đang ghi (01 hồ sơ, 02 ảnh; 0 = không có phiên ghi). */
    private static final short S_TARGET = 0;
    /** sess[1]: số thứ tự chunk được phép ghi tiếp theo. */
    private static final short S_NEXT = 1;
    /** sess[2..3]: tổng độ dài đã khai báo ở BEGIN_WRITE. */
    private static final short S_DECL = 2;
    /** sess[4..5]: số byte bản rõ đã ghi trong phiên. */
    private static final short S_WRITTEN = 4;
    /** Tổng kích thước mảng sess. */
    private static final short S_SIZE = 6;

    // ---- Persistent (EEPROM): còn nguyên khi rút thẻ ----
    /** Bản mã của hồ sơ TLV (tối đa 448 byte = 2 chunk). */
    private final byte[] profile;
    /** Bản mã của ảnh JPEG (tối đa 10 080 byte = 45 chunk). */
    private final byte[] photo;
    /** Persistent: IV của hồ sơ ở [0..15], của ảnh ở [16..31]. */
    private final byte[] iv;
    /** Persistent: độ dài đã commit của hồ sơ ở [0..1], của ảnh ở [2..3]. */
    private final byte[] lens;

    // ---- Transient (RAM): tự xóa khi deselect / rút thẻ ----
    /** Phiên ghi (CLEAR_ON_DESELECT): target, nextIndex, declaredLen2, written2. */
    private final byte[] sess;
    /** Bộ đệm một chunk bản rõ (đã đệm 0x00) trước khi mã hóa. */
    private final byte[] chunkBuf;
    /** IV của chunk đang xử lý (IV gốc với byte cuối XOR số thứ tự chunk). */
    private final byte[] ivTmp;
    /** Kết quả SHA-256 của toàn bộ bản rõ, dùng để so với hash server đã ký. */
    private final byte[] hash;

    // ---- Bộ xử lý mật mã (tạo một lần, dùng lại) ----
    /** SHA-256 cộng dồn qua các chunk của một phiên ghi. */
    private final MessageDigest digest;
    /** AES-128 CBC không padding (thẻ tự đệm 0x00 cho chunk cuối). */
    private final Cipher cipher;
    /** Bộ sinh số ngẫu nhiên an toàn, dùng sinh IV. */
    private final RandomData rnd;

    SecureStore() {
        // Hai vùng chứa bản mã, cấp phát ở EEPROM với kích thước tối đa cố định.
        profile = new byte[CardConst.PROFILE_MAX];
        photo = new byte[CardConst.PHOTO_MAX];
        // 2 IV x 16 byte và 2 độ dài x 2 byte, cũng ở EEPROM.
        iv = new byte[32];
        lens = new byte[4];
        // Các vùng làm việc trong RAM, tự xóa về 0 khi deselect.
        sess = JCSystem.makeTransientByteArray(S_SIZE, JCSystem.CLEAR_ON_DESELECT);
        chunkBuf = JCSystem.makeTransientByteArray(CardConst.CHUNK, JCSystem.CLEAR_ON_DESELECT);
        ivTmp = JCSystem.makeTransientByteArray((short) 16, JCSystem.CLEAR_ON_DESELECT);
        hash = JCSystem.makeTransientByteArray((short) 32, JCSystem.CLEAR_ON_DESELECT);
        // SHA-256 để kiểm tra toàn vẹn bản rõ khi COMMIT_WRITE.
        digest = MessageDigest.getInstance(MessageDigest.ALG_SHA_256, false);
        // AES-128-CBC, không padding tự động.
        cipher = Cipher.getInstance(Cipher.ALG_AES_BLOCK_128_CBC_NOPAD, false);
        // Bộ sinh số ngẫu nhiên an toàn của chip.
        rnd = RandomData.getInstance(RandomData.ALG_SECURE_RANDOM);
    }

    /** Ném 6A86 trừ khi target là 01 (hồ sơ) hoặc 02 (ảnh). */
    static void checkTarget(byte target) {
        if (target != CardConst.TARGET_PROFILE && target != CardConst.TARGET_PHOTO) {
            ISOException.throwIt(CardConst.SW_BAD_P1P2);
        }
    }

    /** Trả về mảng bản mã tương ứng với đích (hồ sơ hoặc ảnh). */
    private byte[] store(byte target) {
        return target == CardConst.TARGET_PROFILE ? profile : photo;
    }

    /** Vị trí IV của đích trong mảng iv: hồ sơ 0, ảnh 16. */
    private static short ivOff(byte target) {
        return target == CardConst.TARGET_PROFILE ? (short) 0 : (short) 16;
    }

    /** Vị trí độ dài của đích trong mảng lens: hồ sơ 0, ảnh 2. */
    private static short lenOff(byte target) {
        return target == CardConst.TARGET_PROFILE ? (short) 0 : (short) 2;
    }

    /** Độ dài đã commit của đích (0 = rỗng). */
    short length(byte target) {
        // Chỉ nhận đích 01/02.
        checkTarget(target);
        // Đọc số short 2 byte (big-endian) tại vị trí của đích.
        return Util.getShort(lens, lenOff(target));
    }

    /** BEGIN_WRITE: làm rỗng đích, sinh IV mới và mở phiên ghi. */
    void begin(byte target, short totalLen) {
        checkTarget(target);
        // Giới hạn dung lượng theo đích: hồ sơ 448 byte, ảnh 10 080 byte.
        short max = target == CardConst.TARGET_PROFILE ? CardConst.PROFILE_MAX : CardConst.PHOTO_MAX;
        // Vượt dung lượng (hoặc âm do tràn short): báo hết chỗ.
        if (totalLen < 0 || totalLen > max) {
            ISOException.throwIt(CardConst.SW_NO_SPACE);
        }
        // Không cho ghi dữ liệu rỗng.
        if (totalLen == 0) {
            ISOException.throwIt(CardConst.SW_BAD_DATA);
        }
        // Hủy phiên ghi cũ (nếu có) và reset bộ băm.
        endSession();
        // Sinh IV ngẫu nhiên mới cho lần ghi này (không dùng lại IV cũ với dữ liệu mới).
        rnd.generateData(ivTmp, (short) 0, (short) 16);
        // Transaction: đặt độ dài = 0 (đích thành rỗng) và lưu IV mới cùng nhau.
        JCSystem.beginTransaction();
        Util.setShort(lens, lenOff(target), (short) 0);
        Util.arrayCopy(ivTmp, (short) 0, iv, ivOff(target), (short) 16);
        JCSystem.commitTransaction();
        // Mở phiên ghi trong RAM: đích, chunk kế tiếp = 0, độ dài khai báo, đã ghi = 0.
        sess[S_TARGET] = target;
        sess[S_NEXT] = 0;
        Util.setShort(sess, S_DECL, totalLen);
        Util.setShort(sess, S_WRITTEN, (short) 0);
    }

    /** WRITE_CHUNK: mã hóa buf[off..off+len] thành chunk số index. Các chunk không phải cuối phải đúng CHUNK byte. */
    void writeChunk(byte target, byte index, byte[] buf, short off, short len, AESKey dek) {
        checkTarget(target);
        // Phải đang có phiên ghi cho đúng đích này (đã BEGIN_WRITE).
        if (sess[S_TARGET] != target) {
            ISOException.throwIt(CardConst.SW_BAD_STATE);
        }
        short decl = Util.getShort(sess, S_DECL);
        short written = Util.getShort(sess, S_WRITTEN);
        // Chunk phải đúng thứ tự (không bỏ, không lặp) và chưa ghi đủ độ dài khai báo.
        if (index != sess[S_NEXT] || written >= decl) {
            ISOException.throwIt(CardConst.SW_BAD_P1P2);
        }
        // Số byte còn lại; chunk này phải đủ 224 byte, trừ chunk cuối bằng đúng phần còn lại.
        short rem = (short) (decl - written);
        short expected = rem > CardConst.CHUNK ? CardConst.CHUNK : rem;
        if (len != expected) {
            ISOException.throwIt(CardConst.SW_WRONG_LENGTH);
        }
        // Làm tròn lên bội số 16 (kích thước khối AES): (len + 15) & ~15.
        short padded = (short) ((short) (len + 15) & 0x7FF0);
        // Chép bản rõ vào bộ đệm RAM.
        Util.arrayCopyNonAtomic(buf, off, chunkBuf, (short) 0, len);
        // Đệm 0x00 phần thiếu cho đủ khối (độ dài thật được lưu riêng trong lens).
        if (padded > len) {
            Util.arrayFillNonAtomic(chunkBuf, len, (short) (padded - len), (byte) 0);
        }
        // IV của chunk = IV gốc của đích, byte cuối XOR với số thứ tự chunk.
        Util.arrayCopyNonAtomic(iv, ivOff(target), ivTmp, (short) 0, (short) 16);
        ivTmp[15] = (byte) (ivTmp[15] ^ index);
        try {
            // Khởi tạo AES-CBC mã hóa với DEK của phiên (chỉ có sau khi VERIFY_PIN đúng).
            cipher.init(dek, Cipher.MODE_ENCRYPT, ivTmp, (short) 0, (short) 16);
            // Mã hóa và ghi thẳng bản mã vào EEPROM tại vị trí index * 224.
            cipher.doFinal(chunkBuf, (short) 0, padded, store(target), (short) (index * CardConst.CHUNK));
        } finally {
            // Luôn xóa bản rõ khỏi bộ đệm, kể cả khi mã hóa lỗi.
            Util.arrayFillNonAtomic(chunkBuf, (short) 0, CardConst.CHUNK, (byte) 0);
        }
        // Cộng dồn bản rõ (không gồm phần đệm) vào SHA-256 để so ở COMMIT_WRITE.
        digest.update(buf, off, len);
        // Tăng số chunk kế tiếp và số byte đã ghi.
        sess[S_NEXT] = (byte) (index + 1);
        Util.setShort(sess, S_WRITTEN, (short) (written + len));
    }

    /**
     * COMMIT_WRITE (chữ ký đã được xác minh): buf[hashOff..+32] là SHA-256 của bản rõ,
     * len là độ dài khai báo. Chỉ thành công khi mọi chunk đã được ghi và hash khớp.
     * Phiên ghi luôn kết thúc; nếu thất bại thì đích vẫn rỗng. Ném 6A80 khi không khớp.
     */
    void commit(byte target, byte[] buf, short hashOff, short len) {
        checkTarget(target);
        // Phải đang có phiên ghi cho đúng đích này.
        if (sess[S_TARGET] != target) {
            ISOException.throwIt(CardConst.SW_BAD_STATE);
        }
        short decl = Util.getShort(sess, S_DECL);
        // Điều kiện đủ dữ liệu: đã ghi đủ số byte khai báo, độ dài server ký bằng độ dài khai báo,
        // và số chunk đã ghi = ceil(len / 224).
        boolean ok = Util.getShort(sess, S_WRITTEN) == decl && decl == len
                && sess[S_NEXT] == (byte) ((short) (len + CardConst.CHUNK - 1) / CardConst.CHUNK);
        // Kết thúc SHA-256 cộng dồn, kết quả 32 byte vào hash.
        digest.doFinal(hash, (short) 0, (short) 0, hash, (short) 0);
        // So hash tính trên thẻ với hash server đã ký (toàn vẹn: đúng nội dung server duyệt).
        ok = ok && Util.arrayCompare(hash, (short) 0, buf, hashOff, (short) 32) == 0;
        // Đóng phiên ghi dù thành công hay thất bại.
        endSession();
        // Xóa hash khỏi RAM.
        Util.arrayFillNonAtomic(hash, (short) 0, (short) 32, (byte) 0);
        // Không khớp: báo lỗi, độ dài vẫn là 0 nên đích vẫn rỗng (không để lại dữ liệu ghi dở).
        if (!ok) {
            ISOException.throwIt(CardConst.SW_BAD_DATA);
        }
        // Khớp: chốt độ dài trong transaction; từ đây dữ liệu mới đọc được.
        JCSystem.beginTransaction();
        Util.setShort(lens, lenOff(target), len);
        JCSystem.commitTransaction();
    }

    /**
     * READ_DATA chunk: giải mã chunk số index vào out[off..], trả về độ dài bản rõ
     * (chunk cuối được cắt theo độ dài đã commit). 6A88 nếu rỗng, 6A86 nếu ngoài phạm vi.
     */
    short readChunk(byte target, byte index, AESKey dek, byte[] out, short off) {
        checkTarget(target);
        // Độ dài đã chốt của đích.
        short len = Util.getShort(lens, lenOff(target));
        // Chưa có dữ liệu (chưa từng commit hoặc đang ghi dở).
        if (len == 0) {
            ISOException.throwIt(CardConst.SW_NOT_FOUND);
        }
        // Số chunk = ceil(len / 224); index phải nằm trong [0, chunks).
        short chunks = (short) ((short) (len + CardConst.CHUNK - 1) / CardConst.CHUNK);
        if (index < 0 || index >= chunks) {
            ISOException.throwIt(CardConst.SW_BAD_P1P2);
        }
        // Vị trí bắt đầu của chunk trong mảng bản mã.
        short start = (short) (index * CardConst.CHUNK);
        // Số byte bản rõ thật của chunk (chunk cuối có thể ngắn hơn 224).
        short n = (short) (len - start);
        if (n > CardConst.CHUNK) {
            n = CardConst.CHUNK;
        }
        // Số byte bản mã cần giải mã (làm tròn lên bội số 16).
        short padded = (short) ((short) (n + 15) & 0x7FF0);
        // Dựng lại IV của chunk giống lúc ghi: IV gốc, byte cuối XOR index.
        Util.arrayCopyNonAtomic(iv, ivOff(target), ivTmp, (short) 0, (short) 16);
        ivTmp[15] = (byte) (ivTmp[15] ^ index);
        // Giải mã AES-CBC bằng DEK của phiên vào out (buffer APDU).
        cipher.init(dek, Cipher.MODE_DECRYPT, ivTmp, (short) 0, (short) 16);
        cipher.doFinal(store(target), start, padded, out, off);
        // Chỉ trả n byte: phần đệm 0x00 bị bỏ đi.
        return n;
    }

    /** Đóng phiên ghi hiện tại và reset bộ băm. */
    private void endSession() {
        // Không còn đích nào đang ghi: WRITE_CHUNK/COMMIT_WRITE sau đó sẽ bị từ chối.
        sess[S_TARGET] = 0;
        // Bỏ trạng thái SHA-256 đang cộng dồn.
        digest.reset();
    }

    /** TERMINATE: xóa bản mã, IV và độ dài đã lưu. */
    void wipe() {
        endSession();
        // Ghi đè 0 toàn bộ bản mã hồ sơ và ảnh.
        Util.arrayFillNonAtomic(profile, (short) 0, CardConst.PROFILE_MAX, (byte) 0);
        Util.arrayFillNonAtomic(photo, (short) 0, CardConst.PHOTO_MAX, (byte) 0);
        // Xóa IV và độ dài: cả hai đích trở thành rỗng.
        Util.arrayFillNonAtomic(iv, (short) 0, (short) 32, (byte) 0);
        Util.arrayFillNonAtomic(lens, (short) 0, (short) 4, (byte) 0);
    }
}
