// Shared by validation and Pug. Do not turn an unsafe legacy value into a link.
module.exports.safeWebsiteUrl = value => {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u0020\\]/.test(value)) return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname && !url.username && !url.password ? value : '';
  } catch { return ''; }
};
