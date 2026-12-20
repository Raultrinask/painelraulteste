export function compare(before,after) {
  if (!before?.id || after?.baselineId!==before.id || before.exe!==after.exe || before.duration!==after.duration) return null;
  const change=key=>Number.isFinite(after[key]) && before[key]>0?100*(after[key]/before[key]-1):null;
  const delta={avgFps:change("avgFps"),p1Low:change("p1Low"),p01Low:change("p01Low"),
    frameMs:change("frameMs"),slowMs:change("slowMs"),ramAvg:change("ramAvg"),ramPeak:change("ramPeak")};
  const regression=delta.avgFps<=-5 || delta.p1Low<=-10;
  return {delta,regression};
}
