import { exposeElectronTRPC } from 'electron-trpc/preload'

// The app window talks to main only through tRPC (see src/main/ipc); main checks every request comes from this window
exposeElectronTRPC()
