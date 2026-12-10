'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const ROOT = path.resolve(__dirname, '../..');
const normalize = value => String(value || '').replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
const inside = (value, root) => normalize(value) === normalize(root) || normalize(value).startsWith(normalize(root) + '/');
const loopback = host => ['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost'].includes(String(host).toLowerCase());
const tokens = command => [...String(command || '').matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(match => match[1] ?? match[2] ?? match[3]);
const absolute = value => /^(?:[a-z]:[\\/]|\/)/i.test(value || '');
function entryOf(process) {
  const args = tokens(process.commandLine);
  const flagsWithValue = new Set(['--require', '-r', '--import', '--loader', '--experimental-loader']);
  for (let n = 1; n < args.length; n++) {
    if (flagsWithValue.has(args[n])) { n++; continue; }
    if (!args[n].startsWith('-') && /\.[cm]?js$/i.test(args[n])) return args[n];
  }
  return '';
}
function readConfig(root = ROOT) {
  // Read identification hints only; never load secrets into process.env or choose the reset DB here.
  let env = {};
  try { env = require('dotenv').parse(fs.readFileSync(path.join(root, '.env'))); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('Cannot verify Vietnam Travel service configuration.'); }
  const websitePort = env.PORT === undefined ? 3002 : Number(env.PORT);
  if (!Number.isInteger(websitePort) || websitePort < 1 || websitePort > 65535) throw new Error('Cannot verify Vietnam Travel PORT configuration.');
  let usesDemo = true;
  if (env.DATABASE) {
    try {
      const url = new URL(env.DATABASE);
      usesDemo = url.protocol === 'mongodb:' && loopback(url.hostname) && Number(url.port || 27017) === 27019 &&
        decodeURIComponent(url.pathname) === '/vietnam-travel-smartcard-demo';
    } catch { throw new Error('Cannot verify Vietnam Travel database configuration.'); }
  }
  const agentPorts = new Set([31999]);
  if (env.CARD_AGENT_URL) {
    try {
      const url = new URL(env.CARD_AGENT_URL);
      if (!['http:', 'https:'].includes(url.protocol) || !loopback(url.hostname)) throw new Error();
      agentPorts.clear(); agentPorts.add(Number(url.port || (url.protocol === 'https:' ? 443 : 80)));
    } catch { throw new Error('Cannot verify Vietnam Travel CARD_AGENT_URL configuration.'); }
  }
  try {
    const properties = fs.readFileSync(path.join(root, 'smartcard/agent/agent.properties'), 'utf8');
    const match = /^\s*port\s*=\s*(\d+)\s*$/m.exec(properties);
    if (match && Number(match[1]) > 0 && Number(match[1]) <= 65535) agentPorts.add(Number(match[1]));
  } catch (error) { if (error.code !== 'ENOENT') throw new Error('Cannot verify Card Agent configuration.'); }
  return { root, websitePort, agentPorts: [...agentPorts], usesDemo };
}
async function collectInventory() {
  if (process.platform === 'win32') {
    const command = [
      "$ErrorActionPreference='Stop'",
      '$vtProcesses=@(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{pid=[int]$_.ProcessId;ppid=[int]$_.ParentProcessId;name=$_.Name;commandLine=$_.CommandLine} })',
      '$vtTcp=@(Get-NetTCPConnection | Where-Object { $_.State -eq "Listen" -or $_.State -eq "Established" })',
      '$vtListeners=@($vtTcp | Where-Object { $_.State -eq "Listen" } | ForEach-Object { [pscustomobject]@{pid=[int]$_.OwningProcess;port=[int]$_.LocalPort;address=$_.LocalAddress} })',
      '$vtConnections=@($vtTcp | Where-Object { $_.State -eq "Established" } | ForEach-Object { [pscustomobject]@{pid=[int]$_.OwningProcess;remotePort=[int]$_.RemotePort;remoteAddress=$_.RemoteAddress} })',
      '[pscustomobject]@{processes=$vtProcesses;listeners=$vtListeners;connections=$vtConnections} | ConvertTo-Json -Depth 5 -Compress'
    ].join('\n');
    const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
      { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
    return JSON.parse(result.stdout.replace(/^\uFEFF/, ''));
  }
  const options = { encoding: 'utf8', timeout: 10000, maxBuffer: 8 * 1024 * 1024 };
  const [ps, sockets] = await Promise.all([run('ps', ['-eo', 'pid=,ppid=,comm=,args='], options), run('ss', ['-H', '-antp'], options)]);
  const processes = ps.stdout.split('\n').flatMap(line => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!match) return [];
    const row = { pid: Number(match[1]), ppid: Number(match[2]), name: match[3], commandLine: match[4] };
    try { row.cwd = fs.readlinkSync('/proc/' + row.pid + '/cwd'); } catch { /* HTTP identity/ancestors remain available. */ }
    return [row];
  });
  const listeners = [], connections = [];
  for (const line of sockets.stdout.split('\n')) {
    const columns = line.trim().split(/\s+/), state = columns[0];
    const local = /^(.*):(\d+)$/.exec(columns[3] || ''), remote = /^(.*):(\d+)$/.exec(columns[4] || '');
    for (const match of line.matchAll(/pid=(\d+)/g)) {
      const pid = Number(match[1]);
      if (state === 'LISTEN' && local) listeners.push({ pid, port: Number(local[2]), address: local[1].replace(/^\[|\]$/g, '') });
      if (state === 'ESTAB' && remote) connections.push({ pid, remotePort: Number(remote[2]), remoteAddress: remote[1].replace(/^\[|\]$/g, '') });
    }
    if (state === 'LISTEN' && local && !/pid=/.test(line)) listeners.push({ pid: null, port: Number(local[2]), address: local[1].replace(/^\[|\]$/g, '') });
  }
  return { processes, listeners, connections };
}
function relation(process, all, root, visited = new Set()) {
  if (!process || visited.has(process.pid) || visited.size > 12) return 'unknown';
  visited.add(process.pid);
  const entry = entryOf(process);
  if (process.cwd) return inside(process.cwd, root) ? 'owned' : 'foreign';
  // Installation paths of generic launchers/IDE bootstraps are not project identities.
  const genericLauncher = /(?:\/appdata\/roaming\/npm|\/usr\/(?:local\/)?lib)\/node_modules\/nodemon\//i.test(normalize(entry)) ||
    /\/node_modules\/npm\/bin\/(?:npm|npx)-cli\.js$/i.test(normalize(entry)) ||
    /\/(?:microsoft vs code|vscode)[^/]*\/resources\/app\//i.test(normalize(entry));
  if (absolute(entry) && !genericLauncher) return inside(entry, root) ? 'owned' : 'foreign';
  const args = tokens(process.commandLine);
  if (args.some(arg => absolute(arg) && inside(arg, root))) return 'owned';
  // An explicit foreign Agent classpath is a positive identity, not an unknown default-port listener.
  const classpath = args.find((arg, i) => i > 0 && ['-cp', '-classpath'].includes(args[i - 1]));
  if (classpath && /[\\/]smartcard[\\/]agent[\\/]/i.test(classpath) && !inside(classpath, root)) return 'foreign';
  const ancestor = relation(all.get(process.ppid), all, root, visited);
  return genericLauncher && ancestor === 'foreign' ? 'unknown' : ancestor;
}
function fixtureProcess(process, all, visited = new Set()) {
  if (!process || visited.has(process.pid) || visited.size > 12) return false;
  visited.add(process.pid);
  const identity = normalize(process.cwd) + ' ' + normalize(process.commandLine);
  return /\/\.superpowers\/|\/test\/|\/scripts\/acceptance-[\w-]+\.[cm]?js\b/.test(identity) || fixtureProcess(all.get(process.ppid), all, visited);
}
function getBody(port, address, route) {
  return new Promise((resolve, reject) => {
    const host = address === '::' || address === '::1' ? '::1' : '127.0.0.1';
    const request = http.get({ host, port, path: route, timeout: 1200, headers: { Host: '127.0.0.1:' + port } }, response => {
      let size = 0; const chunks = [];
      response.on('data', chunk => { size += chunk.length; if (size > 512 * 1024) request.destroy(new Error('response too large')); else chunks.push(chunk); });
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    request.once('timeout', () => request.destroy(new Error('timeout')));
    request.once('error', error => { if (error.code === 'ECONNREFUSED') resolve({ status: 0, body: Buffer.alloc(0) }); else reject(error); });
  });
}
async function probe(listener, config) {
  if (listener.port === config.websitePort) {
    const expected = fs.readFileSync(path.join(config.root, 'public/assets/js/card/card-shared.js'));
    const response = await getBody(listener.port, listener.address, '/assets/js/card/card-shared.js');
    if (response.status === 200 && crypto.createHash('sha256').update(response.body).digest('hex') === crypto.createHash('sha256').update(expected).digest('hex')) return 'website';
  }
  if (config.agentPorts.includes(listener.port)) {
    const response = await getBody(listener.port, listener.address, '/v1/status');
    if (response.status === 200) {
      let data; try { data = JSON.parse(response.body.toString('utf8')); } catch { return null; }
      if (['sim', 'pcsc'].includes(data.mode) && typeof data.reader === 'string' && typeof data.cardPresent === 'boolean' &&
          (data.slot === null || Number.isInteger(data.slot))) return 'agent';
    }
  }
  return null;
}
async function assertOffline(options = {}) {
  const config = options.config || readConfig(), self = options.selfPid ?? process.pid;
  let inventory;
  try { inventory = options.inventory || await (options.inspect || collectInventory)(); }
  catch { throw new Error('Cannot verify Vietnam Travel process/listener inventory. Check local inspection permissions; no reset performed.'); }
  if (!Array.isArray(inventory.processes) || !Array.isArray(inventory.listeners) || !Array.isArray(inventory.connections)) throw new Error('Cannot verify Vietnam Travel process/listener inventory format.');
  const all = new Map(inventory.processes.map(row => [row.pid, row])), blockers = new Map();
  const add = (pid, label, reason, ports = []) => {
    const key = strPid(pid) + ':' + label;
    blockers.set(key, `${label}: PID ${strPid(pid)}, cổng ${ports.length ? [...new Set(ports)].sort((a, b) => a - b).join(', ') : 'chưa lắng nghe'}; ${reason}`);
  };
  for (const process of inventory.processes) {
    if (process.pid === self || !/^(?:node|nodejs|java|javaw)(?:\.exe)?$/i.test(process.name || '')) continue;
    const owner = relation(process, all, config.root);
    const ports = inventory.listeners.filter(socket => socket.pid === process.pid).map(socket => socket.port);
    const mongo = inventory.connections.some(socket => socket.pid === process.pid && socket.remotePort === 27019 && loopback(socket.remoteAddress));
    if (owner === 'owned' && mongo) add(process.pid, 'Vietnam Travel worker/Website', 'đang kết nối Mongo demo 127.0.0.1:27019', ports);
    const command = process.commandLine || '', entry = entryOf(process);
    const website = /(?:^|[\\/])index\.js$/i.test(entry) || /(?:^|[\\/])nodemon(?:\.js)?$/i.test(entry);
    if (owner === 'owned' && config.usesDemo && website && !fixtureProcess(process, all)) add(process.pid, 'Website Vietnam Travel', 'đúng dự án và cấu hình database demo; dừng cả trình giám sát nodemon', ports);
    if (owner === 'owned' && config.usesDemo && !fixtureProcess(process, all) && /vn\.travel\.agent\.AgentMain\b/.test(command)) {
      const explicit = /--port=(\d+)/.exec(command), intended = explicit ? Number(explicit[1]) : null;
      if (ports.some(port => config.agentPorts.includes(port)) || !ports.length && (intended === null || config.agentPorts.includes(intended))) {
        add(process.pid, 'Card Agent Vietnam Travel', 'Agent của buổi demo vẫn đang chạy', ports.length ? ports : intended === null ? [] : [intended]);
      }
    }
  }
  // Probe only the configured demo endpoints whose owning project is not positively foreign.
  if (config.usesDemo) for (const socket of inventory.listeners) {
    if (socket.pid === self || ![config.websitePort, ...config.agentPorts].includes(socket.port)) continue;
    if (relation(all.get(socket.pid), all, config.root) === 'foreign') continue;
    if ([...blockers.keys()].some(key => key.startsWith(strPid(socket.pid) + ':'))) continue;
    let identity;
    try { identity = await (options.probe || probe)(socket, config); }
    catch { throw new Error(`Cannot verify Vietnam Travel identity at cổng ${socket.port}, PID ${strPid(socket.pid)} (timeout/read failure). No reset performed.`); }
    if (identity) add(socket.pid, identity === 'agent' ? 'Card Agent Vietnam Travel' : 'Website Vietnam Travel', 'nhận diện bằng phản hồi HTTP của dịch vụ', [socket.port]);
  }
  if (blockers.size) throw new Error('Website/Agent offline check blocked:\n- ' + [...blockers.values()].join('\n- ') + '\nChỉ dừng dịch vụ Vietnam Travel liên quan; không cần tắt Docker hay dự án khác.');
}
function strPid(pid) { return Number.isInteger(pid) ? String(pid) : 'không xác định'; }
module.exports = { assertOffline, collectInventory, readConfig, probe };
