"use strict";

const disk = require("../utils/cache/disk");

async function main([action, group]) {
  if (action === "invalidate" && (group === "all" || disk.groups.includes(group))) {
    await disk.invalidate(group === "all" ? "" : group);
  } else if (action === "prune") {
    await disk.prune();
  } else if (action === "status") {
    for (const name of ["", ...disk.groups]) console.log(name || "all", await disk.epoch(name));
  } else throw new Error("用法：status | prune | invalidate all|home|tag|cat|genre");
}

main(process.argv.slice(2)).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
