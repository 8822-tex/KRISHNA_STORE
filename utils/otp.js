
const crypto = require("crypto");

function generateOTP() {
    return crypto.randomInt(100000, 1000000).toString();
}

function hashOTP(otp) {
    return crypto
        .createHash("sha256")
        .update(otp + process.env.JWT_SECRET)
        .digest("hex");
}

function verifyOTP(otp, savedHash) {
    if (!otp || !savedHash) return false;

    const inputHash = Buffer.from(hashOTP(otp), "hex");
    const storedHash = Buffer.from(savedHash, "hex");

    if (inputHash.length !== storedHash.length) {
        return false;
    }

    return crypto.timingSafeEqual(inputHash, storedHash);
}

module.exports = {
    generateOTP,
    hashOTP,
    verifyOTP
};
