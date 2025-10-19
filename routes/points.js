// ในไฟล์ routes/points.js (หรือไฟล์ที่คุณเลือก)
const express = require("express");
const router = express.Router();

// GET /api/points/:userId/history
// (API นี้จะดึงประวัติการได้คะแนนทั้งหมดของ user คนเดียว)
router.get("/:userId/history", async (req, res) => {
    const { userId } = req.params;
    const pool = req.app.get("db");

    try {
        // Query นี้จะดึงข้อมูลจาก points_log
        // และ JOIN กับ tasks เพื่อเอา "ชื่อภารกิจ" มาแสดงด้วย
        const query = `
            SELECT 
                pl.points_awarded,
                pl.reason,
                pl.transaction_date,
                t.title AS task_title
            FROM 
                points_log pl
            LEFT JOIN 
                tasks t ON pl.task_id = t.id
            WHERE 
                pl.user_id = $1
            ORDER BY 
                pl.transaction_date DESC; -- เรียงจากใหม่ไปเก่า
        `;
        
        const { rows } = await pool.query(query, [userId]);
        // ส่งข้อมูลกลับไปใน key ชื่อ 'history'
        res.json({ success: true, history: rows });

    } catch (err) {
        console.error("❌ Error fetching points history:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

module.exports = router;