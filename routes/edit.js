require("dotenv").config();
const express = require("express");
const multer = require("multer");
const { createClient } = require("@supabase/supabase-js");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// Supabase client
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE
);

// PUT: แก้ไขภารกิจตาม ID
router.put("/:id", upload.single("image"), async (req, res) => {
  const pool = req.app.get("db");
  const { id } = req.params;
  let { participants, activity_date, description, points, sdgs } = req.body;
  const file = req.file;

  if (!participants || !activity_date || !description || !sdgs) {
    return res.status(400).json({ error: "กรุณากรอกข้อมูลให้ครบ" });
  }

  try {
    await pool.query('BEGIN');
    const oldTaskResult = await pool.query('SELECT image FROM tasks WHERE id = $1', [id]);
    const oldImageUrl = oldTaskResult.rows[0]?.image;
    let newPublicUrl = oldImageUrl;

    if (file) {
      if (oldImageUrl) {
        const oldFileName = oldImageUrl.split('/').pop();
        try {
          await supabase.storage.from("tasks").remove([oldFileName]);
        } catch (removeError) {
          console.warn("⚠️ Could not delete old file:", removeError.message);
        }
      }

      const newFileName = Date.now() + "-" + file.originalname;
      const { error: uploadError } = await supabase.storage
        .from("tasks")
        .upload(newFileName, file.buffer, { contentType: file.mimetype });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("tasks").getPublicUrl(newFileName);
      newPublicUrl = data.publicUrl;
    }

    const sdgList = sdgs.split(",").map(s => parseInt(s.replace("SDG", "").trim(), 10));

    const queryTask = `
      UPDATE tasks
      SET participants = $1, activity_date = $2, image = $3, description = $4, points = $5
      WHERE id = $6
      RETURNING *;
    `;
    const valuesTask = [
      parseInt(participants, 10),
      activity_date,
      newPublicUrl,
      description,
      parseInt(points || "0", 10),
      id
    ];
    const resultTask = await pool.query(queryTask, valuesTask);
    const updatedTask = resultTask.rows[0];

    await pool.query('DELETE FROM task_sdgs WHERE task_id = $1', [id]);

    for (const sdgId of sdgList) {
      if (!isNaN(sdgId)) {
        await pool.query(
          `INSERT INTO task_sdgs (task_id, sdg_id) VALUES ($1, $2)`,
          [id, sdgId]
        );
      }
    }

    await pool.query('COMMIT');
    res.json({ message: "อัปเดตภารกิจเรียบร้อย ✅", task: updatedTask });

  } catch (err) {
    await pool.query('ROLLBACK');
    console.error("❌ Error updating task:", err);
    res.status(500).json({ error: "เกิดข้อผิดพลาดในการอัปเดตภารกิจ" });
  }
});

router.delete("/:id", async (req, res) => {
  const { id } = req.params;
  const pool = req.app.get("db");

  try {
    await pool.query('BEGIN');

    // 1. ดึง URL รูปภาพเก่าเพื่อนำไปลบออกจาก Storage
    const oldTaskResult = await pool.query('SELECT image FROM tasks WHERE id = $1', [id]);
    const oldImageUrl = oldTaskResult.rows[0]?.image;

    // 2. ลบข้อมูลที่เชื่อมกับ SDG ในตาราง task_sdgs ก่อน
    await pool.query('DELETE FROM task_sdgs WHERE task_id = $1', [id]);

    // 3. ลบภารกิจหลักในตาราง tasks
    const deleteResult = await pool.query('DELETE FROM tasks WHERE id = $1 RETURNING *', [id]);

    if (deleteResult.rowCount === 0) {
      // ถ้าไม่พบ task ที่มี id นี้ ให้ rollback และแจ้ง error
      await pool.query('ROLLBACK');
      return res.status(404).json({ error: "ไม่พบภารกิจที่ต้องการลบ" });
    }

    // 4. ถ้ามีรูปภาพ ให้ลบออกจาก Supabase Storage
    if (oldImageUrl) {
      const oldFileName = oldImageUrl.split('/').pop();
      const { error: removeError } = await supabase.storage.from("tasks").remove([oldFileName]);
      if (removeError) {
        // Log warning แต่ไม่หยุดการทำงาน เพราะ task ใน DB ถูกลบไปแล้ว
        console.warn("⚠️ Could not delete file from storage:", removeError.message);
      }
    }

    await pool.query('COMMIT');
    res.status(200).json({ message: "ลบภารกิจเรียบร้อย ✅" });

  } catch (err) {
    await pool.query('ROLLBACK');
    console.error("❌ Error deleting task:", err);
    res.status(500).json({ error: "เกิดข้อผิดพลาดในการลบภารกิจ" });
  }
});
// ✅✅✅ END: โค้ดส่วนที่เพิ่มเข้ามาใหม่ ✅✅✅

module.exports = router;