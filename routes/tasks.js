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

// --- โค้ดส่วนอื่นๆ เหมือนเดิม ---
// GET /tasks/ -> ดึง tasks ทั้งหมดพร้อม SDGs, title, และ location
router.get("/", async (req, res) => {
  try {
    const pool = req.app.get("db");
    const query = `
      SELECT 
        t.id AS task_id,
        t.title,
        t.location,
        t.participants,
        t.activity_date,
        t.image,
        t.description,
        t.points,
        t.status, -- ADDED: ดึง status ที่เก็บไว้ใน DB
        json_agg(s.number ORDER BY s.number) AS sdgs,
        
        (SELECT COUNT(*) FROM user_tasks ut WHERE ut.task_id = t.id)::int AS current_participants,
        
        
        -- ADDED: คำนวณสถานะล่าสุดให้อัตโนมัติ
CASE
  WHEN t.status = 'completed' THEN 'completed'
  WHEN t.status = 'cancelled' THEN 'cancelled'
  ELSE t.status
END AS calculated_status

      FROM tasks t
      LEFT JOIN task_sdgs ts ON t.id = ts.task_id
      LEFT JOIN sdgs s ON ts.sdg_id = s.id
      GROUP BY t.id
      ORDER BY t.activity_date DESC;
    `;

    const { rows } = await pool.query(query);
    res.json({ success: true, tasks: rows });
  } catch (err) {
    console.error("❌ Error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// POST /tasks/create -> สร้าง task ใหม่พร้อม title และ location
router.post("/create", upload.single("image"), async (req, res) => {
  try {
    const pool = req.app.get("db");
    // ADDED: รับ title และ location จาก req.body
    let { title, location, participants, activity_date, description, points, sdgs } = req.body;
    const file = req.file;

    // ADDED: เพิ่ม title และ location ในการตรวจสอบข้อมูล
    if (!title || !location || !participants || !activity_date || !description || !sdgs) {
      return res.status(400).json({ error: "กรุณากรอกข้อมูลให้ครบทุกช่อง" });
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
      parseInt(points || "0", 10),
    ];

    const resultTask = await pool.query(queryTask, valuesTask);
    const task = resultTask.rows[0];

    // map task <-> SDGs
    for (const sdgNumber of sdgList) {
      const { rows } = await pool.query(`SELECT id FROM sdgs WHERE id=$1`, [sdgNumber]);
      if (rows.length > 0) {
        const sdgId = rows[0].id;
        await pool.query(`INSERT INTO task_sdgs (task_id, sdg_id) VALUES ($1, $2)`, [task.id, sdgId]);
      }
    }

    res.status(201).json({ message: "สร้างภารกิจเรียบร้อย ✅", task });
  } catch (err) {
    console.error("❌ Error creating task:", err);
    res.status(500).json({ error: "เกิดข้อผิดพลาดในการสร้างภารกิจ" });
  }
});

router.patch("/:id/complete", async (req, res) => {
  const { id } = req.params;
  const pool = req.app.get("db");

  try {
    const query = `
      UPDATE tasks 
      SET status = 'completed'  -- ตั้งค่า status เป็น completed โดยตรง
      WHERE id = $1 
      RETURNING *;
    `;
    const { rows } = await pool.query(query, [id]);

    if (rows.length === 0) {
      return res.status(404).json({ error: "ไม่พบภารกิจที่ต้องการอัปเดต" });
    }

    res.status(200).json({ message: "ภารกิจเสร็จสิ้นแล้ว", task: rows[0] });

  } catch (err) {
    console.error("❌ Error completing task:", err);
    res.status(500).json({ error: "เกิดข้อผิดพลาดในการอัปเดตสถานะ" });
  }
});


// GET /tasks/sdg/:sdgId -> ดึง tasks ทั้งหมดที่เกี่ยวข้องกับ SDG ที่ระบุ
router.get("/sdg/:sdgId", async (req, res) => {
  try {
    const { sdgId } = req.params;
    const { userId } = req.query; 

    const pool = req.app.get("db");

    if (!userId) {
        return res.status(400).json({ success: false, message: "User ID is required" });
    }

    const query = `
      SELECT 
        t.id AS task_id, t.title, t.location, t.participants, t.activity_date,
        t.image, t.description, t.points, t.status,
        (SELECT COUNT(*) FROM user_tasks ut WHERE ut.task_id = t.id)::int AS current_participants,
        json_agg(s.number ORDER BY s.number) AS sdgs,
        
        EXISTS (
            SELECT 1 FROM user_tasks 
            WHERE user_id = $2 AND task_id = t.id
        ) AS is_joined,

        (SELECT COUNT(*) FROM user_tasks ut WHERE ut.task_id = t.id) >= t.participants AS is_full,

        CASE
          WHEN t.status = 'completed' THEN 'completed'
          WHEN t.status = 'cancelled' THEN 'cancelled'
          WHEN t.activity_date < CURRENT_DATE THEN 'past_due'
          ELSE t.status
        END AS calculated_status
      FROM tasks t
      LEFT JOIN task_sdgs ts ON t.id = ts.task_id
      LEFT JOIN sdgs s ON ts.sdg_id = s.id
      WHERE t.id IN (
        SELECT task_id FROM task_sdgs WHERE sdg_id = $1
      )
      GROUP BY t.id
      ORDER BY t.activity_date DESC;
    `;

    const { rows } = await pool.query(query, [sdgId, userId]);

    res.json({ success: true, tasks: rows });

  } catch (err) {
    console.error("❌ Error fetching tasks by SDG:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});
router.get("/sdg/:sdgId/summary", async (req, res) => {
  try {
    const { sdgId } = req.params;
    const pool = req.app.get("db");

    const query = `
      SELECT
        CASE
          WHEN t.status = 'completed' THEN 'completed'
          WHEN t.activity_date < CURRENT_DATE THEN 'past_due'
          ELSE 'upcoming'
        END AS status_category,
        COUNT(t.id) as count
      FROM tasks t
      JOIN task_sdgs ts ON t.id = ts.task_id
      WHERE ts.sdg_id = $1 AND t.status != 'cancelled'
      GROUP BY status_category;
    `;

    const { rows } = await pool.query(query, [sdgId]);
 
    const summary = {
      completed: 0,
      upcoming: 0,
      past_due: 0,
    };

    for (const row of rows) {
      if (summary.hasOwnProperty(row.status_category)) {
        summary[row.status_category] = parseInt(row.count, 10);
      }
    }
 
    const responseData = {
      completed: summary.completed,
      not_completed: summary.upcoming + summary.past_due
    };

    res.json(responseData);

  } catch (err) {
    console.error("❌ Error fetching SDG summary:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});
 
router.get("/status/upcoming", async (req, res) => {
  try {
    const pool = req.app.get("db");
    
    const query = `
      SELECT 
        t.id AS task_id,
        t.title,
        t.location,
        t.participants,
        t.activity_date,
        t.image,
        t.description,
        t.points,
        t.status,
        json_agg(s.number ORDER BY s.number) AS sdgs,
        (SELECT COUNT(*) FROM user_tasks ut WHERE ut.task_id = t.id)::int AS current_participants
      FROM tasks t
      LEFT JOIN task_sdgs ts ON t.id = ts.task_id
      LEFT JOIN sdgs s ON ts.sdg_id = s.id
      WHERE 
        t.status = 'upcoming' AND t.activity_date >= CURRENT_DATE
      GROUP BY t.id
      ORDER BY t.activity_date ASC;
    `;

    const { rows } = await pool.query(query);
    res.json({ success: true, tasks: rows });

  } catch (err) {
    console.error("❌ Error fetching upcoming tasks:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

router.get("/status/completed", async (req, res) => {
  try {
    const pool = req.app.get("db");
    
    const query = `
      SELECT COUNT(*) AS completed_count 
      FROM tasks 
      WHERE status = 'completed';
    `;

    const { rows } = await pool.query(query);
 
    const count = parseInt(rows[0].completed_count, 10);

    res.json({ success: true, count: count });

  } catch (err) {
    console.error("❌ Error counting completed tasks:", err);
    res.status(500).json({ success: false, message: "Server error", count: 0 });
  }
});

// ✅✅✅ START: เพิ่มฟังก์ชันเข้าร่วมภารกิจ ✅✅✅
router.post("/join", async (req, res) => {
    const { userId, taskId } = req.body;
    const pool = req.app.get("db");

    if (!userId || !taskId) {
        return res.status(400).json({ message: "User ID และ Task ID เป็นสิ่งจำเป็น" });
    }

    try {
        const checkQuery = 'SELECT * FROM user_tasks WHERE user_id = $1 AND task_id = $2';
        const { rows } = await pool.query(checkQuery, [userId, taskId]);

        if (rows.length > 0) {
            return res.status(409).json({ message: 'คุณได้เข้าร่วมภารกิจนี้แล้ว' }); // 409 Conflict
        }

        const insertQuery = 'INSERT INTO user_tasks (user_id, task_id) VALUES ($1, $2) RETURNING *';
        const result = await pool.query(insertQuery, [userId, taskId]);
        
        res.status(201).json({ success: true, message: "เข้าร่วมภารกิจสำเร็จ", participation: result.rows[0] });

    } catch (err) {
        console.error("❌ Error joining task:", err);
        res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดในฝั่งเซิร์ฟเวอร์" });
    }
});
// ✅✅✅ END: เพิ่มฟังก์ชันเข้าร่วมภารกิจ ✅✅✅

// ฟังก์ชันยกเลิกการเข้าร่วมภารกิจ
router.delete("/cancel", async (req, res) => {
    const { userId, taskId } = req.body;
    const pool = req.app.get("db");

    if (!userId || !taskId) {
        return res.status(400).json({ message: "User ID และ Task ID เป็นสิ่งจำเป็น" });
    }

    try {
        const deleteQuery = `
            DELETE FROM user_tasks 
            WHERE user_id = $1 AND task_id = $2
        `;
        
        const result = await pool.query(deleteQuery, [userId, taskId]);

        if (result.rowCount > 0) {
            res.status(200).json({ success: true, message: "ยกเลิกการเข้าร่วมสำเร็จ" });
        } else {
            res.status(404).json({ success: false, message: "ไม่พบข้อมูลการเข้าร่วมที่จะยกเลิก" });
        }

    } catch (err) {
        console.error("❌ Error cancelling participation:", err);
        res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดในฝั่งเซิร์ฟเวอร์" });
    }
});

router.get("/:taskId/participants", async (req, res) => {
  const { taskId } = req.params;
  const pool = req.app.get("db");

  try {
    const query = `
      SELECT 
        r.id AS user_id, 
        r.username, -- หรือ name, email ก็ได้
        r.image, -- หรือ profile_image
        -- ตรวจสอบว่ามี user คนนี้ใน points_log สำหรับ task นี้หรือยัง
        EXISTS (
          SELECT 1 
          FROM points_log pl
          WHERE pl.user_id = ut.user_id AND pl.task_id = ut.task_id
        ) AS is_scored
      FROM 
        user_tasks ut
      JOIN 
        register r ON ut.user_id = r.id
      WHERE 
        ut.task_id = $1
      ORDER BY 
        r.username;
    `;
    
    const { rows } = await pool.query(query, [taskId]);
    res.json({ success: true, participants: rows });

  } catch (err) {
    console.error("❌ Error fetching task participants:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;