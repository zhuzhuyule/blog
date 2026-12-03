const path = require('path');

// 项目根目录（向上三级：themes/lowkey/config → 根）
const rootDir = path.join(__dirname, '..', '..', '..');

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    `${rootDir}/themes/**/layouts/**/*.html`,
    `${rootDir}/layouts/**/*.html`,
    `${rootDir}/content/**/*.html`,
    `${rootDir}/content/**/*.md`,
  ],
  theme: {
    extend: {
      fontFamily: {
        'sans': ['"Allo"', '"Inter"', '-apple-system', 'BlinkMacSystemFont', '"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
