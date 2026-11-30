import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "com.moko.reader",
  appName: "墨合",
  webDir: "dist",
  server: { androidScheme: "https" },
  android: { allowMixedContent: true },
};
export default config;
