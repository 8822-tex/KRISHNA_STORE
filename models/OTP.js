
const mongoose = require("mongoose");

const otpSchema = new mongoose.Schema({

    customerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Customer",
        required: true,
        unique: true
    },

    emailOtpHash: {
        type: String,
        default: null
    },

    phoneOtpHash: {
        type: String,
        default: null
    },

    emailOtpExpires: {
        type: Date,
        default: null
    },

    phoneOtpExpires: {
        type: Date,
        default: null
    },

    emailAttempts: {
        type: Number,
        default: 0
    },

    phoneAttempts: {
        type: Number,
        default: 0
    },

    emailLastSent: {
        type: Date,
        default: null
    },

    phoneLastSent: {
        type: Date,
        default: null
    }

}, { timestamps: true });

module.exports = mongoose.model("OTP", otpSchema);
