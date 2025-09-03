const express = require("express");
const jwt = require("jsonwebtoken");
const cors = require("cors");
const fs = require("fs");
const knex = require("knex");
const mqtt = require("mqtt");
const path = require("path");

const JWT_SECRET = "jarusecret@@@"
const app = express();
const port = 7000;

const table = "usser2"
const MQTT_SERVER = "mqtt://broker.hivemq.com";
const temp = "jaru/sensor1/temp";
const hue = "jaru/sensor1/hue";

const mqtt_id = "jaruwan" + Math.random().toString(16).substr(2, 8);
console.log(`กำลังเชื่อมต่อไปยัง MQTT Broker ที่: ${MQTT_SERVER}`);
const client = mqtt.connect(MQTT_SERVER, { clientId: mqtt_id });

const db = knex({
    client: 'mysql2',
    connection: {
        host: '127.0.0.1',
        user: 'root',
        password: '123456',
        database: 'member'
    }
});

app.use(cors());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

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

  console.log('topic=', topic)
  if (topic === temp) {
    console.log(`[อุณหภูมิ]: ${msg} °C`);
    client.publish("jaru/temp", msg)

  } else if (topic === hue) {
    console.log(`[ความชื้น]: ${msg} %`);
    client.publish("jaru/hue", msg)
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


function signToken(user) {
    return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, {
        expiresIn: "1h"
    });
}

function verifyToken(req, res, next) {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) return res.status(401).json({ message: "Missing token" });

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ message: "Invalid token" });
        req.user = user;
        next();
    });
}

async function getUserinfo(req, res, next) {
    try {
        const [user] = await db(table).where({ id: req.user.id });
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        req.user = user;
        next();
    } catch (error) {
        console.error("Error fetching user:", error);
        res.status(500).json({ message: "Internal server error" });
    }
}

function isAdmin(req, res, next) {
    getUserinfo(req, res, () => {
        if (req.user.status !== '2') {
            return res.status(403).json({ message: "Access denied" });
        }
        next();
    });
}
app.post("/login", async (req, res) => {
    const { email, password } = req.body;

    try {
        const [user] = await db(table).where({ email, password });

        if (!user) {
            return res.status(200).json({ message: "Invalid email or password" });
        }

        const token = signToken(user);
        delete user.password;
        res.status(200).json({
            status: "success",
            message: "Login successful",
            data: user,
            token: token
        });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ message: "Internal server error" });
    }
});

app.post("/register", async (req, res) => {
    const { email, password, name } = req.body;

    try {
        const [existingUser] = await db(table).where({ email });
        if (existingUser) {
            return res.status(400).json({ message: "Email already exists" });
        }
        const [newUser] = await db(table).insert({ email, password, name }).returning('*');
        const token = signToken(newUser);
        res.status(201).json({
            status: "success",
            message: "User registered successfully",
            data: newUser,
            token: token
        });
    } catch (error) {
        console.error("Registration error:", error);
        res.status(500).json({ message: "Internal server error" });
    }
});

app.get("/profile", verifyToken, getUserinfo, (req, res) => {
    res.status(200).json({
        status: "success",
        data: req.user
    });
});

app.get('/users', verifyToken, isAdmin, async (req, res) => {
    try {
        const users = await db(table).select('*');
        res.status(200).json({
            status: "success",
            data: users
        });
    } catch (error) {
        console.error("Error fetching users:", error);
        res.status(500).json({ message: "Internal server error" });
    }
});


app.put("/edit-user/:id", verifyToken, isAdmin, async (req, res) => {
    const userId = req.params.id;
    const { email, password, status, dep } = req.body;

    try {
        // update แล้วได้จำนวนแถวที่แก้ไขกลับมา
        const result = await db(table).where({ id: userId }).update({
            email,
            password,
            status,
            dep
        });

        if (result === 0) {
            return res.status(404).json({ message: "User not found" });
        }

        // ดึงข้อมูล user ที่เพิ่งแก้ไขมาใหม่
        const [updatedUser] = await db(table).where({ id: userId });

        res.status(200).json({
            status: "success",
            message: "User updated successfully",
            data: updatedUser
        });
    } catch (error) {
        console.error("Error updating user:", error);
        res.status(500).json({ message: "Internal server error" });
    }
});

app.delete("/delete-user/:id", verifyToken, isAdmin, async (req, res) => {
    const userId = req.params.id;
    try {
        // ก่อนลบ ดึง user มาก่อน
        const [user] = await db(table).where({ id: userId });
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        await db(table).where({ id: userId }).del();

        res.status(200).json({
            status: "success",
            message: "User deleted successfully",
            data: user
        });
    } catch (error) {
        console.error("Error deleting user:", error);
        res.status(500).json({ message: "Internal server error" });
    }
});

app.post("/add-user", verifyToken, isAdmin, async (req, res) => {
    const { email, password, status, dep } = req.body;

    try {
        const [id] = await db(table).insert({
            email,
            password,
            status,
            dep
        });

        const [newUser] = await db(table).where({ id });

        res.status(201).json({
            status: "success",
            message: "User added successfully",
            data: newUser
        });
    } catch (error) {
        console.error("Error adding user:", error);
        res.status(500).json({ message: "Internal server error" });
    }
});


app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port}`);
});