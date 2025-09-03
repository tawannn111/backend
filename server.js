const express = require("express");
const mqtt = require("mqtt");
const mysql = require("mysql2/promise");
const jwt = require("jsonwebtoken");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const JWT_SECRET = "123456789";

const app = express();
const port = 7000;
app.use(cors());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) return res.status(401).json({ message: "Missing token" });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ message: "Invalid token" });
    req.user = user;
    next();
  });
}

const db = mysql.createPool({
  host: "127.0.0.1",
  user: "root",
  password: "123456",
  database: 'member'
});

const MQTT_SERVER = "mqtt://broker.hivemq.com";
const temp = "jaru/sensor1/temp";
const hue = "jaru/sensor1/hue";

const mqtt_id = "jaruwan" + Math.random().toString(16).substr(2, 8);
console.log(`กำลังเชื่อมต่อไปยัง MQTT Broker ที่: ${MQTT_SERVER}`);
const client = mqtt.connect(MQTT_SERVER, { clientId: mqtt_id });
client.on("connect", () => {
  console.log("เชื่อมต่อกับ MQTT Broker สำเร็จแล้ว!");
  client.subscribe("jaru/temp")
  client.subscribe("jaru/hue")

  client.subscribe([temp, hue], (err) => {
    if (!err) {
      console.log(`ตอนนี้กำลังฟังข้อมูลจากหัวข้อ: '${temp}' และ '${hue}'`);
    } else {
      console.error("เกิดข้อผิดพลาดในการสมัครฟังหัวข้อ:", err);
    }
  });
});

client.on('message', (topic, message) => {
  const msg = message.toString();
  const sensor1 = [33, 87]
  const senror1Str = JSON.stringify(sensor1)

  console.log('topic=', topic)
  if (topic === temp) {
    console.log(`[อุณหภูมิ]: ${msg} °C`);
    client.publish("rejaru/sensor1/temp", senror1Str)

  } else if (topic === hue) {
    console.log(`[ความชื้น]: ${msg} %`);
    client.publish("jaru/sensor1/hue1", "72")
  } else if (topic === "jaru/temp") {
    console.log(`[temp_esp]: ${msg} %`);
    client.publish("jaru/temp", "72")
  } else {
    console.log(`ได้รับข้อความจากหัวข้อที่ไม่รู้จัก ('${topic}'): ${msg}`);
  }
});

client.on('error', (err) => {
  console.error('เกิดข้อผิดพลาดกับ MQTT:', err);
});
client.on('disconnect', () => {
  console.log('ตัดการเชื่อมต่อจาก MQTT Broker แล้ว.');
});

// Endpoint สำหรับลบข้อมูล
app.delete("/delete-user/:id", async (req, res) => {
  const userId = req.params.id; 
  try {
    const [result] = await db.query("DELETE FROM usser2 WHERE id = ?", [userId]);
    console.log("ผลลัพธ์การลบ:", result); 
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "ไม่พบผู้ใช้ที่ต้องการลบ" });
    }
    res.status(200).json({ message: "ลบข้อมูลผู้ใช้สำเร็จ" });
  } catch (error) {
    console.error("เกิดข้อผิดพลาดในการลบข้อมูลผู้ใช้:", error);
    res.status(500).json({
      status: "error",
      message: error.message || "เกิดข้อผิดพลาดในการลบข้อมูลผู้ใช้",
    });
  }
});

// Endpoint สำหรับแก้ไขข้อมูล
app.post("/edit-user/:id", async (req, res) => {
  const userId = req.params.id;
  const { email, password, status, dep } = req.body;
  
  try {
    const [result] = await db.query(
      "UPDATE usser2 SET email = ?, password = ?, status = ?, dep = ? WHERE id = ?",
      [email, password, status, dep, userId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "ไม่พบผู้ใช้ที่ต้องการแก้ไข" });
    }
    res.status(200).json({ message: "แก้ไขข้อมูลผู้ใช้สำเร็จ" });
  } catch (error) {
    console.error("เกิดข้อผิดพลาดในการแก้ไขข้อมูลผู้ใช้:", error);
    res.status(500).json({
      status: "error",
      message: error.message || "เกิดข้อผิดพลาดในการแก้ไขข้อมูลผู้ใช้",
    });
  }
});

// Endpoint สำหรับเพิ่มข้อมูล (แก้ให้รับ JSON และแทรกลงฐานข้อมูล)
app.post("/add-user", async (req, res) => {
  const { email, password, status, dep } = req.body;
  
  try {
    const [result] = await db.query(
      "INSERT INTO usser2 (email, password, status, dep) VALUES (?, ?, ?, ?)",
      [email, password, status, dep]
    );
    res.status(200).json({
      status: "ok",
      result: result,
    });
  } catch (error) {
    console.error("เกิดข้อผิดพลาดในการเพิ่มข้อมูล:", error);
    res.status(500).json({
      status: "error",
      message: error.message || "เกิดข้อผิดพลาดในการเพิ่มข้อมูล",
    });
  }
});

app.post("/login", async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT * FROM usser2 WHERE email = ? AND password = ?",
      [req.body.email, req.body.password]
    );
    if (rows.length === 0) {
      return res.status(401).json({
        status: "error",
        message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
      });
    }
    const user = rows[0];
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "1h" });
    res.status(200).json({
      status: "ok",
      data: user,
      token: token,
      message: "เข้าสู่ระบบสำเร็จ",
    });
  } catch (error) {
    console.error("เกิดข้อผิดพลาดในการเข้าสู่ระบบ:", error);
    res.status(500).json({
      status: "error",
      message: error || "เกิดข้อผิดพลาดในการเข้าสู่ระบบ",
    });
  }
});

app.get("/", authenticateToken, async (req, res) => {
  const [rows] = await db.query("SELECT * FROM usser2");
  res.json(rows);
});

app.get("/list", (req, res) => {
  res.send({
    data: req.query.fname,
    status: true,
  });
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});