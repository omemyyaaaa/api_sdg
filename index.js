require('dotenv').config();
const express = require("express");
const { Pool } = require("pg");
const cors = require("cors");
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// PostgreSQL connection
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

// ส่ง pool ไปใช้ใน route
app.set("db", pool);

// import routes
const loginRoute = require('./routes/login');
const registerRoutes = require("./routes/register");
const tasksRoutes = require("./routes/tasks");
const profileRoutes = require("./routes/profile"); 
const uploadRoutes = require("./routes/upload");
const createRoutes = require("./routes/create");
const editRoutes = require("./routes/edit");
const participationRouter = require('./routes/participation');
const leaderboardRoutes = require('./routes/leaderboard');
const auditRouter = require('./routes/audit');
const historyRouter = require('./routes/history');
const postsRouter = require('./routes/posts');
const calendarRouter = require("./routes/calendar");
const authRoutes = require("./routes/auth");
const pointsRoutes = require('./routes/points');

app.use("/api/tasks", editRoutes);
app.use("/edit", editRoutes);
app.use("/create", createRoutes);
app.use('/login', loginRoute);
app.use("/register", registerRoutes);
app.use("/tasks", tasksRoutes);
app.use("/profile", profileRoutes); 
app.use("/upload", uploadRoutes);
app.use('/api/participation', participationRouter);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/audit', auditRouter); 
app.use('/history', historyRouter);
app.use('/posts', postsRouter);
app.use("/api/calendar", calendarRouter);
app.use("/api/auth", authRoutes);
app.use('/api/points', pointsRoutes);

// Start server

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
});
