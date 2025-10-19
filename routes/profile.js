const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");

// ตั้งค่า multer สำหรับอัปโหลดรูป
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = path.join(__dirname, "../uploads"); 
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const uniqueName = Date.now() + "-" + Math.round(Math.random() * 1e9) + ext;
    cb(null, uniqueName);
  }
});
const upload = multer({ storage });

// GET /profile/:id → ดึงข้อมูลผู้ใช้จากตาราง register ตาม id
router.get("/:id", async (req, res) => {
  const pool = req.app.get("db");
  const { id } = req.params;

  try {
    const result = await pool.query(
      `SELECT username, email, phonenumber, birthdate, points, profile_url 
       FROM register
       WHERE id = $1`,
      [id]
    );

    if (result.rows.length > 0) {
      res.json({ success: true, profile: result.rows[0] });
    } else {
      res.status(404).json({ success: false, profile: null, message: "ไม่พบข้อมูลผู้ใช้" });
    }
  } catch (err) {
    console.error("Profile GET error:", err); // เพิ่ม prefix เพื่อระบุแหล่งที่มาของ error
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// POST /profile/upload/:id → อัปโหลดรูปโปรไฟล์
router.post("/upload/:id", upload.single("profile"), async (req, res) => {
  const pool = req.app.get("db");
  const { id } = req.params;
  const profileFile = req.file;

  if (!profileFile) {
    return res.status(400).json({ success: false, message: "กรุณาเลือกไฟล์รูป" });
  }

  const profileUrl = `/uploads/${profileFile.filename}`;

  try {
    const updateResult = await pool.query( // เพิ่มการเก็บผลลัพธ์เพื่อตรวจสอบ
      `UPDATE register
       SET profile_url = $1
       WHERE id = $2
       RETURNING id;`, // ✅ เพิ่ม RETURNING id เพื่อตรวจสอบว่ามีแถวถูกอัปเดตหรือไม่
      [profileUrl, id]
    );

    if (updateResult.rowCount > 0) {
      res.json({ success: true, profile_url: profileUrl, message: "อัปโหลดรูปโปรไฟล์สำเร็จ" });
    } else {
      res.status(404).json({ success: false, message: "ไม่พบผู้ใช้หรือไม่มีการเปลี่ยนแปลง" }); // ผู้ใช้อาจไม่มีอยู่จริง
    }
    
  } catch (err) {
    console.error("Profile upload error:", err); // เพิ่ม prefix เพื่อระบุแหล่งที่มาของ error
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดขณะอัปโหลด" });
  }
});

router.put("/:id", async (req, res) => {
  const pool = req.app.get("db");
  const { id } = req.params;
  const { username, email, phonenumber } = req.body;

  if (!username || !email || !phonenumber) {
    return res.status(400).json({ success: false, message: "กรุณาส่งข้อมูลให้ครบถ้วน" });
  }

  // ใช้ client จาก pool เพื่อจัดการ Transaction
  const client = await pool.connect();

  try {
    // 1. เริ่ม Transaction
    await client.query('BEGIN');

    // 2. อัปเดตตาราง 'register'
    const updateRegisterQuery = `
      UPDATE register
      SET username = $1, email = $2, phonenumber = $3
      WHERE id = $4
      RETURNING id, username, email, phonenumber;
    `;
    const registerResult = await client.query(updateRegisterQuery, [username, email, phonenumber, id]);

    // ถ้าไม่พบ user ในตาราง register ให้ rollback และส่ง error
    if (registerResult.rowCount === 0) {
      throw new Error("ไม่พบข้อมูลผู้ใช้");
    }

    // 3. อัปเดตตาราง 'login' (อัปเดตเฉพาะ email)
    const updateLoginQuery = `
      UPDATE login
      SET email = $1
      WHERE id = $2;
    `;
    await client.query(updateLoginQuery, [email, id]);

    // 4. ถ้าทุกอย่างสำเร็จ ให้ Commit Transaction
    await client.query('COMMIT');

    res.json({ 
      success: true, 
      message: "อัปเดตโปรไฟล์สำเร็จ",
      profile: registerResult.rows[0] 
    });

  } catch (err) {
    // 5. หากเกิดข้อผิดพลาด ให้ Rollback Transaction
    await client.query('ROLLBACK');

    console.error("Profile PUT error (Transaction Rolled Back):", err);
    
    if (err.message === "ไม่พบข้อมูลผู้ใช้") {
        res.status(404).json({ success: false, message: "ไม่พบข้อมูลผู้ใช้" });
    } else {
        res.status(500).json({ success: false, message: "Server error" });
    }

  } finally {
    // 6. คืน client กลับสู่ pool ไม่ว่าจะสำเร็จหรือล้มเหลว
    client.release();
  }
});

router.get("/:id/activities", async (req, res) => {
  const pool = req.app.get("db");
  const { id } = req.params;

  try {
    const query = `
      SELECT
        (SELECT COUNT(*) FROM user_tasks WHERE user_id = $1)::int +
        (SELECT COUNT(*) FROM upload WHERE id = $1 AND status = 'completed')::int -- <-- เพิ่มเงื่อนไขตรงนี้
      AS total_activities;
    `;

    const result = await pool.query(query, [id]);
    const totalActivities = result.rows[0].total_activities;

    res.json({ success: true, total_activities: totalActivities });

  } catch (err) {
    console.error("❌ Error counting user activities:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});


module.exports = router;