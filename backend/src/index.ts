import { loadEnv } from "./config/env.js";
import { createApp } from "./server.js";

const env = loadEnv();
createApp().listen(env.PORT, () => {
  console.log(`Backend listening on port ${env.PORT}`);
});
