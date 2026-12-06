
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
require("dotenv").config();

const multer = require("multer");
const cloudinary = require("cloudinary").v2;

const Product = require("./models/Product");
const Order = require("./models/Order");
const Customer = require("./models/Customer");

const {
    router: customerAuthRoutes,
    requireCustomer
} = require("./routes/customerAuth");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// CUSTOMER AUTH ROUTES
app.use("/api/customers", customerAuthRoutes);

// SECURITY CONFIGURATION
const JWT_SECRET = process.env.JWT_SECRET;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH;

// CLOUDINARY CONFIGURATION
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

// MULTER CONFIGURATION
const storage = multer.memoryStorage();

const upload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith("image/")) {
            cb(null, true);
        } else {
            cb(new Error("Only image files are allowed"));
        }
    }
});

// HANDLE UPLOAD ERRORS
const uploadProductImage = (req, res, next) => {
    upload.single("image")(req, res, (error) => {
        if (error) {
            return res.status(400).json({
                message: error.message
            });
        }

        next();
    });
};

// ADMIN AUTHENTICATION MIDDLEWARE
function requireAdmin(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Admin login required"
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        if (decoded.role !== "admin") {
            return res.status(403).json({
                message: "Admin access denied"
            });
        }

        req.admin = decoded;
        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired login. Please login again."
        });
    }
}

// PHONE VERIFICATION REQUIRED FOR ORDERS
function requireVerifiedPhone(req, res, next) {
    if (!req.customer || !req.customer.phoneVerified) {
        return res.status(403).json({
            message: "Please verify your phone number before placing an order."
        });
    }

    next();
}

// UPLOAD IMAGE TO CLOUDINARY
function uploadToCloudinary(buffer) {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "krishna-store/products",
                resource_type: "image"
            },
            (error, result) => {
                if (error) {
                    reject(error);
                } else {
                    resolve(result.secure_url);
                }
            }
        );

        stream.end(buffer);
    });
}

// HOME
app.get("/", (req, res) => {
    res.send("Welcome to KRISHNA STORE API!");
});

// ADMIN LOGIN
app.post("/api/admin/login", async (req, res) => {
    try {
        if (!JWT_SECRET || !ADMIN_USERNAME || !ADMIN_PASSWORD_HASH) {
            return res.status(500).json({
                message: "Admin security is not configured"
            });
        }

        const { username, password } = req.body;

        if (
            typeof username !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                message: "Username and password are required"
            });
        }

        if (username !== ADMIN_USERNAME) {
            return res.status(401).json({
                message: "Incorrect username or password"
            });
        }

        const passwordMatches = await bcrypt.compare(
            password,
            ADMIN_PASSWORD_HASH
        );

        if (!passwordMatches) {
            return res.status(401).json({
                message: "Incorrect username or password"
            });
        }

        const token = jwt.sign(
            {
                role: "admin",
                username: ADMIN_USERNAME
            },
            JWT_SECRET,
            {
                expiresIn: "8h"
            }
        );

        res.json({
            message: "Admin login successful",
            token,
            expiresIn: "8h"
        });

    } catch (error) {
        console.error("Admin Login Error:", error);

        res.status(500).json({
            message: "Login failed"
        });
    }
});

// GET ALL PRODUCTS (PUBLIC)
app.get("/api/products", async (req, res) => {
    try {
        const products = await Product.find();
        res.json(products);

    } catch (error) {
        res.status(500).json({
            message: error.message
        });
    }
});

// ADD PRODUCT WITH IMAGE UPLOAD (ADMIN ONLY)
app.post(
    "/api/products",
    requireAdmin,
    uploadProductImage,
    async (req, res) => {
        try {
            const {
                name,
                price,
                description,
                category,
                stock
            } = req.body;

            if (
                typeof name !== "string" ||
                !name.trim() ||
                !Number.isFinite(Number(price)) ||
                Number(price) < 0 ||
                (
                    stock !== undefined &&
                    (
                        !Number.isInteger(Number(stock)) ||
                        Number(stock) < 0
                    )
                )
            ) {
                return res.status(400).json({
                    message: "Valid product details are required"
                });
            }

            let image = req.body.image || "";

            if (req.file) {
                image = await uploadToCloudinary(req.file.buffer);
            }

            const product = new Product({
                id: Date.now(),
                name: name.trim(),
                price: Number(price),
                description: description || "",
                image,
                category: category || "",
                stock: stock === undefined ? 0 : Number(stock)
            });

            const savedProduct = await product.save();

            res.status(201).json({
                message: "Product added successfully",
                product: savedProduct
            });

        } catch (error) {
            console.error("Add Product Error:", error);

            res.status(500).json({
                message: error.message
            });
        }
    }
);

// EDIT PRODUCT (ADMIN ONLY)
app.put("/api/products/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id)) {
            return res.status(400).json({
                message: "Invalid product ID"
            });
        }

        const allowedFields = [
            "name",
            "price",
            "description",
            "image",
            "category",
            "stock"
        ];

        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                message: "No valid update fields provided"
            });
        }

        if (
            updates.name !== undefined &&
            (
                typeof updates.name !== "string" ||
                !updates.name.trim()
            )
        ) {
            return res.status(400).json({
                message: "Product name is required"
            });
        }

        if (updates.name !== undefined) {
            updates.name = updates.name.trim();
        }

        if (updates.price !== undefined) {
            if (
                !Number.isFinite(Number(updates.price)) ||
                Number(updates.price) < 0
            ) {
                return res.status(400).json({
                    message: "Invalid product price"
                });
            }

            updates.price = Number(updates.price);
        }

        if (updates.stock !== undefined) {
            if (
                !Number.isInteger(Number(updates.stock)) ||
                Number(updates.stock) < 0
            ) {
                return res.status(400).json({
                    message: "Invalid stock quantity"
                });
            }

            updates.stock = Number(updates.stock);
        }

        for (const field of ["description", "image", "category"]) {
            if (
                updates[field] !== undefined &&
                typeof updates[field] !== "string"
            ) {
                return res.status(400).json({
                    message: "Invalid " + field
                });
            }
        }

        const product = await Product.findOneAndUpdate(
            { id },
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!product) {
            return res.status(404).json({
                message: "Product not found"
            });
        }

        res.json({
            message: "Product updated successfully",
            product
        });

    } catch (error) {
        res.status(500).json({
            message: error.message
        });
    }
});

// DELETE PRODUCT (ADMIN ONLY)
app.delete("/api/products/:id", requireAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id)) {
            return res.status(400).json({
                message: "Invalid product ID"
            });
        }

        const product = await Product.findOneAndDelete({ id });

        if (!product) {
            return res.status(404).json({
                message: "Product not found"
            });
        }

        res.json({
            message: "Product deleted successfully",
            product
        });

    } catch (error) {
        res.status(500).json({
            message: error.message
        });
    }
});

// PLACE ORDER
// CUSTOMER LOGIN + VERIFIED PHONE REQUIRED
app.post(
    "/api/orders",
    requireCustomer,
    requireVerifiedPhone,
    async (req, res) => {
        const updatedProducts = [];

        try {
            const { address, items } = req.body;

            if (
                typeof address !== "string" ||
                !address.trim() ||
                !Array.isArray(items) ||
                items.length === 0
            ) {
                return res.status(400).json({
                    message: "Please provide a valid delivery address and items"
                });
            }

            const quantities = {};

            for (const item of items) {
                if (
                    !Number.isInteger(item.id) ||
                    !Number.isInteger(item.quantity) ||
                    item.quantity < 1
                ) {
                    return res.status(400).json({
                        message: "Invalid product or quantity"
                    });
                }

                quantities[item.id] =
                    (quantities[item.id] || 0) + item.quantity;
            }

            const orderItems = [];

            for (const [id, quantity] of Object.entries(quantities)) {
                const product = await Product.findOne({
                    id: Number(id)
                });

                if (!product) {
                    return res.status(400).json({
                        message: "Product not found"
                    });
                }

                if (product.stock < quantity) {
                    return res.status(400).json({
                        message: `Not enough stock for ${product.name}. Available: ${product.stock}`
                    });
                }

                orderItems.push({
                    id: product.id,
                    name: product.name,
                    price: product.price,
                    quantity
                });
            }

            const total = orderItems.reduce(
                (sum, item) => sum + item.price * item.quantity,
                0
            );

            for (const item of orderItems) {
                const result = await Product.updateOne(
                    {
                        id: item.id,
                        stock: { $gte: item.quantity }
                    },
                    {
                        $inc: { stock: -item.quantity }
                    }
                );

                if (result.modifiedCount !== 1) {
                    for (const updated of updatedProducts) {
                        await Product.updateOne(
                            { id: updated.id },
                            { $inc: { stock: updated.quantity } }
                        );
                    }

                    updatedProducts.length = 0;

                    return res.status(400).json({
                        message: `Stock changed. Please try again for ${item.name}`
                    });
                }

                updatedProducts.push({
                    id: item.id,
                    quantity: item.quantity
                });
            }

            const order = new Order({
                customerId: req.customer._id,
                customer: req.customer.name,
                phone: req.customer.phone,
                address: address.trim(),
                items: orderItems,
                total
            });

            const savedOrder = await order.save();

            res.status(201).json({
                message: "Order placed successfully!",
                order: savedOrder
            });

        } catch (error) {
            for (const updated of updatedProducts) {
                await Product.updateOne(
                    { id: updated.id },
                    { $inc: { stock: updated.quantity } }
                );
            }

            console.error("Order Error:", error);

            res.status(500).json({
                message: "Unable to place order"
            });
        }
    }
);

// GET ALL ORDERS (ADMIN ONLY)
app.get("/api/orders", requireAdmin, async (req, res) => {
    try {
        const orders = await Order.find().sort({
            createdAt: -1
        });

        res.json(orders);

    } catch (error) {
        res.status(500).json({
            message: "Unable to fetch orders"
        });
    }
});

// CUSTOMER ORDER TRACKING (PUBLIC)
// Kept for existing and older orders.
app.post("/api/orders/track", async (req, res) => {
    try {
        const { orderId, phone } = req.body;

        if (
            typeof orderId !== "string" ||
            !/^[a-fA-F0-9]{24}$/.test(orderId.trim()) ||
            typeof phone !== "string" ||
            !phone.trim()
        ) {
            return res.status(400).json({
                message: "Please provide a valid Order ID and phone number"
            });
        }

        const order = await Order.findOne({
            _id: orderId.trim(),
            phone: phone.trim()
        }).select(
            "_id customer items total status createdAt updatedAt"
        );

        if (!order) {
            return res.status(404).json({
                message: "Order not found. Please check your Order ID and phone number."
            });
        }

        res.json({
            message: "Order found successfully",
            order: {
                orderId: order._id,
                customer: order.customer,
                items: order.items,
                total: order.total,
                status: order.status,
                createdAt: order.createdAt,
                updatedAt: order.updatedAt
            }
        });

    } catch (error) {
        console.error("Order Tracking Error:", error);

        res.status(500).json({
            message: "Unable to track order right now"
        });
    }
});

// UPDATE ORDER STATUS (ADMIN ONLY)
app.put(
    "/api/orders/:id/status",
    requireAdmin,
    async (req, res) => {
        try {
            const { status } = req.body;

            const allowedStatuses = [
                "Pending",
                "Confirmed",
                "Processing",
                "Shipped",
                "Delivered",
                "Cancelled"
            ];

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    message: "Invalid order status"
                });
            }

            const order = await Order.findByIdAndUpdate(
                req.params.id,
                { status },
                { new: true, runValidators: true }
            );

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            res.json({
                message: "Order status updated successfully",
                order
            });

        } catch (error) {
            console.error("Status Update Error:", error);

            res.status(500).json({
                message: "Failed to update order status"
            });
        }
    }
);

// DATABASE CONNECTION
mongoose.connect(process.env.MONGO_URI)
    .then(async () => {
        console.log("MongoDB Connected Successfully!");

        const existingProduct = await Product.findOne({
            id: 1001
        });

        if (!existingProduct) {
            await Product.create({
                id: 1001,
                name: "Wireless Headphones",
                price: 999,
                description: "Test product",
                category: "Electronics",
                stock: 10
            });

            console.log("Test Product Added Successfully!");
        } else {
            console.log("Test Product Already Exists!");
        }

        const PORT = process.env.PORT || 3000;

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });

    })
    .catch(error => {
        console.log("MongoDB Error:", error.message);
    });
