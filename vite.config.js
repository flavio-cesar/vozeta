import vue from '@vitejs/plugin-vue'
export default { plugins: [vue()], build: { target: 'es2022', assetsInlineLimit: 0 } }
