// server.js (updated - Piston, better logging & error handling)
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
const axios = require("axios");

const app = express();
const PORT = 3000;

// Middleware
app.use(express.json());
app.use(cors());

// Serve static files (CSS, JS, images) from "public"
app.use(express.static(path.join(__dirname, "public")));

// Serve index.html on root
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Serve end.html
app.get("/end", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "end.html"));
});

// ================== MongoDB Setup ==================
// Replace with your Mongo URI or keep the existing one (ensure credentials are correct)
mongoose
  .connect(
    "mongodb+srv://deepakss:ddddffff@cluster0.uyscknm.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0",
    {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      serverSelectionTimeoutMS: 5000,
    }
  )
  .then(() => console.log("✅ Connected to MongoDB"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

const TeamSchema = new mongoose.Schema({
  teamName: String,
  phone: String,
  college: String,
  questionsSolved: Number,
  completionTime: Number,
});

const Team = mongoose.model("Team", TeamSchema);

// ================== API Endpoints ==================

// Register a team
app.post("/register", async (req, res) => {
  try {
    const { teamName, phone, college } = req.body;

    if (!teamName || !phone || !college) {
      return res.status(400).json({ error: "All fields are required." });
    }

    const newTeam = new Team({
      teamName,
      phone,
      college,
      questionsSolved: 0,
      completionTime: 0,
    });
    await newTeam.save();

    res.json({
      message: "Team registered successfully",
      teamId: newTeam._id,
    });
  } catch (error) {
    console.error("Error registering team:", error);
    res.status(500).json({ error: "Server error. Please try again later." });
  }
});

// Get team info
app.get("/team/:id", async (req, res) => {
  try {
    const team = await Team.findById(req.params.id);
    if (!team) {
      return res.status(404).json({ error: "Team not found" });
    }
    res.json(team);
  } catch (error) {
    console.error("Error fetching team:", error);
    res.status(500).json({ error: "Server error retrieving team data" });
  }
});

// Submit game results
app.post("/submit", async (req, res) => {
  try {
    const { teamId, questionsSolved, completionTime } = req.body;
    const team = await Team.findById(teamId);

    if (!team) {
      return res.status(404).json({ error: "Team not found" });
    }

    team.questionsSolved = questionsSolved;
    team.completionTime = completionTime;
    await team.save();

    res.json({ message: "Results submitted successfully" });
  } catch (error) {
    console.error("Error submitting results:", error);
    res.status(500).json({ error: "Server error submitting results" });
  }
});

// Leaderboard
app.get("/leaderboard", async (req, res) => {
  try {
    const teams = await Team.find().sort({
      questionsSolved: -1,
      completionTime: 1,
    });
    res.json(teams);
  } catch (error) {
    console.error("Error fetching leaderboard:", error);
    res.status(500).json({ error: "Server error fetching leaderboard" });
  }
});

// ================== Piston Code Runner ==================
const PISTON_API = "https://emkc.org/api/v2/piston/execute";

// Map frontend language_id → piston runtime
// note: frontend values are strings (from select.value) — keys here are strings too
const langMap = {
  "71": { language: "python3", version: "3.10.0", ext: "py" },
  "62": { language: "java", version: "15.0.2", ext: "java" },
  "54": { language: "cpp", version: "10.2.0", ext: "cpp" },
  "50": { language: "c", version: "10.2.0", ext: "c" },
  "63": { language: "javascript", version: "16.3.0", ext: "js" },
};

// Debug endpoint: echoes what frontend sends
app.post("/debug", (req, res) => {
  console.log("DEBUG /debug body:", req.body);
  res.json({ received: req.body });
});

app.post("/run", async (req, res) => {
  try {
    // Log incoming request for debugging
    console.log("🔸 /run called with body:", req.body);

    const { source_code, language_id } = req.body;
    // Accept stdin as string OR tests array combined (frontend may pass a single test input)
    // We'll prefer req.body.stdin (string) if present
    const stdin = typeof req.body.stdin === "string" ? req.body.stdin : (req.body.stdin || "");

    if (!source_code || !language_id) {
      return res.status(400).json({ error: "Missing source_code or language_id" });
    }

    const langConf = langMap[String(language_id)];
    if (!langConf) {
      return res.status(400).json({ error: "Unsupported language_id" });
    }

    // Piston payload
    const payload = {
      language: langConf.language,
      version: langConf.version,
      files: [{ name: `main.${langConf.ext}`, content: source_code }],
      stdin: stdin || "",
    };

    console.log("🔹 Sending to Piston payload:", payload);

    // Post to Piston
    const pistonResp = await axios.post(PISTON_API, payload, {
      headers: { "Content-Type": "application/json" },
      timeout: 20000, // 20s timeout (adjust as needed)
    });

    // Piston's response format can vary; normally it includes .run
    const data = pistonResp.data || {};
    // Grab run object if present
    const run = data.run || data;

    // Normalize outputs
    const stdout = (run.stdout !== undefined && run.stdout !== null) ? run.stdout : (data.output || "");
    const stderr = (run.stderr !== undefined && run.stderr !== null) ? run.stderr : (data.stderr || "");
    const compile_output = run.compile_output || null;
    const code = run.code != null ? run.code : (data.code || null);
    const signal = run.signal != null ? run.signal : (data.signal || null);

    console.log("🔸 Piston response (normalized):", { stdout: stdout && String(stdout).slice(0,200), stderr: stderr && String(stderr).slice(0,200), code, signal });

    return res.json({
      stdout: stdout || "",
      stderr: stderr || "",
      compile_output: compile_output || null,
      code: code,
      signal: signal,
    });
  } catch (error) {
    // Log details for debugging
    if (error.response && error.response.data) {
      console.error("Piston returned error response:", error.response.status, error.response.data);
      return res.status(500).json({
        error: "Piston API error",
        details: error.response.data
      });
    } else {
      console.error("Error calling Piston:", error.message);
      return res.status(500).json({ error: "Error running code on Piston", message: error.message });
    }
  }
});

// ================== Start Server ==================
app.listen(PORT, () =>
  console.log(`🚀 Server running at http://localhost:${PORT}`)
);
