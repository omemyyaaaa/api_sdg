require("dotenv").config();
const express = require("express");
const router = express.Router();

// GET /history/:userId -> ดึงประวัติภารกิจที่ผู้ใช้อัปโหลด, เสร็จสิ้นแล้ว, และยังไม่ได้เผยแพร่
router.get("/:userId", async (req, res) => {
  try {
    const pool = req.app.get("db"); // ดึง connection pool จาก app
    const { userId } = req.params; // รับ userId จาก URL parameter

    // ตรวจสอบว่ามี userId ส่งมาหรือไม่
    if (!userId) {
      return res.status(400).json({ success: false, error: "กรุณาระบุ User ID" });
    }

    const query = `
      SELECT 
        upload_id, -- สมมติว่า Primary Key ของตารางคือ 'upload_id'
        image_url,
        descript,
        tasks,
        uploaded_date,
        points_awarded, -- <-- 1. เพิ่มคอลัมน์คะแนน
        feedback  
      FROM upload
      WHERE 
        id = $1 AND                       -- 1. กรองตาม ID ของผู้ใช้
        status = 'completed' AND          -- 2. กรองเฉพาะ status ที่เป็น 'completed'
        publish_status IS NULL            -- 3. กรองเฉพาะ publish_status ที่เป็น NULL
      ORDER BY uploaded_date DESC;        -- เรียงลำดับตามวันที่อัปโหลดล่าสุด
    `;

    // ส่ง query พร้อมกับ parameter ไปยังฐานข้อมูล
    const { rows } = await pool.query(query, [userId]);

    // ส่งข้อมูลที่ได้กลับไปเป็น JSON
    res.json({ success: true, history: rows });

  } catch (err) {
    console.error("❌ Error fetching user history:", err);
    res.status(500).json({ success: false, error: "เกิดข้อผิดพลาดในการดึงข้อมูลประวัติ" });
  }
});

router.patch("/:uploadId/publish", async (req, res) => {
  try {
    const pool = req.app.get("db");
    const { uploadId } = req.params;

    if (!uploadId) {
      return res.status(400).json({ success: false, error: "กรุณาระบุ Upload ID" });
    }

    const query = `
      UPDATE upload
      SET publish_status = 'allow'
      WHERE upload_id = $1
      RETURNING upload_id; -- ส่ง ID กลับเพื่อยืนยันการอัปเดต
    `;

    const result = await pool.query(query, [uploadId]);

    // ตรวจสอบว่ามีการอัปเดตแถวข้อมูลจริงหรือไม่
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: "ไม่พบรายการที่ต้องการอัปเดต" });
    }

    res.json({ success: true, message: "โพสต์สำเร็จแล้ว", updated_id: result.rows[0].upload_id });

  } catch (err) {
    console.error("❌ Error publishing post:", err);
    res.status(500).json({ success: false, error: "เกิดข้อผิดพลาดในการโพสต์" });
  }
});


module.exports = router;