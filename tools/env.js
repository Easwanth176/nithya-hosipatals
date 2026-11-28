const fs = require("fs");
const path = require("path");

for (const name of [".env.local", ".env"]) {
  const file = path.join(__dirname, "..", name);
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
