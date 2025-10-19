require("dotenv").config();
const express = require("express");
const multer = require("multer");
const { createClient } = require("@supabase/supabase-js");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE
);

router.post("/", upload.single("image"), async (req, res) => {
  try {
    const pool = req.app.get("db");
    // รับค่า 'tasks' ที่ตอนนี้จะมาเป็น String เช่น "1,13,15"
    const { userId, descript, tasks } = req.body; 
    const file = req.file;

    if (!file) return res.status(400).json({ error: "No file uploaded" });
    if (!userId) return res.status(400).json({ error: "No userId provided" });

    // ✅ **จุดที่แก้ไข:** แปลง String "1,13,15" ให้กลายเป็น Array ['1', '13', '15']
    // ถ้า tasks เป็น null หรือว่างเปล่า ให้ใช้ Array ว่างแทน
    const tasksArray = tasks ? tasks.split(',') : [];

    const fileName = Date.now() + "-" + file.originalname;

    // อัปโหลดรูปไป Supabase (เหมือนเดิม)
    const { error: uploadError } = await supabase.storage
      .from("upload")
      .upload(fileName, file.buffer, { contentType: file.mimetype });

    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from("upload").getPublicUrl(fileName);
    const publicUrl = data.publicUrl;

    // บันทึกลง Postgres (ส่ง tasksArray เข้าไปแทน)
    // ไดรเวอร์ 'pg' จะแปลง JavaScript Array ให้เป็น PostgreSQL Array โดยอัตโนมัติ
    await pool.query(
      `INSERT INTO upload (id, image_url, descript, tasks, uploaded_date) 
       VALUES ($1, $2, $3, $4, CURRENT_DATE)`,
      [userId, publicUrl, descript, tasksArray] // <--- ใช้ tasksArray ตรงนี้
    );

    res.json({ message: "Upload success", url: publicUrl });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Upload failed" });
  }
});

module.exports = router;