
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const Customer = require("../models/Customer");
const OTP = require("../models/OTP");

const sendEmailOTP = require("../utils/sendEmail");

const {
    generateOTP,
    hashOTP,
    verifyOTP
} = require("../utils/otp");

const router = express.Router();

// CUSTOMER REGISTRATION
router.post("/register", async (req, res) => {
    try {
        const { name, phone, email, password } = req.body;

        if (!name || !phone || !email || !password) {
            return res.status(400).json({
                message: "All fields are required"
            });
        }

        const cleanEmail = email.trim().toLowerCase();
        const cleanPhone = phone.trim();

        if (password.length < 8) {
            return res.status(400).json({
                message: "Password must be at least 8 characters"
            });
        }

        const existing = await Customer.findOne({
            $or: [
                { email: cleanEmail },
                { phone: cleanPhone }
            ]
        });

        if (existing) {
            return res.status(409).json({
                message: "Email or phone already registered"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const customer = await Customer.create({
            name: name.trim(),
            phone: cleanPhone,
            email: cleanEmail,
            password: hashedPassword,
            emailVerified: false,
            phoneVerified: false
        });

        const otp = generateOTP();

        await OTP.create({
            customerId: customer._id,
            emailOtpHash: hashOTP(otp),
            emailOtpExpires: new Date(Date.now() + 5 * 60 * 1000),
            emailAttempts: 0,
            emailLastSent: new Date()
        });

        try {
            await sendEmailOTP(cleanEmail, otp);
        } catch (emailError) {
            await OTP.deleteOne({
                customerId: customer._id
            });

            await Customer.deleteOne({
                _id: customer._id
            });

            throw emailError;
        }

        res.status(201).json({
            message: "Registration successful. Check your email for OTP."
        });

    } catch (error) {
        console.error("Registration error:", error.message);

        res.status(500).json({
            message: "Registration failed. Please try again."
        });
    }
});


// VERIFY EMAIL OTP
router.post("/verify-email-otp", async (req, res) => {
    try {
        const { email, otp } = req.body;

        if (!email || !otp) {
            return res.status(400).json({
                message: "Email and OTP are required"
            });
        }

        const customer = await Customer.findOne({
            email: email.trim().toLowerCase()
        });

        if (!customer) {
            return res.status(404).json({
                message: "Customer not found"
            });
        }

        if (customer.emailVerified) {
            return res.json({
                message: "Email already verified"
            });
        }

        const otpRecord = await OTP.findOne({
            customerId: customer._id
        });

        if (!otpRecord || !otpRecord.emailOtpHash) {
            return res.status(400).json({
                message: "Please request a new OTP"
            });
        }

        if (
            !otpRecord.emailOtpExpires ||
            otpRecord.emailOtpExpires.getTime() < Date.now()
        ) {
            return res.status(400).json({
                message: "OTP expired. Request a new OTP."
            });
        }

        if (otpRecord.emailAttempts >= 5) {
            return res.status(429).json({
                message: "Too many attempts. Request a new OTP."
            });
        }

        const valid = verifyOTP(
            String(otp),
            otpRecord.emailOtpHash
        );

        if (!valid) {
            otpRecord.emailAttempts += 1;
            await otpRecord.save();

            return res.status(400).json({
                message: "Invalid OTP"
            });
        }

        customer.emailVerified = true;
        await customer.save();

        otpRecord.emailOtpHash = null;
        otpRecord.emailOtpExpires = null;
        otpRecord.emailAttempts = 0;

        await otpRecord.save();

        res.json({
            message: "Email verified successfully. You can now login."
        });

    } catch (error) {
        console.error("Email verification error:", error.message);

        res.status(500).json({
            message: "Verification failed"
        });
    }
});


// CUSTOMER LOGIN
router.post("/login", async (req, res) => {
    try {
        const { identifier, password } = req.body;

        if (!identifier || !password) {
            return res.status(400).json({
                message: "Email/phone and password are required"
            });
        }

        const value = identifier.trim();

        const customer = await Customer.findOne({
            $or: [
                { email: value.toLowerCase() },
                { phone: value }
            ]
        }).select("+password");

        if (!customer) {
            return res.status(401).json({
                message: "Invalid login credentials"
            });
        }

        const passwordMatch = await bcrypt.compare(
            password,
            customer.password
        );

        if (!passwordMatch) {
            return res.status(401).json({
                message: "Invalid login credentials"
            });
        }

        if (!customer.emailVerified && !customer.phoneVerified) {
            return res.status(403).json({
                message: "Verify your email or phone before login"
            });
        }

        if (!process.env.JWT_SECRET) {
            return res.status(500).json({
                message: "Authentication configuration error"
            });
        }

        const token = jwt.sign(
            {
                id: customer._id,
                role: "customer"
            },
            process.env.JWT_SECRET,
            { expiresIn: "7d" }
        );

        res.json({
            message: "Login successful",
            token,
            customer: {
                id: customer._id,
                name: customer.name,
                email: customer.email,
                phone: customer.phone,
                emailVerified: customer.emailVerified,
                phoneVerified: customer.phoneVerified
            }
        });

    } catch (error) {
        console.error("Customer login error:", error.message);

        res.status(500).json({
            message: "Login failed"
        });
    }
});


// CUSTOMER AUTHENTICATION
async function requireCustomer(req, res, next) {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Please login first"
            });
        }

        const token = authHeader.split(" ")[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        if (decoded.role !== "customer") {
            return res.status(403).json({
                message: "Customer access only"
            });
        }

        const customer = await Customer.findById(decoded.id);

        if (!customer) {
            return res.status(401).json({
                message: "Customer account not found"
            });
        }

        if (!customer.emailVerified && !customer.phoneVerified) {
            return res.status(403).json({
                message: "Account verification required"
            });
        }

        req.customer = customer;
        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired login token"
        });
    }
}


// CUSTOMER PROFILE
router.get("/me", requireCustomer, async (req, res) => {
    res.json({
        customer: {
            id: req.customer._id,
            name: req.customer.name,
            email: req.customer.email,
            phone: req.customer.phone,
            emailVerified: req.customer.emailVerified,
            phoneVerified: req.customer.phoneVerified
        }
    });
});


// CUSTOMER ORDER HISTORY
router.get("/orders", requireCustomer, async (req, res) => {
    try {
        const Order = require("../models/Order");

        const orders = await Order.find({
            customerId: req.customer._id
        }).sort({ createdAt: -1 });

        res.json(orders);

    } catch (error) {
        console.error("Order history error:", error.message);

        res.status(500).json({
            message: "Unable to load order history"
        });
    }
});

module.exports = {
    router,
    requireCustomer
};
