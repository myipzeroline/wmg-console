// PM2: two back-office processes on one server, running `next start` from this checkout. Run after `npm run build`:
//   pm2 delete wmg-console; pm2 start ecosystem.config.cjs; pm2 save
// WinMega keeps its own names and ports (wmg-app 4200, wmg-console 5300) so it can share a host with genz
// (genz-app 3200, genz-console 5200), vittc (vittc-app 3100, vittc-console 5100) and PussyMobi (pussymobi 3000,
// pussymobi-admin 5001): never delete or restart the other sites' processes from here.
// The web server in front sends the back office's domain to 127.0.0.1:5300. Listens on this machine only: with
// TRUST_PROXY=1 a caller reaching the port directly could claim any address.
// Both processes run the scheduler timer; MariaDB named locks (`wmg-console:scheduler`, `wmg-console:game`, ...)
// let one work at a time. Lock names are server-wide, so they must never be another site's.
module.exports = {
  apps: [
    {
      name: "wmg-console",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start -p 5300 -H 127.0.0.1",
      instances: 2,
      exec_mode: "cluster",
      max_memory_restart: "1G",
      env: { NODE_ENV: "production", TRUST_PROXY: "1" },
      // Variables from .env.production.local in this folder are loaded by Next.js at start.
    },
  ],
};
