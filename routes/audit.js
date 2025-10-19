const express = require("express");
const router = express.Router();

// ...

// แก้ไข Endpoint สำหรับดึงข้อมูล user เดียว
router.get("/user/:userId", async (req, res) => {
  try {
    const pool = req.app.get("db"); 
    const { userId } = req.params;

    if (isNaN(parseInt(userId))) {
      return res.status(400).json({ error: "Invalid user ID format." });
    }

    const selectQuery = `
      SELECT 
        u.id AS user_id, -- นี่คือ id จากตาราง upload ซึ่งก็คือ user_id
        r.username,
        r.profile_url,
        u.image_url,
        u.descript,
        u.tasks,
        upload AS u
      INNER JOIN 
        register AS r ON u.id = r.id -- ✅✅✅ แก้ไขเงื่อนไขการ JOIN ตรงนี้
      WHERE 
        u.id = $1 -- ✅ และแก้เงื่อนไข WHERE ให้เช็คจาก u.id
      ORDER BY 
        u.uploaded_date DESC;
    `;
    
    const { rows: uploadsWithUser } = await pool.query(selectQuery, [userId]);

    if (uploadsWithUser.length === 0) {
      return res.status(404).json({ message: `No uploads found for user ID: ${userId}` });
    }

    res.status(200).json(uploadsWithUser);
  } catch (err) {
    console.error("Audit/Fetch User Uploads Error:", err);
    res.status(500).json({ error: "Failed to fetch uploads" });
  }
});

// แก้ไข Endpoint สำหรับดึงข้อมูลทั้งหมด (Admin)
router.get("/all", async (req, res) => {
  try {
    const pool = req.app.get("db");
    const selectQuery = `
      SELECT 
        u.upload_id,
        u.id AS user_id,   -- ✅ แก้ไข: เลือก u.id แล้วตั้งชื่อเป็น user_id
        r.username,
        r.profile_url,
        u.image_url,
        u.descript,
        u.tasks,
        u.status,
        u.uploaded_date
      FROM 
        upload AS u
      INNER JOIN 
        register AS r ON u.id = r.id -- ✅ แก้ไข: เชื่อมกันด้วย u.id และ r.id
      WHERE 
        u.status = 'upcoming'
      ORDER BY 
        u.uploaded_date DESC;
    `;
    const { rows } = await pool.query(selectQuery);
    res.status(200).json(rows);
  } catch (err) {
    console.error("Fetch Upcoming Uploads Error:", err);
    res.status(500).json({ error: "Failed to fetch uploads." });
  }
});

router.post("/:userId/add-points", async (req, res) => {
  try {
    const { userId } = req.params;
    const { points } = req.body; // รับคะแนนที่ต้องการจะ "บวกเพิ่ม"
    const pool = req.app.get("db");

    // -- ตรวจสอบข้อมูล --
    if (isNaN(parseInt(userId))) {
      return res.status(400).json({ error: "Invalid user ID." });
    }
    if (points === undefined || isNaN(parseInt(points))) {
      return res.status(400).json({ error: "Points are required and must be a number." });
    }

    // ✅✅✅ หัวใจหลัก: อัปเดตตาราง register โดยการ "บวกคะแนนเพิ่ม" ✅✅✅
    const updateQuery = `
      UPDATE register 
      SET points = points + $1 
      WHERE id = $2 
      RETURNING *;
    `;
    // points = points + $1 คือการนำคะแนนเดิมมาบวกด้วยคะแนนใหม่ที่ส่งมา

    const { rows } = await pool.query(updateQuery, [points, userId]);

    if (rows.length === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    res.status(200).json({ message: "Points added successfully", data: rows[0] });

  } catch (err) {
    console.error("Add Points Error:", err);
    res.status(500).json({ error: "Failed to add points." });
  }
});

router.post("/:uploadId/complete", async (req, res) => {
    const { uploadId } = req.params;
    
    // ✅ 1. รับค่า 'feedback' เพิ่มจาก req.body
    const { points, feedback } = req.body; 
    const pool = req.app.get("db");

    if (points === undefined || points === null) {
        return res.status(400).json({ message: "Points are required" });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        // ✅ 2. อัปเดตคำสั่ง UPDATE ให้นำค่า feedback ไปบันทึกด้วย
        // (สมมติว่าคุณมีคอลัมน์ status และ points_awarded)
        const updateUploadQuery = `
            UPDATE upload 
            SET status = 'completed', points_awarded = $1, feedback = $2
            WHERE upload_id = $3
        `;
        // หมายเหตุ: ถ้าชื่อคอลัมน์คะแนนของคุณไม่ใช่ 'points_awarded' ให้เปลี่ยนตามจริง
        await client.query(updateUploadQuery, [points, feedback, uploadId]);
        
        // (ส่วนเสริม) อัปเดตคะแนนรวมของผู้ใช้ในตาราง register
        const getUserIdQuery = 'SELECT id FROM upload WHERE upload_id = $1';
        const userResult = await client.query(getUserIdQuery, [uploadId]);
        
        if (userResult.rows.length > 0) {
            const userId = userResult.rows[0].id;
            const updateUserScoreQuery = `
                UPDATE register
                SET points = points + $1
                WHERE id = $2
            `;
            // หมายเหตุ: คุณต้องมีคอลัมน์ 'total_score' ในตาราง 'register'
            await client.query(updateUserScoreQuery, [points, userId]);
        }

        await client.query("COMMIT");
        res.status(200).json({ message: "Upload approved and feedback sent." });

    } catch (err) {
        await client.query("ROLLBACK");
        console.error("Error completing audit:", err);
        res.status(500).json({ message: "Server error during audit completion" });
    } finally {
        client.release();
    }
});

module.exports = router;