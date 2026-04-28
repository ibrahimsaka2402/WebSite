const fs = require('fs');
const lines = fs.readFileSync('c:/Users/Msavc/WebSite4/WeAchieveV1/profile_achiever.html', 'utf8').split('\n');
lines.forEach((line, i) => {
  if (line.includes('habitsList')) {
    console.log(`${i + 1}: ${line}`);
  }
});
