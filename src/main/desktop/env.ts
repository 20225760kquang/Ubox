// Imported first by index.ts so .env (dev only, never packaged) is loaded before settings defaults are computed
try {
  process.loadEnvFile()
} catch {
  // no .env: keys come from Settings
}
