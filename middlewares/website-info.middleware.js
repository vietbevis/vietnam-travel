const SettingWebsiteInfo = require('../models/setting-website-info.model');

// Shared by page routes only; the app excludes APIs and gateway callbacks.
// Keep the marker on the request so the legacy Client delegate cannot query twice.
module.exports.websiteInfo = async (req, res, next) => {
  if (req.websiteInfoLoaded) return next();
  res.locals.settingWebsiteInfo = {};
  try {
    res.locals.settingWebsiteInfo = await SettingWebsiteInfo.findOne({}) || {};
    req.websiteInfoLoaded = true;
  } catch (error) {
    return next(error);
  }
  return next();
};
