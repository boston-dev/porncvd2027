// mongosh 中运行。仅处理图片地址后以 # 开始的 script 注入。
const videos = db.getSiblingDB("downM3u8").getCollection("javs");
const result = videos.updateMany(
  {
    img: /^[^#]+#\s*(?:<|\\u003c|%3c|&lt;)\s*(?:\/|\\\/|%2f|\\u002f)?\s*script\b/i,
    $expr: { $eq: [{ $type: "$img" }, "string"] }
  },
  [
    { $set: { img: { $arrayElemAt: [{ $split: ["$img", "#"] }, 0] } } }
  ]
);
printjson(result);
