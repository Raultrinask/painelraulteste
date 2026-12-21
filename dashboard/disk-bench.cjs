// Dados que o PowerShell já teria devolvido ao processo Electron.
const { parseDiskList } = require("../src/electron/handlers/disk.cjs");
const assert = require("node:assert/strict");
const input = JSON.stringify(["C:", "D:", "E:", "F:"].map(DeviceID => ({
  DeviceID, VolumeName: "Dados", SizeGB: 1024, FreeGB: 125.5,
})));
assert.deepEqual(parseDiskList(input).map(d => d.defaultRoute), [true,false,false,false]);
const times = [];
let size = 0;
for (let batch = 0; batch < 25; batch++) {
  const start = performance.now();
  for (let i = 0; i < 1000; i++) size += JSON.stringify(parseDiskList(input)).length;
  if (batch >= 4) times.push(performance.now() - start);
}
assert(size > 0);
times.sort((a,b) => a-b);
console.log(process.versions.electron, "4 volumes us", times[10]);
