const express = require("express");
const cors = require("cors");
const sql = require("mssql"); 
const authController = require("./authController");

const { getPool } = require("./db");

const app = express();
app.use(cors());
// Tăng giới hạn payload vì mảng ảnh (Base64) có thể rất lớn
app.use(express.json({ limit: '50mb' })); 
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const healthCheck = (req, res) => {
  res.json({ success: true, message: "Backend is running" });
};

app.get("/", healthCheck);
app.get("/api/health", healthCheck);

app.post("/api/auth/register", authController.register);
app.post("/api/auth/login", authController.login);
app.get("/api/auth/verify", authController.verify);

// ==========================================
// 🚀 TÍNH NĂNG 4: ĐẶT LẠI MẬT KHẨU (RESET PASSWORD)
// ==========================================
app.post("/api/auth/reset-password", async (req, res) => {
  const { email, newPassword } = req.body;
  try {
    const pool = await getPool();
    // 1. Kiểm tra email có tồn tại không
    const userCheck = await pool.request()
      .input("email", sql.NVarChar, email)
      .query("SELECT * FROM users WHERE email = @email");

    if (userCheck.recordset.length === 0) {
      return res.status(404).json({ message: "Email not found!" });
    }

    // 2. Cập nhật mật khẩu mới
    await pool.request()
      .input("email", sql.NVarChar, email)
      .input("newPassword", sql.NVarChar, newPassword)
      .query("UPDATE users SET password = @newPassword WHERE email = @email");

    res.status(200).json({ message: "Password updated successfully!" });
  } catch (err) {
    res.status(500).json({ message: "Database error", error: err.message });
  }
});

// ==========================================
// 📝 QUẢN LÝ GHI CHÚ
// ==========================================
app.get("/api/notes", async (req, res) => {
  const { email } = req.query; 
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input("userEmail", sql.NVarChar, email)
      .query("SELECT * FROM Notes WHERE userEmail = @userEmail ORDER BY createdAt DESC");
    
    const notes = result.recordset.map(note => {
      // Ép kiểu chuỗi JSON từ DB về lại Mảng để Frontend đọc được
      let parsedImages = [];
      if (note.images) {
          try { parsedImages = JSON.parse(note.images); } 
          catch(e) { parsedImages = []; }
      }

      return {
        ...note,
        images: parsedImages, // Trả về mảng ảnh
        isPinned: note.isPinned === 1 || note.isPinned === true,
        isSharedWithMe: note.isSharedWithMe === 1 || note.isSharedWithMe === true
      };
    });
    res.status(200).json(notes);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch notes", error: err.message });
  }
});

// Tạo Note Mới (Hỗ trợ lưu mảng images)
app.post("/api/notes", async (req, res) => {
  const { id, userEmail, title, content, image, images, labelId, colorKey, isPinned, notePassword, createdAt, isSharedWithMe, sharedBy } = req.body;
  
  // Chuyển mảng ảnh thành chuỗi JSON để lưu vào SQL
  const imagesString = images && Array.isArray(images) ? JSON.stringify(images) : "[]";

  try {
    const pool = await getPool();
    await pool.request()
      .input("id", sql.NVarChar, id)
      .input("userEmail", sql.NVarChar, userEmail)
      .input("title", sql.NVarChar, title)
      .input("content", sql.NVarChar, content)
      .input("image", sql.NVarChar, image || "") // Giữ lại dự phòng
      .input("images", sql.NVarChar(sql.MAX), imagesString) // LƯU MẢNG ẢNH
      .input("labelId", sql.NVarChar, labelId || "")
      .input("colorKey", sql.NVarChar, colorKey)
      .input("isPinned", sql.Bit, isPinned ? 1 : 0)
      .input("notePassword", sql.NVarChar, notePassword || "") 
      .input("createdAt", sql.NVarChar, createdAt)
      .input("isSharedWithMe", sql.Bit, isSharedWithMe ? 1 : 0)
      .input("sharedBy", sql.NVarChar, sharedBy || "")
      .query(`INSERT INTO Notes (id, userEmail, title, content, image, images, labelId, colorKey, isPinned, notePassword, createdAt, isSharedWithMe, sharedBy) 
              VALUES (@id, @userEmail, @title, @content, @image, @images, @labelId, @colorKey, @isPinned, @notePassword, @createdAt, @isSharedWithMe, @sharedBy)`);
    res.status(201).json({ message: "Note created successfully!" });
  } catch (err) {
    res.status(500).json({ message: "Failed to save note to database", error: err.message });
  }
});

// Cập nhật Note (Hỗ trợ lưu mảng images)
app.put("/api/notes/:id", async (req, res) => {
  const { id } = req.params;
  const { title, content, image, images, labelId, colorKey, isPinned, notePassword } = req.body;
  
  // Chuyển mảng ảnh thành chuỗi JSON
  const imagesString = images && Array.isArray(images) ? JSON.stringify(images) : "[]";

  try {
    const pool = await getPool();
    await pool.request()
      .input("id", sql.NVarChar, id)
      .input("title", sql.NVarChar, title)
      .input("content", sql.NVarChar, content)
      .input("image", sql.NVarChar, image || "")
      .input("images", sql.NVarChar(sql.MAX), imagesString) // CẬP NHẬT MẢNG ẢNH
      .input("labelId", sql.NVarChar, labelId || "")
      .input("colorKey", sql.NVarChar, colorKey)
      .input("isPinned", sql.Bit, isPinned ? 1 : 0)
      .input("notePassword", sql.NVarChar, notePassword || "")
      .query(`UPDATE Notes 
              SET title = @title, content = @content, image = @image, images = @images,
                  labelId = @labelId, colorKey = @colorKey, isPinned = @isPinned, notePassword = @notePassword
              WHERE id = @id`);
    res.status(200).json({ message: "Note updated successfully!" });
  } catch (err) {
    res.status(500).json({ message: "Failed to update note", error: err.message });
  }
});

app.delete("/api/notes/:id", async (req, res) => {
  try {
    const pool = await getPool();
    await pool.request()
      .input("id", sql.NVarChar, req.params.id)
      .query("DELETE FROM Notes WHERE id = @id");
    res.status(200).json({ message: "Note deleted successfully!" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete note", error: err.message });
  }
});

// ==========================================
// 📤 TÍNH NĂNG 23: CHIA SẺ GHI CHÚ
// ==========================================
app.post("/api/notes/share", async (req, res) => {
  const { noteId, shareEmail, senderEmail } = req.body;
  try {
    const pool = await getPool();
    
    // 1. Kiểm tra email người nhận có tồn tại không
    const userCheck = await pool.request()
      .input("email", sql.NVarChar, shareEmail)
      .query("SELECT * FROM users WHERE email = @email");

    if (userCheck.recordset.length === 0) {
      return res.status(404).json({ message: "Recipient email does not exist!" });
    }

    // 2. Tìm ghi chú gốc
    const noteCheck = await pool.request()
      .input("id", sql.NVarChar, noteId)
      .query("SELECT * FROM Notes WHERE id = @id");

    if (noteCheck.recordset.length === 0) {
      return res.status(404).json({ message: "Note not found!" });
    }

    const originalNote = noteCheck.recordset[0];
    const newSharedId = Date.now().toString() + "-shared";

    // 3. Tạo bản sao gửi cho người nhận (Copy luôn mảng images)
    await pool.request()
      .input("id", sql.NVarChar, newSharedId)
      .input("userEmail", sql.NVarChar, shareEmail) 
      .input("title", sql.NVarChar, originalNote.title)
      .input("content", sql.NVarChar, originalNote.content)
      .input("image", sql.NVarChar, originalNote.image || "")
      .input("images", sql.NVarChar(sql.MAX), originalNote.images || "[]") // Copy mảng ảnh gốc
      .input("labelId", sql.NVarChar, "") 
      .input("colorKey", sql.NVarChar, originalNote.colorKey)
      .input("isPinned", sql.Bit, 0)
      .input("notePassword", sql.NVarChar, "") 
      .input("createdAt", sql.NVarChar, new Date().toISOString().split('T')[0])
      .input("isSharedWithMe", sql.Bit, 1) 
      .input("sharedBy", sql.NVarChar, senderEmail) 
      .query(`INSERT INTO Notes (id, userEmail, title, content, image, images, labelId, colorKey, isPinned, notePassword, createdAt, isSharedWithMe, sharedBy) 
              VALUES (@id, @userEmail, @title, @content, @image, @images, @labelId, @colorKey, @isPinned, @notePassword, @createdAt, @isSharedWithMe, @sharedBy)`);

    res.status(200).json({ message: "Note shared successfully!" });
  } catch (err) {
    res.status(500).json({ message: "Failed to share note", error: err.message });
  }
});

// ==========================================
// 🏷️ QUẢN LÝ NHÃN
// ==========================================
app.get("/api/labels", async (req, res) => {
  const { email } = req.query;
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input("userEmail", sql.NVarChar, email)
      .query("SELECT * FROM Labels WHERE userEmail = @userEmail");
    res.status(200).json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/labels", async (req, res) => {
  const { id, userEmail, name, color } = req.body;
  try {
    const pool = await getPool();
    await pool.request()
      .input("id", sql.NVarChar, id)
      .input("userEmail", sql.NVarChar, userEmail)
      .input("name", sql.NVarChar, name)
      .input("color", sql.NVarChar, color)
      .query("INSERT INTO Labels (id, userEmail, name, color) VALUES (@id, @userEmail, @name, @color)");
    res.status(201).json({ message: "Label created successfully!" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/labels/:id", async (req, res) => {
  try {
    const pool = await getPool();
    await pool.request()
      .input("id", sql.NVarChar, req.params.id)
      .query("DELETE FROM Labels WHERE id = @id");
    res.status(200).json({ message: "Label deleted successfully!" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 8080;

getPool()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Backend server is running on port ${PORT}`);
      console.log("Database is ready to serve the app!");
    });
  })
  .catch((err) => {
    console.error(
      "❌ UNABLE TO START SERVER DUE TO DATABASE ERROR:",
      err.message
    );
  });