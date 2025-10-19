require('dotenv').config(); // อาจจะต้องใช้สำหรับ API Key
const express = require("express");
const router = express.Router();
const bcrypt = require("bcrypt");
const nodemailer = require("nodemailer");
const multer = require("multer"); // เพิ่มเข้ามาสำหรับการสมัครสมาชิก
const path = require("path");     // เพิ่มเข้ามาสำหรับการสมัครสมาชิก
const fs = require("fs");         // เพิ่มเข้ามาสำหรับการสมัครสมาชิก
const axios = require('axios');   // เพิ่มเข้ามาสำหรับการตรวจสอบอีเมล

// =======================================================
//  Middleware & Setup (รวมจากทุกไฟล์)
// =======================================================

// --- ตั้งค่า Nodemailer ---
const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

// --- ตั้งค่า Multer สำหรับอัปโหลดไฟล์ ---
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


// =======================================================
//  ส่วนที่ 1: การสมัครสมาชิก (Register)
// =======================================================
router.post("/register-request", upload.single("profile"), async (req, res) => {
    const pool = req.app.get("db");
    const { email, password, username, phone_number, birthday } = req.body;
    const profileFile = req.file;

    if (!email || !password || !username) {
        return res.status(400).json({ message: "กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน" });
    }

    const client = await pool.connect();
    try {
        const existingUser = await client.query("SELECT * FROM register WHERE email = $1 AND is_verified = TRUE", [email]);
        if (existingUser.rows.length > 0) {
            return res.status(409).json({ message: "อีเมลนี้ถูกใช้งานแล้ว" });
        }
        const hashedPassword = await bcrypt.hash(password, 10);
        const profileUrl = profileFile ? `/uploads/${profileFile.filename}` : null;
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const otpExpires = new Date(Date.now() + 10 * 60 * 1000);
        await client.query(
            `INSERT INTO register (email, password, username, phonenumber, birthdate, profile_url, otp_code, otp_expires, is_verified)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
         ON CONFLICT (email) DO UPDATE SET
         password = EXCLUDED.password, username = EXCLUDED.username, phonenumber = EXCLUDED.phonenumber, birthdate = EXCLUDED.birthdate, profile_url = EXCLUDED.profile_url, otp_code = EXCLUDED.otp_code, otp_expires = EXCLUDED.otp_expires, is_verified = FALSE`,
            [email, hashedPassword, username, phone_number, birthday, profileUrl, otp, otpExpires]
        );
        await transporter.sendMail({
            to: email, from: `Your App Name <${process.env.EMAIL_USER}>`, subject: "ยืนยันการสมัครสมาชิก (OTP)",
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

router.post("/register-verify", async (req, res) => {
    const { email, otp } = req.body;
    const pool = req.app.get("db");
    if (!email || !otp) { return res.status(400).json({ message: "กรุณากรอกอีเมลและ OTP" }); }
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query("SELECT email, password FROM register WHERE email = $1 AND otp_code = $2 AND otp_expires > NOW() AND is_verified = FALSE", [email, otp]);
        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ message: "OTP ไม่ถูกต้องหรือหมดอายุแล้ว" });
        }
        const user = result.rows[0];
        await client.query("UPDATE register SET is_verified = TRUE, otp_code = NULL, otp_expires = NULL WHERE email = $1", [email]);
        await client.query("INSERT INTO login (email, password) VALUES ($1, $2)", [user.email, user.password]);
        await client.query("COMMIT");
        res.status(201).json({ success: true, message: "สมัครสมาชิกสำเร็จ!" });
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("Register verify error:", err);
        res.status(500).json({ message: "เกิดข้อผิดพลาดของ Server" });
    } finally {
        client.release();
    }
});

// =======================================================
//  ส่วนที่ 2: การลืมรหัสผ่าน (Password Reset)
// =======================================================
router.post("/request-otp", async (req, res) => {
    const { email } = req.body;
    const pool = req.app.get("db");
    if (!email) { return res.status(400).json({ message: "กรุณากรอกอีเมล" }); }

    try {
        const userResult = await pool.query("SELECT email FROM register WHERE email = $1 AND is_verified = TRUE", [email]);
        console.log(`[Request OTP] Found user for email ${email}:`, userResult.rows.length > 0);

        if (userResult.rows.length > 0) {
            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

            await pool.query("UPDATE register SET otp_code = $1, otp_expires = $2 WHERE email = $3", [otp, otpExpires, email]);

            // ---- ส่วนที่แก้ไข ----
            // 1. สร้างตัวแปร mailOptions ขึ้นมาเก็บข้อมูลอีเมลทั้งหมดก่อน
            const mailOptions = {
                to: email,
                from: `Your App Name <${process.env.EMAIL_USER}>`,
                subject: "รหัส (OTP) สำหรับรีเซ็ตรหัสผ่าน",
                html: `<p>รหัส OTP ของคุณคือ:</p><h2 style="text-align:center; letter-spacing: 5px;">${otp}</h2><p>รหัสนี้จะหมดอายุใน 10 นาที</p>`,
            };

            // 2. พิมพ์ค่าของ mailOptions ออกมาดูเพื่อตรวจสอบความถูกต้อง
            console.log("[Request OTP] Sending mail with options:", mailOptions);

            // 3. สั่งส่งอีเมลเพียงครั้งเดียว โดยใช้ตัวแปร mailOptions
            await transporter.sendMail(mailOptions);
        }

        res.status(200).json({ message: "หากอีเมลของท่านมีอยู่ในระบบ เราได้ส่งรหัส OTP ไปให้แล้ว" });

    } catch (error) {
        // เพิ่มการแสดงผล Error ให้ละเอียดขึ้น
        console.error("--- ERROR IN /request-otp ---");
        console.error(error);
        res.status(500).json({ message: "เกิดข้อผิดพลาดในฝั่งเซิร์ฟเวอร์" });
    }
});

router.post("/verify-otp", async (req, res) => {
    const { email, otp } = req.body;
    const pool = req.app.get("db");
    if (!email || !otp) { return res.status(400).json({ message: "กรุณากรอกอีเมลและ OTP" }); }
    try {
        const result = await pool.query("SELECT email FROM register WHERE email = $1 AND otp_code = $2 AND otp_expires > NOW()", [email, otp]);
        if (result.rows.length > 0) {
            res.status(200).json({ message: "OTP ถูกต้อง" });
        } else {
            res.status(400).json({ message: "OTP ไม่ถูกต้องหรือหมดอายุแล้ว" });
        }
    } catch (error) {
        console.error("Error verifying OTP:", error);
        res.status(500).json({ message: "เกิดข้อผิดพลาดในฝั่งเซิร์ฟเวอร์" });
    }
});

router.post("/reset-password", async (req, res) => {
    const { email, otp, newPassword } = req.body;
    const pool = req.app.get("db");
    if (!email || !otp || !newPassword) { return res.status(400).json({ message: "ข้อมูลไม่ครบถ้วน" }); }
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const verifyResult = await client.query("SELECT email FROM register WHERE email = $1 AND otp_code = $2 AND otp_expires > NOW()", [email, otp]);
        if (verifyResult.rows.length === 0) {
            return res.status(400).json({ message: "Token ไม่ถูกต้องหรือหมดอายุแล้ว" });
        }
        const newPasswordHash = await bcrypt.hash(newPassword, 10);
        const updateQuery = `UPDATE register SET password = $1, otp_code = NULL, otp_expires = NULL WHERE email = $2`;
        await client.query(updateQuery, [newPasswordHash, email]);
        await client.query('UPDATE login SET password = $1 WHERE email = $2', [newPasswordHash, email]);
        await client.query("COMMIT");
        res.status(200).json({ message: "อัปเดตรหัสผ่านสำเร็จ" });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Error resetting password:", error);
        res.status(500).json({ message: "เกิดข้อผิดพลาดในการรีเซ็ตรหัสผ่าน" });
    } finally {
        client.release();
    }
});


// =======================================================
//  ส่วนที่ 3: การตรวจสอบอีเมล (Email Validation)
// =======================================================
router.post("/validate-email", async (req, res) => {
    const { email } = req.body;
    if (!email) {
        return res.status(400).json({ isValid: false, reason: 'Email is required' });
    }
    try {
        const apiKey = process.env.HUNTER_API_KEY; // คุณต้องมี Key นี้ใน .env
        if (!apiKey) { throw new Error("Hunter API Key is missing"); }

        const url = `https://api.hunter.io/v2/email-verifier?email=${email}&api_key=${apiKey}`;
        const response = await axios.get(url);
        const data = response.data.data;
        if (data.result === "deliverable") {
            res.status(200).json({ isValid: true, reason: 'Email is deliverable' });
        } else {
            res.status(200).json({ isValid: false, reason: 'This email may not be valid' });
        }
    } catch (err) {
        console.error("Email validation error:", err.response ? err.response.data : err.message);
        res.status(500).json({ isValid: false, reason: 'Could not validate email at this time.' });
    }
});


// --- ท้ายสุดของไฟล์ ---
module.exports = router;