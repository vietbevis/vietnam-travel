const mongoose = require("mongoose");

const schema = new mongoose.Schema(
  {
    websiteName: String,
    phone: String,
    email: String,
    address: String,
    logo: String,
    favicon: String,
    facebookUrl: String,
    youtubeUrl: String,
    zaloUrl: String,
    tiktokUrl: String,
    instagramUrl: String,
    bankAccountName: String,
    bankAccountNumber: String,
    bankName: String,
    bankQr: String
  }
);

const SettingWebsiteInfo = mongoose.model('SettingWebsiteInfo', schema, "setting-website-info");

module.exports = SettingWebsiteInfo;
