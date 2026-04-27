const express = require("express");
const mysql = require("mysql2");
const cors = require("cors");
const path = require("path");
const multer = require("multer");

const app = express();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, path.join(__dirname, 'Images'));
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files from Images folder
app.use("/Images", express.static(path.join(__dirname, "Images")));

// 🔌 DB CONNECTION
const db = mysql.createConnection({
    host: "localhost",
    user: "root",
    password: "",
    database: "beanboard"
});

db.connect(err => {
    if (err) {
        console.log("❌ DB connection failed:", err.message);
    } else {
        console.log("✅ Connected to MariaDB");
    }
});

// 🏠 TEST ROUTE
app.get("/", (req, res) => {
    res.send("BeanBoard API is running 🚀");
});

// 🔐 LOGIN API
app.post("/login", (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.json({ success: false, message: "Missing fields" });
    }

    const sql = "SELECT * FROM users WHERE username = ?";

    db.query(sql, [username], (err, result) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }

        if (result.length === 0) {
            return res.json({ success: false, message: "User not found" });
        }

        const user = result[0];

        if (password === user.password) {
            // Update last_login timestamp
            const updateSql = "UPDATE users SET last_login = NOW() WHERE id = ?";
            db.query(updateSql, [user.id], (err3) => {
                if (err3) {
                    console.log("Error updating last_login:", err3.message);
                }
            });

            return res.json({
                success: true,
                user: {
                    id: user.id,
                    firstname: user.firstname,
                    lastname: user.lastname,
                    username: user.username,
                    image: user.image
                }
            });
        } else {
            return res.json({ success: false, message: "Incorrect password" });
        }
    });
});

// 📝 SIGNUP API
app.post("/signup", (req, res) => {
    const { firstname, lastname, username, password } = req.body;

    if (!firstname || !lastname || !username || !password) {
        return res.json({ success: false, message: "All fields are required" });
    }

    // Check if username already exists
    const checkSql = "SELECT id FROM users WHERE username = ?";
    db.query(checkSql, [username], (err, result) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }

        if (result.length > 0) {
            return res.json({ success: false, message: "Username already taken" });
        }

        // Insert new user
        const insertSql = "INSERT INTO users (firstname, lastname, username, password) VALUES (?, ?, ?, ?)";
        db.query(insertSql, [firstname, lastname, username, password], (err2, result2) => {
            if (err2) {
                console.log("Signup error:", err2.message);
                return res.json({ success: false, message: "Database error" });
            }

            return res.json({
                success: true,
                message: "Account created successfully",
                user: {
                    id: result2.insertId,
                    firstname: firstname,
                    lastname: lastname,
                    username: username,
                    image: "PROFILE.png"
                }
            });
        });
    });
});

// 👤 GET USER PROFILE (with stats)
app.get("/profile/:userId", (req, res) => {
    const { userId } = req.params;

    const sql = `
        SELECT 
            u.id,
            u.firstname,
            u.lastname,
            u.username,
            COALESCE(u.image, 'PROFILE.png') AS image,

            COUNT(DISTINCT p.id) AS posts,
            COUNT(DISTINCT f1.id) AS followers,
            COUNT(DISTINCT f2.id) AS following

        FROM users u

        LEFT JOIN posts p 
            ON p.poster = u.id

        LEFT JOIN follows f1 
            ON f1.following_id = u.id

        LEFT JOIN follows f2 
            ON f2.follower_id = u.id

        WHERE u.id = ?

        GROUP BY u.id
    `;

    db.query(sql, [userId], (err, result) => {
        if (err) {
            console.log("PROFILE ERROR FULL:", err);
            return res.json({
                success: false,
                message: err.sqlMessage || err.message
            });
        }

        if (!result || result.length === 0) {
            return res.json({ success: false, message: "User not found" });
        }

        const row = result[0];

        res.json({
            success: true,
            user: {
                id: row.id,
                firstname: row.firstname,
                lastname: row.lastname,
                username: row.username,
                image: row.image
            },
            posts: Number(row.posts) || 0,
            followers: Number(row.followers) || 0,
            following: Number(row.following) || 0
        });
    });
});

// 📝 GET ALL POSTS
app.get("/posts", (req, res) => {
    const sql = `
        SELECT 
            p.id,
            p.caption,
            p.image as post_image,
            p.likes,
            p.created_at,
            p.poster as user_id,
            u.firstname,
            u.lastname,
            u.username,
            u.image as user_image
        FROM posts p
        JOIN users u ON p.poster = u.id
        ORDER BY p.created_at DESC
    `;
    
    db.query(sql, (err, result) => {
        if (err) {
            console.log("Posts query error:", err.message);
            return res.json({ success: false, message: "Database error" });
        }
        console.log("Posts found:", result.length);
        res.json({ success: true, posts: result });
    });
});

// 📝 GET POSTS FROM FOLLOWING USERS
app.get("/posts/following", (req, res) => {
    const { userId } = req.query;
    
    if (!userId) {
        return res.json({ success: false, message: "User ID required" });
    }
    
    const sql = `
        SELECT 
            p.id,
            p.caption,
            p.image as post_image,
            p.created_at,
            p.poster as user_id,
            u.firstname,
            u.lastname,
            u.username,
            u.image as user_image
        FROM posts p
        JOIN users u ON p.poster = u.id
        WHERE p.poster IN (
            SELECT following_id FROM follows WHERE follower_id = ?
        )
        ORDER BY p.created_at DESC
    `;
    
    db.query(sql, [userId], (err, result) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }
        res.json({ success: true, posts: result });
    });
});

// 📝 GET POSTS BY USER
app.get("/posts/user/:userId", (req, res) => {
    const { userId } = req.params;
    
    const sql = `
        SELECT 
            p.id,
            p.caption,
            p.image as post_image,
            p.created_at,
            p.poster as user_id,
            u.firstname,
            u.lastname,
            u.username,
            u.image as user_image
        FROM posts p
        JOIN users u ON p.poster = u.id
        WHERE p.poster = ?
        ORDER BY p.created_at DESC
    `;
    
    db.query(sql, [userId], (err, result) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }
        res.json({ success: true, posts: result });
    });
});

// 📝 CREATE NEW POST
app.post("/create-post", upload.single("image"), (req, res) => {
    const { poster, caption } = req.body;
    const image = req.file ? req.file.filename : null;

    if (!poster || !caption) {
        return res.json({ success: false, message: "Missing required fields" });
    }

    const sql = "INSERT INTO posts (poster, caption, image) VALUES (?, ?, ?)";

    db.query(sql, [poster, caption, image], (err, result) => {
        if (err) {
            console.log("Create post error:", err.message);
            return res.json({ success: false, message: "Database error" });
        }

        // hashtags
        const hashtagRegex = /#(\w+)/g;
        let match;

        while ((match = hashtagRegex.exec(caption)) !== null) {
            const tag = match[1].toLowerCase();

            const hashtagSql = `
                INSERT INTO hashtags (tag)
                VALUES (?)
                ON DUPLICATE KEY UPDATE tag = tag
            `;

            db.query(hashtagSql, [tag], (err2) => {
                if (err2) {
                    console.log("Hashtag insert error:", err2.message);
                }
            });
        }

        res.json({
            success: true,
            message: "Post created",
            postId: result.insertId
        });
    });
});

// 💬 GET ALL COMMENTS
app.get("/comments", (req, res) => {
    const sql = `
        SELECT 
            c.id,
            c.post as post,
            c.commentor as user_id,
            c.comment,
            c.created_at,
            u.firstname,
            u.lastname,
            u.username,
            u.image as user_image
        FROM comments c
        JOIN users u ON c.commentor = u.id
        ORDER BY c.created_at ASC
    `;
    
    db.query(sql, (err, result) => {
        if (err) {
            console.log("Comments query error:", err.message);
            return res.json({ success: false, message: "Database error" });
        }
        console.log("Comments found:", result.length);
        res.json({ success: true, comments: result });
    });
});

// 💬 ADD COMMENT
app.post("/add-comment", (req, res) => {
    const { post, commentor, comment } = req.body;
    
    if (!post || !commentor || !comment) {
        return res.json({ success: false, message: "Missing required fields" });
    }
    
    const sql = "INSERT INTO comments (post, commentor, comment) VALUES (?, ?, ?)";
    
    db.query(sql, [post, commentor, comment], (err, result) => {
        if (err) {
            console.log("Add comment error:", err.message);
            return res.json({ success: false, message: "Database error" });
        }
        res.json({ success: true, message: "Comment added", commentId: result.insertId });
    });
});

// 👥 GET FOLLOW DATA
app.get("/follow", (req, res) => {
    const { followerId, followingId } = req.query;
    
    if (followerId && followingId) {
        const sql = "SELECT * FROM follows WHERE follower_id = ? AND following_id = ?";
        db.query(sql, [followerId, followingId], (err, result) => {
            if (err) {
                return res.json({ success: false, message: "Database error" });
            }
            res.json({ success: true, isFollowing: result.length > 0 });
        });
    } else {
        res.json({ success: false, message: "Missing parameters" });
    }
});

// 👥 FOLLOW/UNFOLLOW USER
app.post("/follow", (req, res) => {
    const { follower_id, following_id } = req.body;
    
    if (!follower_id || !following_id) {
        return res.json({ success: false, message: "Missing required fields" });
    }
    
    // Check if already following
    const checkSql = "SELECT * FROM follows WHERE follower_id = ? AND following_id = ?";
    db.query(checkSql, [follower_id, following_id], (err, result) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }
        
        if (result.length > 0) {
            // Already following - unfollow
            const deleteSql = "DELETE FROM follows WHERE follower_id = ? AND following_id = ?";
            db.query(deleteSql, [follower_id, following_id], (err2) => {
                if (err2) {
                    return res.json({ success: false, message: "Database error" });
                }
                res.json({ success: true, message: "Unfollowed user" });
            });
        } else {
            // Not following - follow
            const insertSql = "INSERT INTO follows (follower_id, following_id) VALUES (?, ?)";
            db.query(insertSql, [follower_id, following_id], (err2) => {
                if (err2) {
                    return res.json({ success: false, message: "Database error" });
                }
                res.json({ success: true, message: "Now following user" });
            });
        }
    });
});

// 🔍 GET SUGGESTED USERS
app.get("/suggestions", (req, res) => {
    const { userId } = req.query;
    
    if (!userId) {
        return res.json({ success: false, message: "User ID required" });
    }
    
    const sql = `
        SELECT id, firstname, lastname, username, image
        FROM users
        WHERE id != ?
        AND id NOT IN (SELECT following_id FROM follows WHERE follower_id = ?)
        LIMIT 5
    `;
    
    db.query(sql, [userId, userId], (err, result) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }
        res.json({ success: true, users: result });
    });
});

// #️⃣ GET TOP HASHTAGS
app.get("/hashtags/top", (req, res) => {
    // Extract hashtags directly from post captions
    const sql = `
        SELECT 
            SUBSTRING_INDEX(SUBSTRING_INDEX(p.caption, '#', -1), ' ', 1) as tag,
            COUNT(*) as count
        FROM posts p
        WHERE p.caption LIKE '%#%'
        GROUP BY tag
        ORDER BY count DESC
        LIMIT 10
    `;
    
    db.query(sql, (err, result) => {
        if (err) {
            console.log("Top hashtags error:", err);
            return res.json({ success: false, message: "Database error" });
        }
        // Clean up the tag (remove any non-word characters)
        result = result.map(row => ({
            tag: row.tag.replace(/[^a-zA-Z0-9_]/g, ''),
            count: row.count
        })).filter(row => row.tag);
        res.json({ success: true, hashtags: result });
    });
});

// #️⃣ SEARCH HASHTAGS
app.get("/hashtags/search", (req, res) => {
    const { q } = req.query;
    
    if (!q) {
        return res.json({ success: false, message: "Search query required" });
    }
    
    // Search hashtags in post captions
    const sql = `
        SELECT 
            SUBSTRING_INDEX(SUBSTRING_INDEX(p.caption, '#', -1), ' ', 1) as tag,
            COUNT(*) as count
        FROM posts p
        WHERE p.caption LIKE ?
        GROUP BY tag
        ORDER BY count DESC
        LIMIT 10
    `;
    
    db.query(sql, [`%#${q}%`], (err, result) => {
        if (err) {
            console.log("Search hashtags error:", err);
            return res.json({ success: false, message: "Database error" });
        }
        // Clean up the tag
        result = result.map(row => ({
            tag: row.tag.replace(/[^a-zA-Z0-9_]/g, ''),
            count: row.count
        })).filter(row => row.tag && row.tag.toLowerCase().includes(q.toLowerCase()));
        res.json({ success: true, hashtags: result });
    });
});

// #️⃣ GET POSTS BY HASHTAG
app.get("/hashtags/:tag/posts", (req, res) => {
    const { tag } = req.params;
    
    // Search directly in post captions instead of relying on hashtags table
    const sql = `
        SELECT 
            p.id,
            p.caption,
            p.image as post_image,
            p.likes,
            p.created_at,
            p.poster as user_id,
            u.firstname,
            u.lastname,
            u.username,
            u.image as user_image
        FROM posts p
        JOIN users u ON p.poster = u.id
        WHERE p.caption LIKE ?
        ORDER BY p.created_at DESC
    `;
    
    db.query(sql, [`%#${tag}%`], (err, result) => {
        if (err) {
            console.log("Hashtag posts error:", err);
            return res.json({ success: false, message: "Database error" });
        }
        res.json({ success: true, posts: result });
    });
});

// 🔍 SEARCH USERS AND POSTS
app.get("/search", (req, res) => {
    const { q } = req.query;
    
    if (!q) {
        return res.json({ success: false, message: "Search query required" });
    }
    
    const userSql = `
        SELECT id, firstname, lastname, username, image, 'user' as type
        FROM users
        WHERE username LIKE ? OR firstname LIKE ? OR lastname LIKE ?
        LIMIT 10
    `;
    
    const postSql = `
        SELECT p.id, p.caption as content, p.image as post_image, p.created_at, p.poster as user_id,
               u.firstname, u.lastname, u.username, u.image as user_image,
               'post' as type
        FROM posts p
        JOIN users u ON p.poster = u.id
        WHERE p.caption LIKE ?
        LIMIT 10
    `;
    
    const searchTerm = `%${q}%`;
    
    db.query(userSql, [searchTerm, searchTerm, searchTerm], (err, users) => {
        if (err) {
            return res.json({ success: false, message: "Database error" });
        }
        
        db.query(postSql, [searchTerm], (err2, posts) => {
            if (err2) {
                return res.json({ success: false, message: "Database error" });
            }
            
            // Search hashtags from post captions
            const hashtagSql = `
                SELECT 
                    SUBSTRING_INDEX(SUBSTRING_INDEX(p.caption, '#', -1), ' ', 1) as tag,
                    COUNT(*) as count
                FROM posts p
                WHERE p.caption LIKE ?
                GROUP BY tag
                LIMIT 10
            `;
            
            db.query(hashtagSql, [searchTerm], (err3, hashtags) => {
                if (err3) {
                    return res.json({ success: true, users, posts, hashtags: [] });
                }
                // Clean up tags
                hashtags = hashtags.map(row => ({
                    tag: row.tag.replace(/[^a-zA-Z0-9_]/g, ''),
                    count: row.count
                })).filter(row => row.tag);
                res.json({ success: true, users, posts, hashtags });
            });
        });
    });
});


// 🚀 START SERVER
app.listen(3000, () => {
    console.log("Server running on http://localhost:3000");
});
