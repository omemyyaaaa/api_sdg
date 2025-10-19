const express = require("express");
const router = express.Router();

// POST /api/participation/join -> สำหรับให้ user กดเข้าร่วมภารกิจ
router.post("/join", async (req, res) => {
  // รับ userId และ taskId จาก body ของ request ที่ส่งมาจาก Flutter
  const { userId, taskId } = req.body;

  // ตรวจสอบข้อมูลเบื้องต้น
  if (!userId || !taskId) {
    return res.status(400).json({ success: false, message: "กรุณาระบุ userId และ taskId" });
  }

  try {
    const pool = req.app.get("db");

    // (ในอนาคต สามารถเพิ่ม Logic ตรวจสอบว่าภารกิจเต็มหรือยังได้ที่นี่)
    // เช่น SELECT COUNT(*) FROM user_tasks WHERE task_id = $1
    // แล้วเปรียบเทียบกับจำนวนผู้เข้าร่วมสูงสุดของภารกิจนั้นๆ

    const query = `
      INSERT INTO user_tasks (user_id, task_id)
      VALUES ($1, $2)
      RETURNING *;
    `;
    const { rows } = await pool.query(query, [userId, taskId]);

    res.status(201).json({ success: true, message: "เข้าร่วมภารกิจสำเร็จ!", data: rows[0] });

  } catch (err) {
    // Error code '23505' ใน PostgreSQL คือ unique_violation (พยายาม insert ข้อมูลซ้ำ)
    // ซึ่งหมายความว่าผู้ใช้คนนี้ได้เข้าร่วมภารกิจนี้ไปแล้ว
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: "คุณได้เข้าร่วมภารกิจนี้แล้ว" });
    }

    // แสดงข้อผิดพลาดบน console ของ server เพื่อการดีบัก
    console.error("❌ Error joining task:", err);

    // ตอบกลับไปยัง client ว่ามีข้อผิดพลาดเกิดขึ้น
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดบนเซิร์ฟเวอร์" });
  }
});

// DELETE /api/participation/leave -> สำหรับให้ user ยกเลิกการเข้าร่วมภารกิจ
router.delete("/leave", async (req, res) => {
  const { userId, taskId } = req.body;

  if (!userId || !taskId) {
    return res.status(400).json({ success: false, message: "กรุณาระบุ userId และ taskId" });
  }

  try {
    const pool = req.app.get("db");
    const query = `
      DELETE FROM user_tasks 
      WHERE user_id = $1 AND task_id = $2
      RETURNING *;
    `;
    const result = await pool.query(query, [userId, taskId]);

    // ตรวจสอบว่ามีการลบข้อมูลเกิดขึ้นจริงหรือไม่
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "ไม่พบข้อมูลการเข้าร่วมภารกิจนี้" });
    }

    res.status(200).json({ success: true, message: "ยกเลิกการเข้าร่วมสำเร็จ" });

  } catch (err) {
    console.error("❌ Error leaving task:", err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดบนเซิร์ฟเวอร์" });
  }
});

// GET /api/participation/user/:userId -> ดึงข้อมูลภารกิจทั้งหมดที่ user คนหนึ่งเข้าร่วม
router.get("/user/:userId", async (req, res) => {
  const { userId } = req.params;

  try {
    const pool = req.app.get("db");
    // Query นี้จะดึงข้อมูล task ทั้งหมดที่ user คนนี้เข้าร่วม
    // โดย JOIN ตาราง tasks เข้ากับ user_tasks เพื่อดึงรายละเอียดภารกิจ
    // และ JOIN กับ task_sdgs และ sdgs เพื่อดึงรายการ SDG ที่เกี่ยวข้อง
    const query = `
      SELECT 
        t.*,
        t.id as task_id,
        json_agg(DISTINCT s.number ORDER BY s.number) AS sdgs
      FROM tasks t
      JOIN user_tasks ut ON t.id = ut.task_id
      LEFT JOIN task_sdgs ts ON t.id = ts.task_id
      LEFT JOIN sdgs s ON ts.sdg_id = s.id
      WHERE ut.user_id = $1
      GROUP BY t.id;
    `;
    const { rows } = await pool.query(query, [userId]);
    res.json({ success: true, tasks: rows });

  } catch (err) {
    console.error("❌ Error fetching user's tasks:", err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดบนเซิร์ฟเวอร์" });
  }
});

// GET /api/participation/task/:taskId -> ดึงข้อมูลผู้ใช้ทั้งหมดที่เข้าร่วมภารกิจหนึ่ง
router.get("/task/:taskId", async (req, res) => {
  const { taskId } = req.params;

  try {
    const pool = req.app.get("db");
    // Query นี้จะดึงข้อมูล user ทั้งหมดที่เข้าร่วม task นี้
    // โดย JOIN ตาราง register (หรือตาราง users ของคุณ) เข้ากับ user_tasks
    const query = `
      SELECT 
        r.id, 
        r.username, 
        r.email, 
        r.profile_url,
        EXISTS (
        SELECT 1 
        FROM points_log pl
        WHERE pl.user_id = r.id AND pl.task_id = $1
        ) AS is_scored
      FROM register r
      JOIN user_tasks ut ON r.id = ut.user_id
      WHERE ut.task_id = $1;
    `;
    const { rows } = await pool.query(query, [taskId]);
    res.json({ success: true, participants: rows });

  } catch (err) {
    console.error("❌ Error fetching task participants:", err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดบนเซิร์ฟเวอร์" });
  }
});

router.post("/award", async (req, res) => {
  const { taskId, score, userIds } = req.body;

  if (!taskId || score == null || !userIds || !Array.isArray(userIds) || userIds.length === 0) {
    return res.status(400).json({ success: false, message: "ข้อมูลที่ส่งมาไม่ถูกต้อง" });
  }

  // 1. เริ่มใช้ Transaction
  const pool = req.app.get("db");
  const client = await pool.connect();

  try {
    // 2. เริ่มต้น Transaction
    await client.query('BEGIN');

    // 3. ดึงข้อมูลภารกิจเพื่อใช้สร้าง "เหตุผล" และ "ตรวจสอบคะแนนสูงสุด"
    const taskQuery = 'SELECT title, points FROM tasks WHERE id = $1';
    const taskResult = await client.query(taskQuery, [taskId]);
    if (taskResult.rows.length === 0) {
      throw new Error("ไม่พบภารกิจที่ระบุ");
    }
    const task = taskResult.rows[0];
    const pointsToAward = parseInt(score, 10);
    const reason = `สำเร็จภารกิจ: ${task.title}`;

    // 4. ตรวจสอบว่าคะแนนที่กรอกมาไม่เกินคะแนนสูงสุดของภารกิจ
    if (pointsToAward > task.points) {
      throw new Error(`คะแนนที่ให้ (${pointsToAward}) มากกว่าคะแนนสูงสุดของภารกิจ (${task.points})`);
    }

    let awardedCount = 0;

    // 5. วนลูปสำหรับผู้ใช้ทุกคนที่ถูกส่งมา
    for (const userId of userIds) {
      // 6. ❗️ [จุดสำคัญ] ตรวจสอบใน points_log ก่อนว่าเคยให้คะแนนหรือยัง
      const logCheckQuery = 'SELECT 1 FROM points_log WHERE user_id = $1 AND task_id = $2';
      const logCheck = await client.query(logCheckQuery, [userId, taskId]);

      // 7. ถ้ายังไม่เคยให้ (logCheck.rows.length === 0)
      if (logCheck.rows.length === 0) {
        // 7a. บันทึกลงใน points_log
        const insertLogQuery = `
         INSERT INTO points_log (user_id, task_id, points_awarded, reason)
          VALUES ($1, $2, $3, $4)
              `;
        await client.query(insertLogQuery, [userId, taskId, pointsToAward, reason]);

        // 7b. อัปเดตคะแนนรวมในตาราง register
        // (ใช้ชื่อคอลัมน์ "points" ตามโค้ดเดิมของคุณ)
        const updateUserQuery = `
        UPDATE register
        SET points = points + $1
        WHERE id = $2;
        `;
        await client.query(updateUserQuery, [pointsToAward, userId]);
        awardedCount++;
      }
      // 8. ถ้าเคยให้แล้ว (else) - ก็ไม่ต้องทำอะไร ข้ามไปเลย
    }

    // 9. ถ้าทุกอย่างสำเร็จ ยืนยัน Transaction
    await client.query('COMMIT');
    res.status(200).json({
      success: true,
      message: `บันทึกคะแนนให้ผู้ใช้ใหม่ ${awardedCount} คนเรียบร้อย!`
    });

  } catch (err) {
    // 10. ถ้าเกิดข้อผิดพลาดใดๆ ให้ย้อนกลับ Transaction
    await client.query('ROLLBACK');
    console.error("❌ Error awarding points with transaction:", err);
    res.status(500).json({ success: false, message: err.message || "เกิดข้อผิดพลาดบนเซิร์ฟเวอร์" });
  } finally {
    // 11. คืน connection กลับสู่ pool ไม่ว่าจะสำเร็จหรือล้มเหลว
    client.release();
  }
});

module.exports = router;