
const mongoose = require("mongoose");

const productSchema = new mongoose.Schema({
    id: {
        type: Number,
        unique: true
    },

    name: {
        type: String,
        required: true
    },

    price: {
        type: Number,
        required: true
    },

    description: {
        type: String,
        default: ""
    },

    image: {
        type: String,
        default: ""
    },

    category: {
        type: String,
        default: "General"
    },

    stock: {
        type: Number,
        default: 0
    }
});

module.exports = mongoose.model("Product", productSchema);
