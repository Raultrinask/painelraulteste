function getMemoryCompressionRecommendation(totalRamGB) {
  const ram = Number(totalRamGB);
  if (!Number.isFinite(ram) || ram <= 0) return "unknown";
  if (ram <= 8) return "enable";
  return "keep";
}

function getMemoryPressure(total, available) {
  if (!(total > 0 && available >= 0 && available <= total)) return "unknown";
  const gb = available / 1024 ** 3;
  if (gb < 0.75 || (available / total < 0.08 && gb < 3)) return "high";
  if (gb < 1.5 || (available / total < 0.18 && gb < 5)) return "moderate";
  return "normal";
}

module.exports = { getMemoryCompressionRecommendation, getMemoryPressure };
