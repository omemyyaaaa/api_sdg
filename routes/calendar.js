const express = require("express");
const router = express.Router();

// GET: / - ดึงข้อมูลภารกิจสำหรับปฏิทิน (ตามปีและเดือน)
// Endpoint จริงจะเป็น GET /api/calendar?year=...&month=...
router.get("/", async (req, res) => {
  try {
    const pool = req.app.get("db");
    const { year, month } = req.query;

    // หากไม่ได้ระบุปีหรือเดือนมา, จะใช้ปีและเดือนปัจจุบันเป็นค่าเริ่มต้น
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth() + 1; // .getMonth() คืนค่า 0-11 จึงต้อง +1

    const queryYear = parseInt(year, 10) || currentYear;
    const queryMonth = parseInt(month, 10) || currentMonth;

    // ตรวจสอบว่าค่าที่แปลงแล้วถูกต้อง
    if (isNaN(queryYear) || isNaN(queryMonth)) {
      return res.status(400).json({ 
        success: false, 
        message: "รูปแบบของปีหรือเดือนไม่ถูกต้อง" 
      });
    }

    const query = `
      SELECT 
        id AS task_id,
        title,
        activity_date,
        description
      FROM tasks
      WHERE 
        EXTRACT(YEAR FROM activity_date) = $1 AND
        EXTRACT(MONTH FROM activity_date) = $2
      ORDER BY activity_date ASC;
    `;
    
    const values = [queryYear, queryMonth];
    const { rows } = await pool.query(query, values);

    // ส่งข้อมูลกลับไปในรูปแบบที่เหมาะกับปฏิทิน
    res.json({ success: true, events: rows });

  } catch (err) {
    console.error("❌ Error fetching calendar events:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;