const express = require("express");
const router = express.Router();

// GET /api/leaderboard -> ดึงข้อมูลผู้ใช้เรียงตามคะแนน
router.get("/", async (req, res) => {
  try {
    const pool = req.app.get("db");

    // Query ที่ทำความสะอาดแล้ว
    const query = `
SELECT
  id,
  username,
  profile_url,
  points,
  RANK() OVER (ORDER BY points DESC) as "rank"
FROM
  register
WHERE
  points > 0
ORDER BY
  points DESC;
`;

    const { rows } = await pool.query(query);
    res.json({ success: true, leaderboard: rows });

  } catch (err) {
    console.error("❌ Error fetching leaderboard:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET /api/leaderboard/user/:userId -> ดึงอันดับของผู้ใช้คนเดียว
router.get("/user/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const pool = req.app.get("db");

    // Query ที่ทำความสะอาดแล้ว
    const query = `
WITH UserRanks AS (
  SELECT
    id,
    username,
    profile_url,
    points,
    RANK() OVER (ORDER BY points DESC) as "rank"
  FROM
    register
)
SELECT * FROM UserRanks WHERE id = $1;
`;

    const { rows } = await pool.query(query, [userId]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "User not found or has no points." });
    }

    res.json({ success: true, userRank: rows[0] });

  } catch (err) {
    console.error(`❌ Error fetching rank for user ${req.params.userId}:`, err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;