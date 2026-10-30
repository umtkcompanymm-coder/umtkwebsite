#!/usr/bin/env node
// Simple uptime monitoring script
const https = require('https');
const http = require('http');

const URL = process.env.MONITOR_URL || 'http://localhost:3001/api/health';
const INTERVAL = process.env.MONITOR_INTERVAL || 60000; // 1 minute

function check() {
  const client = URL.startsWith('https') ? https : http;
  client.get(URL, (res) => {
    if (res.statusCode === 200) {
      console.log(`[${new Date().toISOString()}] OK - ${res.statusCode}`);
    } else {
      console.error(`[${new Date().toISOString()}] FAIL - ${res.statusCode}`);
    }
  }).on('error', (err) => {
    console.error(`[${new Date().toISOString()}] ERROR - ${err.message}`);
  });
}

console.log(`Starting health monitor for ${URL} every ${INTERVAL}ms`);
check();
setInterval(check, INTERVAL);
