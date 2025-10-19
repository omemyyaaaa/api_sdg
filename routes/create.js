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

// GET: ดึงข้อมูลภารกิจทั้งหมด
router.get("/all", async (req, res) => {
  try {
    const pool = req.app.get("db");
    const query = `
      SELECT 
        t.id AS task_id,
        t.title,         -- ADDED
        t.location,      -- ADDED
        t.participants,
        t.activity_date,
        t.image,
        t.description,
        t.points,
        json_agg(s.number ORDER BY s.number) AS sdgs
      FROM tasks t
      LEFT JOIN task_sdgs ts ON t.id = ts.task_id
      LEFT JOIN sdgs s ON ts.sdg_id = s.id
      GROUP BY t.id
      ORDER BY t.activity_date DESC;
    `;
    const { rows } = await pool.query(query);
    res.json({ success: true, tasks: rows });
  } catch (err) {
    console.error("❌ Error fetching tasks with SDGs:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// POST: สร้างภารกิจใหม่
router.post("/create", upload.single("image"), async (req, res) => {
  try {
    const pool = req.app.get("db");
    // ADDED: รับ title และ location จาก req.body
    let { title, location, participants, activity_date, description, points, sdgs } = req.body;
    const file = req.file;

    // ADDED: เพิ่ม title และ location ในการตรวจสอบข้อมูล
    if (!title || !location || !participants || !activity_date || !description || !sdgs) {
      return res.status(400).json({ error: "กรุณากรอกข้อมูลให้ครบ" });
    }

    const sdgList = sdgs.split(",").map(s => parseInt(s.replace("SDG", ""), 10));
    let publicUrl = null;

    if (file) {
      const fileName = Date.now() + "-" + file.originalname;
      const { error: uploadError } = await supabase.storage
        .from("tasks")
        .upload(fileName, file.buffer, { contentType: file.mimetype });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("tasks").getPublicUrl(fileName);
      publicUrl = data.publicUrl;
    }

    // ADDED: เพิ่ม title, location ในคำสั่ง INSERT
    const queryTask = `
      INSERT INTO tasks (title, location, participants, activity_date, image, description, points)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *;
    `;
    // ADDED: เพิ่มตัวแปร title, location ใน array ของ values
    const valuesTask = [
      title,
      location,
      parseInt(participants, 10),
      activity_date,
      publicUrl,
      description,
      parseInt(points || "0", 10)
    ];

    const resultTask = await pool.query(queryTask, valuesTask);
    const task = resultTask.rows[0];

    for (const sdgNumber of sdgList) {
      const { rows } = await pool.query(
        `SELECT id FROM sdgs WHERE id=$1`, [sdgNumber]
      );
      if (rows.length > 0) {
        const sdgId = rows[0].id;
        await pool.query(
          `INSERT INTO task_sdgs (task_id, sdg_id) VALUES ($1, $2)`,
          [task.id, sdgId]
        );
      }
    }
    res.status(201).json({ message: "สร้างภารกิจเรียบร้อย ✅", task });
  } catch (err) {
    console.error("❌ Error creating task:", err);
    res.status(500).json({ error: "เกิดข้อผิดพลาดในการสร้างภารกิจ" });
  }
});

module.exports = router;