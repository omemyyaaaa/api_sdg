const express = require("express");
const router = express.Router();
const bcrypt = require('bcrypt');

/**
 * POST /login
 * Handles user authentication by checking credentials against the 'register' table.
 */
router.post("/", async (req, res) => {
  const pool = req.app.get("db");
  const { email, password } = req.body;

  // 1. ตรวจสอบว่าส่ง email และ password มาครบหรือไม่
  if (!email || !password) {
    return res.status(400).json({ success: false, message: "กรุณากรอกอีเมลและรหัสผ่าน" });
  }

  try {
    // 2. ค้นหาผู้ใช้ในตาราง 'register' ด้วยอีเมลที่ส่งมา
    const queryText = "SELECT * FROM register WHERE email = $1";
    const result = await pool.query(queryText, [email]);

    // 3. ถ้าไม่พบผู้ใช้ในระบบ (result.rows ว่าง)
    if (result.rows.length === 0) {
      // เพื่อความปลอดภัย, ให้ตอบกลับเป็นข้อความกลางๆ ไม่ชี้ชัดว่าอีเมลไม่มีอยู่จริง
      return res.status(401).json({ success: false, message: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
    }

    // 4. ถ้าเจอผู้ใช้, ดึงข้อมูลออกมา
    const user = result.rows[0];

    // 5. เปรียบเทียบรหัสผ่านที่ผู้ใช้กรอก (password) กับรหัสผ่านที่เข้ารหัสไว้ในฐานข้อมูล (user.password)
    const isPasswordMatch = await bcrypt.compare(password, user.password);

    // 6. ถ้ารหัสผ่านไม่ตรงกัน
    if (!isPasswordMatch) {
      return res.status(401).json({ success: false, message: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
    }

    // --- ถ้าทุกอย่างถูกต้อง ล็อกอินสำเร็จ ---

    // 7. สร้าง object ใหม่สำหรับส่งข้อมูลกลับไปให้ frontend **โดยไม่เอารหัสผ่านไปด้วย**
    const userToSend = {
      id: user.id,
      email: user.email,
      username: user.username,
      profile_url: user.profile_url,
      phonenumber: user.phonenumber,
      birthdate: user.birthdate
    };

    res.json({ success: true, message: "เข้าสู่ระบบสำเร็จ", user: userToSend });

  } catch (err) {
    console.error("Login POST error:", err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดของ Server" });
  }
});

router.post("/", async (req, res) => {
  const pool = req.app.get("db");
  // 1. รับข้อมูลจาก body โดยใช้ชื่อกลางๆ ว่า 'identifier'
  const { identifier, password } = req.body;

  // 2. ตรวจสอบว่าส่งข้อมูลที่จำเป็นมาครบหรือไม่
  if (!identifier || !password) {
    return res.status(400).json({ success: false, message: "กรุณากรอกอีเมล/เบอร์โทรศัพท์ และรหัสผ่าน" });
  }

  try {
    // 3. (จุดสำคัญ) สร้างคำสั่ง SQL ให้ค้นหาข้อมูลจากคอลัมน์ 'email' หรือ 'phonenumber'
    const queryText = "SELECT * FROM register WHERE email = $1 OR phonenumber = $1";
    
    // ส่ง identifier ไปแทนที่ $1 ทั้งสองตำแหน่ง
    const result = await pool.query(queryText, [identifier]);

    // 4. ถ้าไม่พบผู้ใช้ในระบบ
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: "อีเมล/เบอร์โทรศัพท์ หรือรหัสผ่านไม่ถูกต้อง" });
    }

    // 5. ถ้าเจอผู้ใช้, ดึงข้อมูลออกมา
    const user = result.rows[0];

    // 6. เปรียบเทียบรหัสผ่านที่ส่งมากับรหัสผ่านในฐานข้อมูล
    const isPasswordMatch = await bcrypt.compare(password, user.password);

    // 7. ถ้ารหัสผ่านไม่ตรงกัน
    if (!isPasswordMatch) {
      return res.status(401).json({ success: false, message: "อีเมล/เบอร์โทรศัพท์ หรือรหัสผ่านไม่ถูกต้อง" });
    }

    // --- ถ้าทุกอย่างถูกต้อง ล็อกอินสำเร็จ ---

    // 8. สร้าง object ใหม่เพื่อส่งข้อมูลกลับไป โดยไม่เอารหัสผ่านไปด้วยเพื่อความปลอดภัย
    const userToSend = {
      id: user.id,
      email: user.email,
      username: user.username,
      profile_url: user.profile_url,
      phonenumber: user.phonenumber,
      birthdate: user.birthdate
    };

    res.json({ success: true, message: "เข้าสู่ระบบสำเร็จ", user: userToSend });

  } catch (err) {
    console.error("Login POST error:", err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาดของ Server" });
  }
});


module.exports = router;