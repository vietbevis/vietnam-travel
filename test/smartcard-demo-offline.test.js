'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const check = options => require('../scripts/lib/smartcard-demo-offline.cjs').assertOffline(options);
const config = { root: 'D:/vietnam-travel', websitePort: 3002, agentPorts: [31999], usesDemo: true };
const empty = () => ({ processes: [], listeners: [], connections: [] });
const node = (pid, commandLine, ppid = 0) => ({ pid, ppid, name: 'node.exe', commandLine });
const listener = (pid, port) => ({ pid, port, address: '127.0.0.1' });
const defaults = inventory => ({ inventory, config, selfPid: 9999, probe: async () => null });
test('unrelated Docker/project on port 3000 is ignored and never probed', async () => {
  const inventory = empty(); inventory.processes.push(node(1, 'node D:/other-app/index.js'), { pid: 2, name: 'com.docker.backend.exe' });
  inventory.listeners.push(listener(1, 3000), listener(2, 3302));
  await check({ ...defaults(inventory), probe: async () => { throw new Error('Unrelated port must not be probed'); } });
});
test('other-project index.js/nodemon at any port does not match global process regex', async () => {
  const inventory = empty(); inventory.processes.push(node(3, 'node D:/other-app/node_modules/nodemon/bin/nodemon.js index.js'),
    node(4, 'node index.js', 3)); inventory.listeners.push(listener(4, 3002));
  await check({ ...defaults(inventory), probe: async () => { throw new Error('Explicit foreign project must not be probed'); } });
});
test('real Vietnam Travel website reports its PID and exact listening port', async () => {
  const inventory = empty(); inventory.processes.push(node(100, 'node D:/vietnam-travel/index.js')); inventory.listeners.push(listener(100, 3002));
  await assert.rejects(() => check(defaults(inventory)), error => /PID 100/.test(error.message) && /3002/.test(error.message) && /Website Vietnam Travel/.test(error.message));
});
test('relative index.js under this project nodemon parent is identified, even before listening', async () => {
  const inventory = empty(); inventory.processes.push(node(101, 'node D:/vietnam-travel/node_modules/nodemon/bin/nodemon.js index.js'), node(102, 'node index.js', 101));
  await assert.rejects(() => check(defaults(inventory)), /PID 10[12]/);
});
test('global nodemon does not falsely mark a relative Vietnam Travel website as another project', async () => {
  const inventory = empty(); inventory.processes.push(node(114, 'node C:/Users/demo/AppData/Roaming/npm/node_modules/nodemon/bin/nodemon.js index.js'), node(115, 'node index.js', 114));
  inventory.listeners.push(listener(115, 3002));
  await assert.rejects(() => check({ ...defaults(inventory), probe: async () => 'website' }), /PID 115/);
});
test('generic npm/npx ancestors cannot exempt a live Vietnam Travel child from HTTP identification', async () => {
  for (const launcher of ['npm-cli.js', 'npx-cli.js']) {
    const inventory = empty();
    inventory.processes.push(node(120, 'node C:/ProgramFiles/nodejs/node_modules/npm/bin/' + launcher + ' exec --global nodemon'),
      node(121, 'node C:/Users/demo/AppData/Roaming/npm/node_modules/nodemon/bin/nodemon.js index.js', 120), node(122, 'node index.js', 121));
    inventory.listeners.push(listener(122, 3002)); inventory.connections.push({ pid: 122, remoteAddress: '127.0.0.1', remotePort: 27019 });
    let probes = 0;
    await assert.rejects(() => check({ ...defaults(inventory), probe: async () => { probes++; return 'website'; } }), /PID 122/);
    assert.ok(probes > 0);
  }
});
test('an IDE bootstrap path is not positive evidence that its relative server child belongs to another project', async () => {
  const inventory = empty(); inventory.processes.push(node(123, 'node "C:/Microsoft VS Code/resources/app/out/bootstrap-fork.js"'), node(124, 'node index.js', 123));
  inventory.listeners.push(listener(124, 3002));
  await assert.rejects(() => check({ ...defaults(inventory), probe: async () => 'website' }), /PID 124/);
});
test('a folder with merely a matching name prefix is not this repository', async () => {
  const inventory = empty(); inventory.processes.push(node(103, 'node D:/vietnam-travel-other/index.js')); inventory.listeners.push(listener(103, 3002));
  await check(defaults(inventory));
});
test('repo worker connected to Mongo demo is blocked, with ports but without raw arguments/secrets', async () => {
  const inventory = empty(); inventory.processes.push(node(104, 'node D:/vietnam-travel/scripts/worker.cjs --token=NEVER_PRINT'));
  inventory.listeners.push(listener(104, 3005)); inventory.connections.push({ pid: 104, remoteAddress: '127.0.0.1', remotePort: 27019 });
  await assert.rejects(() => check(defaults(inventory)), error => /PID 104/.test(error.message) && /3005/.test(error.message) && /27019/.test(error.message) && !error.message.includes('NEVER_PRINT'));
});
test('other-repo or isolated test workers do not block when not connected to demo', async () => {
  const inventory = empty(); inventory.processes.push(node(105, 'node D:/vietnam-travel/test/integration/fixture.js'), node(106, 'node D:/other-app/index.js'));
  inventory.connections.push({ pid: 105, remoteAddress: '127.0.0.1', remotePort: 27018 });
  await check(defaults(inventory));
});
test('known acceptance fixture website using another Mongo instance does not block demo cleanup', async () => {
  const inventory = empty(); inventory.processes.push(node(116, 'node D:/vietnam-travel/scripts/acceptance-g1.cjs'), node(117, 'node index.js', 116));
  inventory.listeners.push(listener(117, 3302)); inventory.connections.push({ pid: 117, remoteAddress: '127.0.0.1', remotePort: 27022 });
  await check(defaults(inventory));
  inventory.connections.push({ pid: 117, remoteAddress: '127.0.0.1', remotePort: 27019 });
  await assert.rejects(() => check(defaults(inventory)), /27019/);
});
test('only the demo Agent instance blocks; isolated Agent ports are allowed', async () => {
  const inventory = empty(); inventory.processes.push({ pid: 107, name: 'java.exe', commandLine: 'java -cp D:/vietnam-travel/smartcard/agent/build/install/agent/lib/* vn.travel.agent.AgentMain' });
  inventory.listeners.push(listener(107, 32058)); await check(defaults(inventory));
  inventory.listeners[0].port = 31999;
  await assert.rejects(() => check(defaults(inventory)), error => /Card Agent/.test(error.message) && /PID 107/.test(error.message) && /31999/.test(error.message));
});
test('default Agent startup with this project classpath is caught before port bind', async () => {
  const inventory = empty(); inventory.processes.push({ pid: 108, name: 'java.exe', commandLine: 'java -cp D:/vietnam-travel/smartcard/agent/build/install/agent/lib/* vn.travel.agent.AgentMain' });
  await assert.rejects(() => check(defaults(inventory)), /PID 108/);
});
test('custom configured Agent port is recognized without claiming arbitrary other ports', async () => {
  const inventory = empty(); inventory.processes.push({ pid: 109, name: 'java.exe', commandLine: 'java -cp D:/vietnam-travel/smartcard/agent/lib/* vn.travel.agent.AgentMain --port=32100' });
  inventory.listeners.push(listener(109, 32100));
  await assert.rejects(() => check({ ...defaults(inventory), config: { ...config, agentPorts: [32100] } }), /32100/);
});
test('unknown relative process is identified through Vietnam Travel HTTP fingerprint on configured port', async () => {
  const inventory = empty(); inventory.processes.push(node(110, 'node index.js')); inventory.listeners.push(listener(110, 3002));
  await assert.rejects(() => check({ ...defaults(inventory), probe: async () => 'website' }), /PID 110/);
});
test('a different HTTP service on configured port is allowed after identity mismatch', async () => {
  const inventory = empty(); inventory.processes.push(node(111, 'node index.js')); inventory.listeners.push(listener(111, 3002));
  await check(defaults(inventory));
});
test('unreadable inventory or an unidentifiable hung configured service fails closed with details', async () => {
  await assert.rejects(() => check({ config, inspect: async () => { throw new Error('Access denied'); } }), /Cannot verify.*process/i);
  const inventory = empty(); inventory.listeners.push(listener(112, 3002));
  await assert.rejects(() => check({ ...defaults(inventory), probe: async () => { throw new Error('timeout'); } }), /Cannot verify.*3002.*PID 112/i);
});
test('the maintenance process itself is excluded and no unrelated service is stopped', async () => {
  const inventory = empty(); inventory.processes.push(node(9999, 'node D:/vietnam-travel/scripts/reset-smartcard-demo.cjs'));
  inventory.connections.push({ pid: 9999, remoteAddress: '127.0.0.1', remotePort: 27019 });
  await check(defaults(inventory));
});
test('real HTTP probes distinguish website assets, Agent status and unrelated service responses', async () => {
  const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
  const { probe } = require('../scripts/lib/smartcard-demo-offline.cjs');
  const root = path.resolve(__dirname, '..'); let kind = 'website';
  const server = http.createServer((req, res) => {
    if (kind === 'website') res.end(fs.readFileSync(path.join(root, 'public/assets/js/card/card-shared.js')));
    else if (kind === 'agent') res.end(JSON.stringify({ mode: 'sim', reader: 'jCardSim', cardPresent: true, slot: 0 }));
    else { res.statusCode = 404; res.end('other project'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port, socket = listener(113, port);
    assert.equal(await probe(socket, { root, websitePort: port, agentPorts: [] }), 'website');
    kind = 'agent'; assert.equal(await probe(socket, { root, websitePort: 3002, agentPorts: [port] }), 'agent');
    kind = 'other'; assert.equal(await probe(socket, { root, websitePort: port, agentPorts: [port] }), null);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('configuration reads only identity hints without exporting secrets or changing reset target', () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const { readConfig } = require('../scripts/lib/smartcard-demo-offline.cjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-offline-config-'));
  try {
    fs.mkdirSync(path.join(temp, 'smartcard/agent'), { recursive: true });
    fs.writeFileSync(path.join(temp, '.env'), 'PORT=32101\nCARD_AGENT_URL=http://127.0.0.1:32102\nDATABASE=mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true\nVT_OFFLINE_PRIVATE_SENTINEL=NEVER_EXPORT\n');
    fs.writeFileSync(path.join(temp, 'smartcard/agent/agent.properties'), 'port=32103\n');
    const selected = readConfig(temp);
    assert.equal(selected.websitePort, 32101); assert.deepEqual(selected.agentPorts, [32102, 32103]); assert.equal(selected.usesDemo, true);
    assert.equal(process.env.VT_OFFLINE_PRIVATE_SENTINEL, undefined); assert.ok(!JSON.stringify(selected).includes('NEVER_EXPORT'));
  } finally {
    assert.equal(path.dirname(path.resolve(temp)), path.resolve(os.tmpdir())); assert.ok(path.basename(temp).startsWith('vt-offline-config-'));
    fs.rmSync(temp, { recursive: true });
  }
});
