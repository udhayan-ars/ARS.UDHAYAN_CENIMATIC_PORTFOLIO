const fs = require('fs');
const path = require('path');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const dataDir = path.join(process.cwd(), 'data');
    const statsFile = path.join(dataDir, 'stats.json');

    if (fs.existsSync(statsFile)) {
      const raw = fs.readFileSync(statsFile, 'utf8');
      const stats = JSON.parse(raw);
      return res.status(200).json({
        visitorCount: stats.totalVisitors || 0,
        registeredCount: stats.registeredVisitors || 0,
      });
    }
    return res.status(200).json({ visitorCount: 0, registeredCount: 0 });
  } catch (err) {
    return res.status(200).json({ visitorCount: 0, registeredCount: 0 });
  }
};
