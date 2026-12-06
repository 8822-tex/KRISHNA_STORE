
const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
    service: "gmail",

    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

async function sendEmailOTP(email, otp) {

    await transporter.sendMail({
        from: `"KRISHNA STORE" <${process.env.EMAIL_USER}>`,
        to: email,
        subject: "KRISHNA STORE - Email Verification OTP",

        html: `
            <div style="font-family:Arial;padding:20px;">
                <h2>KRISHNA STORE</h2>

                <p>Your email verification OTP is:</p>

                <h1 style="letter-spacing:8px;">${otp}</h1>

                <p>This OTP is valid for 5 minutes.</p>

                <p>Please do not share this OTP with anyone.</p>
            </div>
        `
    });
}

module.exports = sendEmailOTP;
