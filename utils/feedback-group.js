"use strict";
function inviteUrl(req) {
  if (process.env.FEEDBACK_GROUP_ALLOW_CN !== "1") {
    if (req) {
      const language = (req.acceptsLanguages()[0] || "").toLowerCase();
      const browser = req.get("X-Browser-Language") || "";
      const simplified = /^zh[-_](cn|hans)([-_]|$)/i;
      if (simplified.test(language) || simplified.test(browser) ||
          req.get("CF-IPCountry")?.trim().toUpperCase() === "CN") return "";
    }
  }
  const group = (process.env.FEEDBACK_GROUP_URL ?? "https://t.me/+D7mRATKZnqtmMTA1").trim();
  let feedbackGroupUrl = "";
  if (group) {
    try {
      const invite = new URL(group);
      if (invite.protocol === "https:") feedbackGroupUrl = invite.href;
    } catch { /* 无效配置只隐藏入口，不影响播放页。 */ }
  }
  return feedbackGroupUrl;
}
module.exports = inviteUrl;
