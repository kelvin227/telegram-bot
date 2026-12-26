// VPS: pm2 start ecosystem.config.js
module.exports = {
  apps: [
    { name: "support-dashboard", cwd: __dirname, script: "node_modules/next/dist/bin/next", args: "start -H 127.0.0.1 -p 3000" },
    { name: "support-bot", cwd: __dirname, script: "bot.js", instances: 1 },
  ],
};
