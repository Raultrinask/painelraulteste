const assert = require("node:assert/strict");
const { SERVICES, serviceRows } = require("../src/electron/handlers/services.cjs");
const rows = SERVICES.map(({id}) => ({Name:id, StartMode:"Manual", State:"Stopped"}));
assert(serviceRows(rows).every(s => s.startupType === "manual" && !s.isRunning));
for (const serialize of [false,true]) {
  const times = [];
  for (let batch = 0; batch < 25; batch++) {
    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      const result = serviceRows(rows);
      assert.equal(result.length,18);
      if (serialize) assert(JSON.stringify(result).length);
    }
    if (batch >= 4) times.push(performance.now() - start);
  }
  times.sort((a,b) => a-b);
  console.log(process.versions.electron, "18 services us JSON=",serialize,times[10]);
}
