require("dotenv").config();
const express = require("express");
const router = express.Router();

// GET /posts -> ดึงโพสต์ทั้งหมดสำหรับหน้า Public Feed
router.get("/", async (req, res) => {
  try {
    const pool = req.app.get("db");

    // Query เพื่อดึงข้อมูลจากตาราง upload และ JOIN กับตาราง register
    const query = `
      SELECT 
        u.upload_id,
        u.image_url,
        u.descript,
        u.tasks,
        u.uploaded_date,
        r.username,       -- ดึง username จากตาราง register
        r.profile_url    -- ดึง profile_url จากตาราง register
      FROM 
        upload AS u
      INNER JOIN 
        register AS r ON u.id = r.id  -- เชื่อมสองตารางด้วย user id
      WHERE 
        u.status = 'completed' AND
        u.publish_status = 'allow'    -- กรองเอาเฉพาะโพสต์ที่ถูกเผยแพร่แล้ว
      ORDER BY 
        u.uploaded_date DESC;         -- เรียงตามวันที่ล่าสุดขึ้นก่อน
    `;

    const { rows } = await pool.query(query);

    res.json({ success: true, posts: rows });

  } catch (err) {
    console.error("❌ Error fetching public posts:", err);
    res.status(500).json({ success: false, error: "เกิดข้อผิดพลาดในการดึงข้อมูลโพสต์" });
  }
});

router.patch("/:id/block", async (req, res) => {
  try {
    const { id } = req.params; // ดึง post_id จาก URL (เช่น /posts/123/block)
    const pool = req.app.get("db");

    // Query เพื่ออัปเดตแค่คอลัมน์ publish_status
    const query = `
      UPDATE upload
      SET publish_status = 'block'
      WHERE upload_id = $1
      RETURNING *; -- ส่งข้อมูลแถวที่อัปเดตแล้วกลับไป
    `;

    const { rows } = await pool.query(query, [id]);

    // ตรวจสอบว่ามีโพสต์ที่ถูกอัปเดตหรือไม่
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "ไม่พบโพสต์ที่ต้องการอัปเดต" });
    }

    res.json({ success: true, message: "โพสต์ถูกบล็อกเรียบร้อยแล้ว", post: rows[0] });

  } catch (err) {
    console.error("❌ Error blocking post:", err);
    res.status(500).json({ success: false, error: "เกิดข้อผิดพลาดในการอัปเดตสถานะโพสต์" });
  }
});

module.exports = router;