'use strict';

/*
 * Prints the admin operator's device enrollment key.
 * Usage:  DEVICE_KEY=$(node tools/admin_key.js) node tools/simulator.js
 */

const path = require('path');
const users = require(path.join(__dirname, '..', 'data', 'users.json'));

const admin = (users.users || []).find((user) => user.username === 'admin');
if (!admin || !admin.deviceKey) {
  console.error('[admin_key] admin user or deviceKey not found in data/users.json');
  process.exit(1);
}

process.stdout.write(admin.deviceKey);
