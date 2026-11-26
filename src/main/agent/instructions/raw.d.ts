// Prompt templates are imported as text through Vite's `?raw` suffix
declare module '*.md?raw' {
  const text: string
  export default text
}
