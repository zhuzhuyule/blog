module.exports = {
  plugins: {
    tailwindcss: { config: './themes/lowkey/config/tailwind.config.js' },
    autoprefixer: {},
    cssnano: { preset: ['default', { reduceIdents: false }] },
  },
};
