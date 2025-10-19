const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const bcrypt = require('bcrypt');
const nodemailer = require("nodemailer");

// --- ตั้งค่า Nodemailer สำหรับส่งอีเมล (เหมือนเดิม) ---
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER, // ต้องตั้งค่าในไฟล์ .env
    pass: process.env.EMAIL_PASS, // ต้องตั้งค่าในไฟล์ .env
  },
});

// --- ตั้งค่า Multer สำหรับอัปโหลดไฟล์ (เหมือนเดิม) ---
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = path.join(__dirname, "../uploads");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const uniqueName = Date.now() + "-" + Math.round(Math.random() * 1e9) + ext;
    cb(null, uniqueName);
  },
});
const upload = multer({ storage });


// =================================================================
//  API ใหม่ 1: ขอ OTP เพื่อสมัครสมาชิก (ขั้นตอนแรก)
// =================================================================
router.post("/register-request", upload.single("profile"), async (req, res) => {
  const pool = req.app.get("db");
  const { email, password, username, phone_number, birthday } = req.body;
  const profileFile = req.file;

  if (!email || !password || !username) {
    return res.status(400).json({ message: "กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน" });
  }

  const client = await pool.connect();
  try {
    // ตรวจสอบว่าอีเมลนี้ถูกยืนยันไปแล้วหรือยัง
    const existingUser = await client.query(
      "SELECT * FROM register WHERE email = $1 AND is_verified = TRUE",
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({ message: "อีเมลนี้ถูกใช้งานแล้ว" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const profileUrl = profileFile ? `/uploads/${profileFile.filename}` : null;
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000); // หมดอายุใน 10 นาที

    // เพิ่มข้อมูลผู้ใช้ลงในตาราง โดยมีสถานะ is_verified = FALSE (ยังไม่ยืนยัน)
    // หากมีอีเมลเดิมที่ยังไม่ยืนยันอยู่แล้ว ให้ทำการอัปเดตข้อมูลใหม่ทับลงไป
    await client.query(
        `INSERT INTO register (email, password, username, phonenumber, birthdate, profile_url, otp_code, otp_expires, is_verified)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
         ON CONFLICT (email) DO UPDATE SET
         password = EXCLUDED.password,
         username = EXCLUDED.username,
         phonenumber = EXCLUDED.phonenumber,
         birthdate = EXCLUDED.birthdate,
         profile_url = EXCLUDED.profile_url,
         otp_code = EXCLUDED.otp_code,
         otp_expires = EXCLUDED.otp_expires,
         is_verified = FALSE`,
        [email, hashedPassword, username, phone_number, birthday, profileUrl, otp, otpExpires]
    );

    // ส่งอีเมล OTP
    await transporter.sendMail({
      to: email,
      from: `Your App Name <${process.env.EMAIL_USER}>`,
      subject: "ยืนยันการสมัครสมาชิก (OTP)",
      html: `<p>รหัสยืนยันการสมัครสมาชิกของคุณคือ:</p><h2 style="text-align:center; letter-spacing: 5px;">${otp}</h2><p>รหัสนี้จะหมดอายุใน 10 นาที</p>`,
    });

    res.status(200).json({ success: true, message: "OTP ถูกส่งไปยังอีเมลของคุณแล้ว" });

  } catch (err) {
    console.error("Register request error:", err);
    res.status(500).json({ message: "เกิดข้อผิดพลาดของ Server" });
  } finally {
      client.release();
  }
});


// =================================================================
//  API ใหม่ 2: ยืนยัน OTP และสมัครสมาชิกให้เสร็จสมบูรณ์ (ขั้นตอนที่สอง)
// =================================================================
router.post("/register-verify", async (req, res) => {
    const { email, otp } = req.body;
    const pool = req.app.get("db");

    if (!email || !otp) {
        return res.status(400).json({ message: "กรุณากรอกอีเมลและ OTP" });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN"); // เริ่ม Transaction

        // ค้นหาผู้ใช้ที่ยังไม่ยืนยันตัวตน และมี OTP ที่ถูกต้องและยังไม่หมดอายุ
        const result = await client.query(
            "SELECT email, password FROM register WHERE email = $1 AND otp_code = $2 AND otp_expires > NOW() AND is_verified = FALSE",
            [email, otp]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ message: "OTP ไม่ถูกต้องหรือหมดอายุแล้ว" });
        }

        const user = result.rows[0];

        // อัปเดตสถานะผู้ใช้เป็น 'verified' และล้างค่า OTP
        await client.query(
            "UPDATE register SET is_verified = TRUE, otp_code = NULL, otp_expires = NULL WHERE email = $1",
            [email]
        );

        // เพิ่มข้อมูลลงในตาราง 'login'
        await client.query(
            "INSERT INTO login (email, password) VALUES ($1, $2)",
            [user.email, user.password]
        );

        await client.query("COMMIT"); // ยืนยัน Transaction

        res.status(201).json({ success: true, message: "สมัครสมาชิกสำเร็จ!" });

    } catch(err) {
        await client.query("ROLLBACK"); // หากเกิดข้อผิดพลาด ให้ยกเลิกทั้งหมด
        console.error("Register verify error:", err);
        res.status(500).json({ message: "เกิดข้อผิดพลาดของ Server" });
    } finally {
        client.release();
    }
});

module.exports = router;