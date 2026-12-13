import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  // the runtime of perfect-freehand and nanoevents is bundled,
  // so their types go into the declarations too
  dts: { resolve: ['perfect-freehand', 'nanoevents'] },
  exports: true,
})
